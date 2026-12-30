/**
 * 三网回程探测服务：
 *
 * 1. 纯主题原生检测（默认，零外部插件、零节点守护进程，支持多系统与 Alpine Linux）：
 *    - 通过 Komari 原生 `POST /api/admin/task/exec` + `GET /api/admin/task/:task_id/result`
 *      在目标节点运行 100% POSIX `sh` 脚本（兼容 Alpine BusyBox `ash`、Debian `dash`、`bash`）
 *    - 工具自动降级：`nexttrace` → `traceroute`（Alpine 自带 BusyBox 版）→ `mtr` → `tracepath` → `ping` 递增 TTL
 *    - ASN 双层识别：节点侧通过 `nexttrace` 或 Team Cymru DNS（`dig` / `nslookup` / `host`）实时查真实 BGP ASN，
 *      DNS 不可用时回传跳点 IPv4，由前端内置中国三网核心骨干 IP 段映射兜底
 *    - 节点原始跳点用逗号分隔，避免多跳 ASN 与 IPv4 都被点号连接后无法还原；仅采用到达目标网络的完整回程
 *    - 输出标准 `transit-route:ct=...,cu=...,cm=...@<unix_sec>`，无缝对接卡片展示与北上广切换
 * 2. 兼容外置 Transit Route Probe 伴生插件（`/api/transit-route-probe/v1`）：
 *    - 保留全部旧接口，已装插件的站点可继续使用或按需切换
 */
import {
  isJsonContentType,
  KomariExecTwoFactorError,
  runKomariExecTask,
} from "@/services/komariExec";

export type RouteProbeCity = "beijing" | "shanghai" | "guangzhou";

export type RouteProbeJobStatus = "queued" | "running" | "completed" | "failed";

export interface RouteProbeJob {
  client: string;
  city: RouteProbeCity;
  status: RouteProbeJobStatus;
  tag: string | null;
  error: string | null;
  attempts: number;
  helperSeenAt: number | null;
  /** 原生检测实际命中的追踪工具（nexttrace / traceroute / mtr / tracepath / ping）。 */
  tool?: string | null;
}

export interface RouteProbeBatch {
  batchId: string;
  jobs: RouteProbeJob[];
}

export interface RouteProbeHealth {
  ok: boolean;
  protocol: number;
  version: string | null;
}

export interface RouteProbeRosterEntry {
  client: string;
  helperSeenAt: number | null;
  lastSuccessAt: number | null;
  lastError: string | null;
}

export const NATIVE_ROUTE_OUTPUT_PREFIX = "LUMINA_ROUTE_V1:";
export const RouteProbeTwoFactorError = KomariExecTwoFactorError;

/** 北上广三网稳定公共骨干网 IPv4 探测目标（不依赖节点 DNS 解析）。 */
export const NATIVE_ROUTE_TARGETS: Record<
  RouteProbeCity,
  { ct: string; cu: string; cm: string }
> = {
  beijing: {
    ct: "219.141.140.10",
    cu: "202.106.195.68",
    cm: "221.179.155.161",
  },
  shanghai: {
    ct: "202.96.209.133",
    cu: "210.22.97.1",
    cm: "211.136.112.200",
  },
  guangzhou: {
    ct: "202.96.128.86",
    cu: "221.5.88.88",
    cm: "211.136.192.6",
  },
};

const BASE = "/api/transit-route-probe/v1";
const HEADER = { "X-Transit-Route-Probe": "1" };
const REQUEST_TIMEOUT_MS = 15_000;
/** 伴生插件 /enqueue 单批只接受 1–20 个 client，超出直接 400。 */
const MAX_BATCH_CLIENTS = 20;
/** /roster 是只读的，插件放宽到 200。 */
const MAX_ROSTER_CLIENTS = 200;
const CITY_VALUES = new Set<RouteProbeCity>(["beijing", "shanghai", "guangzhou"]);
const JOB_STATUSES = new Set<RouteProbeJobStatus>([
  "queued",
  "running",
  "completed",
  "failed",
]);
const ERROR_VALUES = new Set([
  "no-traceroute",
  "probe-failed",
  "invalid-city",
  "internal-error",
]);

/** 中国三网回程核心骨干网 ASN（与 transitRoute.ts 分级规则对齐）。 */
const CHINA_BACKBONE_ASNS = new Set([
  "4809",
  "4134",
  "23764",
  "9929",
  "10099",
  "4837",
  "58807",
  "58453",
  "9808",
]);

type NativeRouteCarrier = "ct" | "cu" | "cm";

/**
 * 各城市固定探测目标所属的起点 ASN。脚本可能回传 ASN，也可能在 DNS 不可用时回传跳点 IPv4，
 * 只有最后一次有效观察命中目标网络才算到达；中途经过某骨干 ASN 不能证明已到达目的地。
 */
const NATIVE_ROUTE_TARGET_ASNS: Record<
  RouteProbeCity,
  Record<NativeRouteCarrier, string>
> = {
  beijing: { ct: "4847", cu: "4808", cm: "56048" },
  shanghai: { ct: "4812", cu: "17621", cm: "24400" },
  guangzhou: { ct: "4134", cu: "17816", cm: "56040" },
};

const IPV4_PATTERN = /^(?:\d{1,3}\.){3}\d{1,3}$/;
const ASN_NUMBER_PATTERN = /^\d{1,10}$/;

export class RouteProbeUnavailableError extends Error {
  constructor() {
    super("未安装或未启用 Transit Route Probe 伴生插件");
    this.name = "RouteProbeUnavailableError";
  }
}

export class RouteProbeRequestError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "RouteProbeRequestError";
    this.status = status;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/** 去重并保持顺序；插件也会去重，这里先去掉可以少占批次名额。 */
function normalizeClients(clients: string[]): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const client of clients) {
    const value = client.trim();
    if (!value || seen.has(value)) continue;
    seen.add(value);
    unique.push(value);
  }
  return unique;
}

function chunkClients(clients: string[], size: number): string[][] {
  const unique = normalizeClients(clients);
  const chunks: string[][] = [];
  for (let index = 0; index < unique.length; index += size) {
    chunks.push(unique.slice(index, index + size));
  }
  return chunks;
}

/** 判断节点操作系统是否为 Windows（POSIX sh 原生脚本不适用于 Windows Agent）。 */
export function isWindowsNodeOs(os: string | null | undefined): boolean {
  if (!os) return false;
  return /\bwindows\b|^win(?:32|64)?\b/i.test(os.trim());
}

/**
 * 构建 100% POSIX sh 多系统回程探测脚本（完全兼容 Alpine BusyBox ash / Debian / CentOS / BSD）：
 * - 零外部下载、零常驻进程，不依赖 bash / systemd
 * - 自动按 `nexttrace → traceroute（含 BusyBox）→ mtr → tracepath → ping(TTL)` 降级
 * - 若节点有 `dig` / `nslookup`（Alpine 默认自带）/ `host`，通过 Team Cymru DNS 查每跳真实 ASN；
 *   查不到时回传跳点公网 IPv4，由前端骨干网段表兜底识别
 * - 电信 / 联通 / 移动 3 目标并发执行，输出单行 `LUMINA_ROUTE_V1:city=...;tool=...;ct=...;cu=...;cm=...`
 * - 各网跳点以逗号分隔，故纯数字 ASN、连续重复 ASN 与带点号的 IPv4 不会再相互混淆
 */
export function buildNativeRouteProbeCommand(city: RouteProbeCity): string {
  const targets = NATIVE_ROUTE_TARGETS[city];
  return [
    "sh -c '",
    "pick_tool(){ for t in nexttrace traceroute mtr tracepath ping; do command -v \"$t\" >/dev/null 2>&1 && { echo \"$t\"; return; }; done; echo none; };",
    "TOOL=$(pick_tool);",
    "[ \"$TOOL\" = \"none\" ] && { echo LUMINA_ROUTE_ERR:no-tool; exit 0; };",
    "D=$(mktemp -d 2>/dev/null || echo /tmp/lumina_rt_$$); mkdir -p \"$D\"; trap \"rm -rf \\\"$D\\\"\" EXIT;",
    "is_priv(){ case \"$1\" in 10.*|127.*|192.168.*|169.254.*|0.*|224.*|240.*|255.*) return 0;; 172.1[6-9].*|172.2[0-9].*|172.3[0-1].*|100.[6-9][0-9].*|100.1[0-1][0-9].*|100.12[0-7].*) return 0;; esac; return 1; };",
    "ip2asn(){ ip=$1; IFS=.; set -- $ip; unset IFS; [ $# -eq 4 ] || return 1; q=\"$4.$3.$2.$1.origin.asn.cymru.com\"; out=\"\";",
    "  if command -v dig >/dev/null 2>&1; then out=$(dig +short +time=2 +tries=1 TXT \"$q\" 2>/dev/null | head -n1);",
    "  elif command -v nslookup >/dev/null 2>&1; then out=$(nslookup -type=txt \"$q\" 2>/dev/null | grep -E \"\\\"[0-9]+ *\\||text =\" | head -n1);",
    "  elif command -v host >/dev/null 2>&1; then out=$(host -W 2 -t TXT \"$q\" 2>/dev/null | head -n1); fi;",
    "  asn=$(printf \"%s\" \"$out\" | sed -n \"s/.*\\\" *\\([0-9][0-9]*\\) *|.*/\\1/p\" | head -n1);",
    "  [ -n \"$asn\" ] && { printf \"%s\" \"$asn\"; return 0; }; return 1; };",
    "trace_ips(){ target=$1; case \"$TOOL\" in",
    "  nexttrace) nexttrace --raw -4 -q 1 -m 18 \"$target\" 2>/dev/null | awk -F\"|\" \"NF>=5 && \\$2~/^[0-9]+\\.[0-9]+\\.[0-9]+\\.[0-9]+$/ {if(\\$5~/^[0-9]+$/) print \\$5; else print \\$2}\";;",
    "  traceroute) o=$(traceroute -I -n -q 1 -w 1 -m 18 \"$target\" 2>/dev/null); [ -z \"$(printf \"%s\" \"$o\" | awk \"NR>1{for(i=2;i<=NF;i++)if(\\$i~/^[0-9]+\\.[0-9]+\\.[0-9]+\\.[0-9]+$/){print \\$i;exit}}\")\" ] && o=$(traceroute -n -q 1 -w 1 -m 18 \"$target\" 2>/dev/null); printf \"%s\\n\" \"$o\" | awk \"NR>1{for(i=2;i<=NF;i++){gsub(/[()]/,\\\"\\\",\\$i);if(\\$i~/^[0-9]+\\.[0-9]+\\.[0-9]+\\.[0-9]+$/){print \\$i;break}}}\";;",
    "  mtr) (mtr -4 -n -r -c 1 -m 18 \"$target\" 2>/dev/null || mtr -n -r -c 1 -m 18 \"$target\" 2>/dev/null) | awk \"NR>1{for(i=2;i<=NF;i++)if(\\$i~/^[0-9]+\\.[0-9]+\\.[0-9]+\\.[0-9]+$/){print \\$i;break}}\";;",
    "  tracepath) (tracepath -4 -n -m 18 \"$target\" 2>/dev/null || tracepath -n -m 18 \"$target\" 2>/dev/null) | awk \"{for(i=2;i<=NF;i++)if(\\$i~/^[0-9]+\\.[0-9]+\\.[0-9]+\\.[0-9]+$/){print \\$i;break}}\";;",
    "  ping) t=1; while [ \"$t\" -le 18 ]; do p=$(ping -c 1 -W 1 -t \"$t\" \"$target\" 2>/dev/null); h=$(printf \"%s\\n\" \"$p\" | sed -n \"s/.*[Ff]rom[^0-9]*\\([0-9][0-9]*\\.[0-9][0-9]*\\.[0-9][0-9]*\\.[0-9][0-9]*\\).*/\\1/p\" | head -n1); [ -n \"$h\" ] && { echo \"$h\"; [ \"$h\" = \"$target\" ] && break; }; t=$((t+1)); done;;",
    "esac; };",
    "run_one(){ key=$1; target=$2; res=\"\"; for item in $(trace_ips \"$target\"); do",
    "  case \"$item\" in",
    "    *[!0-9]*) is_priv \"$item\" && continue; val=$(ip2asn \"$item\" 2>/dev/null) || val=\"$item\";;",
    "    *) val=\"$item\";;",
    "  esac;",
    "  res=\"$res${res:+,}$val\";",
    "done; printf \"%s\" \"$res\" > \"$D/$key\"; };",
    `run_one ct "${targets.ct}" & run_one cu "${targets.cu}" & run_one cm "${targets.cm}" & wait;`,
    `ct=$(cat "$D/ct" 2>/dev/null); cu=$(cat "$D/cu" 2>/dev/null); cm=$(cat "$D/cm" 2>/dev/null);`,
    `echo "${NATIVE_ROUTE_OUTPUT_PREFIX}city=${city};tool=$TOOL;ct=$ct;cu=$cu;cm=$cm"`,
    "'",
  ].join(" ");
}

/**
 * 中国三网回程核心骨干网 IPv4 段保守映射（仅在节点侧既无 nexttrace 又无法通过 Cymru DNS 查 ASN 时兜底）。
 */
export function inferBackboneAsnFromIp(ip: string): string | null {
  const trimmed = ip.trim();
  if (!IPV4_PATTERN.test(trimmed)) return null;
  if (trimmed.startsWith("59.43.")) return "4809";
  if (trimmed.startsWith("202.97.")) return "4134";
  if (trimmed.startsWith("203.22.")) return "23764";
  if (trimmed.startsWith("218.105.") || trimmed.startsWith("210.51.")) return "9929";
  if (trimmed.startsWith("219.158.")) return "4837";
  if (trimmed.startsWith("203.160.")) return "10099";
  if (trimmed.startsWith("223.118.")) return "58807";
  if (
    trimmed.startsWith("223.120.") ||
    trimmed.startsWith("221.183.") ||
    trimmed.startsWith("221.176.")
  ) {
    return "58453";
  }
  if (
    trimmed.startsWith("211.136.") ||
    trimmed.startsWith("211.137.") ||
    trimmed.startsWith("211.140.") ||
    trimmed.startsWith("211.141.")
  ) {
    return "9808";
  }
  return null;
}

function asnFromNativeToken(token: string): string | null {
  if (IPV4_PATTERN.test(token)) return inferBackboneAsnFromIp(token);
  if (!ASN_NUMBER_PATTERN.test(token)) return null;
  const num = Number(token);
  return Number.isFinite(num) && num > 0 ? String(num) : null;
}

/** 检查无歧义的逗号分隔跳点是否以目标 IP 或目标网络 ASN 结束。 */
function lastHopReachedTarget(
  raw: string,
  city: RouteProbeCity,
  carrier: NativeRouteCarrier,
): boolean {
  const tokens = raw
    .split(",")
    .map((token) => token.trim())
    .filter(Boolean);
  const last = tokens[tokens.length - 1];
  if (!last) return false;
  if (last === NATIVE_ROUTE_TARGETS[city][carrier]) return true;
  return asnFromNativeToken(last) === NATIVE_ROUTE_TARGET_ASNS[city][carrier];
}

/**
 * 将单条运营商路径的原始跳点串规整为 `transit-route:` 所需的纯数字 ASN 链。
 * 当前节点脚本用逗号分隔每一跳（兼容旧版点号串的尽力解析）；ASN 计数包含重复，不能截断，
 * 否则 CN2GIA、163、CUG、CMIN2 等等级会被误判。未命中中国骨干时仍只保留末四跳用于展示。
 */
function normalizeCarrierHopChain(raw: string): string {
  if (!raw.trim()) return "";

  let tokens: string[];
  if (raw.includes(",")) {
    tokens = raw
      .split(",")
      .map((token) => token.trim())
      .filter(Boolean);
  } else {
    // 旧版节点只回传点号串；四位纯数字段存在 ASN/IPv4 歧义，这里仅尽力兼容历史输出。
    tokens = raw.match(/(?:\d{1,3}\.){3}\d{1,3}|\d{1,10}/g) ?? [];
  }

  const allAsns: string[] = [];
  const backboneAsns: string[] = [];

  for (const token of tokens) {
    const asn = asnFromNativeToken(token);
    if (!asn) continue;
    allAsns.push(asn);
    if (CHINA_BACKBONE_ASNS.has(asn)) {
      backboneAsns.push(asn);
    }
  }

  // 优先保留全部中国三网核心骨干跳（不截断，保留跳数以准确区分 CN2GIA >=2 跳 vs CN2混合）。
  // 未命中任何中国骨干时保留末尾有效 ASN（去连续重复、最多 4 跳）。
  if (backboneAsns.length > 0) {
    return backboneAsns.join(".");
  }

  const deduped: string[] = [];
  for (const asn of allAsns) {
    if (deduped[deduped.length - 1] !== asn) deduped.push(asn);
  }
  return deduped.slice(-4).join(".");
}

/** 解析原生回程脚本的标准输出，生成兼容现有 `transit-route:` 协议的标签。 */
export function parseNativeRouteOutput(
  stdout: string,
  measuredAt = Date.now(),
): {
  status: "ok" | "no-traceroute" | "failed";
  tag: string | null;
  tool: string | null;
} {
  if (/LUMINA_ROUTE_ERR:no-tool/i.test(stdout)) {
    return { status: "no-traceroute", tag: null, tool: null };
  }

  const lines = stdout.split(/\r?\n/);
  const matchLine = [...lines]
    .reverse()
    .find((line) => line.includes(NATIVE_ROUTE_OUTPUT_PREFIX));
  if (!matchLine) {
    return { status: "failed", tag: null, tool: null };
  }

  const payload = matchLine
    .slice(matchLine.indexOf(NATIVE_ROUTE_OUTPUT_PREFIX) + NATIVE_ROUTE_OUTPUT_PREFIX.length)
    .trim();
  const fields: Record<string, string> = {};
  for (const part of payload.split(";")) {
    const eqIndex = part.indexOf("=");
    if (eqIndex <= 0) continue;
    fields[part.slice(0, eqIndex).trim()] = part.slice(eqIndex + 1).trim();
  }

  const tool = fields.tool || null;
  const city = CITY_VALUES.has(fields.city as RouteProbeCity)
    ? (fields.city as RouteProbeCity)
    : null;
  const accepted = (carrier: NativeRouteCarrier): string => {
    const raw = fields[carrier] ?? "";
    // 旧版点号串无法无歧义地区分 ASN 与 IPv4，继续尽力兼容；新版逗号串必须确认最终到达目标。
    if (raw.includes(",") && (!city || !lastHopReachedTarget(raw, city, carrier))) {
      return "";
    }
    return normalizeCarrierHopChain(raw);
  };
  const ct = accepted("ct");
  const cu = accepted("cu");
  const cm = accepted("cm");

  const segments: string[] = [];
  if (ct) segments.push(`ct=${ct}`);
  if (cu) segments.push(`cu=${cu}`);
  if (cm) segments.push(`cm=${cm}`);

  if (segments.length === 0) {
    return { status: "failed", tag: null, tool };
  }

  const tsSec = Math.floor(
    (measuredAt > 1_000_000_000_000 ? measuredAt / 1000 : measuredAt) || Date.now() / 1000,
  );
  const tag = `transit-route:${segments.join(",")}@${tsSec}`;
  return { status: "ok", tag, tool };
}

/**
 * 纯主题原生三网回程检测（通过 Komari `/api/admin/task/exec` 批量执行，零外部插件与助手）：
 * 返回与外置插件一致的 `RouteProbeBatch` 结构，调用方可无缝复用汇总与存储逻辑。
 */
export async function runNativeRouteProbeBatch(
  clients: string[],
  city: RouteProbeCity,
  signal?: AbortSignal,
  options: {
    twoFactorCode?: string;
    pollIntervalMs?: number;
    pollTimeoutMs?: number;
    onProgress?: (finished: number, total: number) => void;
  } = {},
): Promise<RouteProbeBatch> {
  const uniqueClients = normalizeClients(clients);
  if (uniqueClients.length === 0) return { batchId: "", jobs: [] };

  const command = buildNativeRouteProbeCommand(city);
  const { taskId, results, disabledClients } = await runKomariExecTask(uniqueClients, command, {
    twoFactorCode: options.twoFactorCode,
    signal,
    pollIntervalMs: options.pollIntervalMs ?? 2_000,
    pollTimeoutMs: options.pollTimeoutMs ?? 55_000,
    onProgress: options.onProgress,
    isRowComplete: (row) =>
      Boolean(row.finishedAt) ||
      row.result.includes(NATIVE_ROUTE_OUTPUT_PREFIX) ||
      row.result.includes("LUMINA_ROUTE_ERR:"),
  });

  const measuredAt = Date.now();
  const disabledSet = new Set(disabledClients);
  const jobs: RouteProbeJob[] = uniqueClients.map((client) => {
    const row = results.get(client);
    if (disabledSet.has(client)) {
      return {
        client,
        city,
        status: "failed",
        tag: null,
        error: "exec-disabled",
        attempts: 1,
        helperSeenAt: measuredAt,
        tool: null,
      };
    }
    if (!row) {
      return {
        client,
        city,
        status: "running",
        tag: null,
        error: null,
        attempts: 1,
        helperSeenAt: null,
        tool: null,
      };
    }

    const parsed = parseNativeRouteOutput(row.result, measuredAt);
    if (parsed.status === "ok" && parsed.tag) {
      return {
        client,
        city,
        status: "completed",
        tag: parsed.tag,
        error: null,
        attempts: 1,
        helperSeenAt: measuredAt,
        tool: parsed.tool,
      };
    }

    return {
      client,
      city,
      status: "failed",
      tag: null,
      error: parsed.status === "no-traceroute" ? "no-traceroute" : "probe-failed",
      attempts: 1,
      helperSeenAt: measuredAt,
      tool: parsed.tool,
    };
  });

  return { batchId: `native:${taskId}`, jobs };
}

function parseJob(value: unknown): RouteProbeJob | null {
  if (!isRecord(value)) return null;
  const client = typeof value.client === "string" ? value.client : "";
  const city = value.city;
  const status = value.status;
  if (!client || !CITY_VALUES.has(city as RouteProbeCity)) return null;
  if (!JOB_STATUSES.has(status as RouteProbeJobStatus)) return null;

  const tag = typeof value.tag === "string" ? value.tag : null;
  const error =
    typeof value.error === "string" && ERROR_VALUES.has(value.error)
      ? value.error
      : null;

  return {
    client,
    city: city as RouteProbeCity,
    status: status as RouteProbeJobStatus,
    tag,
    error,
    attempts: typeof value.attempts === "number" ? value.attempts : 0,
    helperSeenAt:
      typeof value.helper_seen_at === "number" ? value.helper_seen_at : null,
  };
}

function parseBatch(value: unknown): RouteProbeBatch {
  if (!isRecord(value) || typeof value.batch_id !== "string") {
    throw new RouteProbeRequestError(502, "伴生插件返回了无效的批次数据");
  }
  const jobs = Array.isArray(value.jobs)
    ? value.jobs.map(parseJob).filter((job): job is RouteProbeJob => job !== null)
    : [];
  return { batchId: value.batch_id, jobs };
}

async function request<T>(
  path: string,
  init: RequestInit,
  parse: (value: unknown) => T,
  signal?: AbortSignal,
): Promise<T> {
  const controller = new AbortController();
  const abort = () => controller.abort(signal?.reason);
  if (signal?.aborted) abort();
  else signal?.addEventListener("abort", abort, { once: true });
  const timer = window.setTimeout(
    () => controller.abort(new DOMException("Request timeout", "TimeoutError")),
    REQUEST_TIMEOUT_MS,
  );

  try {
    const response = await fetch(`${BASE}${path}`, {
      ...init,
      credentials: "include",
      headers: { Accept: "application/json", ...HEADER, ...init.headers },
      signal: controller.signal,
    });
    if (response.status === 404 || (response.ok && !isJsonContentType(response))) {
      throw new RouteProbeUnavailableError();
    }

    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const message =
        isRecord(body) && typeof body.error === "string"
          ? body.error
          : `伴生插件请求失败（HTTP ${response.status}）`;
      throw new RouteProbeRequestError(response.status, message);
    }
    return parse(body);
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}

export function getRouteProbeHealth(signal?: AbortSignal): Promise<RouteProbeHealth> {
  return request(
    "/health",
    { method: "GET" },
    (value) => {
      if (!isRecord(value) || value.ok !== true || typeof value.protocol !== "number") {
        throw new RouteProbeRequestError(502, "伴生插件返回了无效的健康检查数据");
      }
      return {
        ok: true,
        protocol: value.protocol,
        version: typeof value.version === "string" ? value.version : null,
      };
    },
    signal,
  );
}

export function getRouteProbeRoster(
  clients: string[],
  signal?: AbortSignal,
): Promise<RouteProbeRosterEntry[]> {
  const chunks = chunkClients(clients, MAX_ROSTER_CLIENTS);
  if (chunks.length === 0) return Promise.resolve([]);
  return Promise.all(
    chunks.map((chunk) => {
      const query = new URLSearchParams({ clients: chunk.join(",") });
      return request(
        `/roster?${query.toString()}`,
        { method: "GET" },
        (value) => {
          if (!isRecord(value) || !Array.isArray(value.clients)) {
            throw new RouteProbeRequestError(502, "伴生插件返回了无效的节点助手数据");
          }
          return value.clients.flatMap((entry): RouteProbeRosterEntry[] => {
            if (!isRecord(entry) || typeof entry.client !== "string") return [];
            return [
              {
                client: entry.client,
                helperSeenAt:
                  typeof entry.helper_seen_at === "number" ? entry.helper_seen_at : null,
                lastSuccessAt:
                  typeof entry.last_success_at === "number" ? entry.last_success_at : null,
                lastError: typeof entry.last_error === "string" ? entry.last_error : null,
              },
            ];
          });
        },
        signal,
      );
    }),
  ).then((entries) => entries.flat());
}

/** 助手最近一次轮询在这个窗口内才算“在线”，可接收回程任务。 */
export const ROUTE_HELPER_ONLINE_WINDOW_MS = 5 * 60 * 1000;

/**
 * 只保留助手在线的节点：插件模式下给没有 helper 的节点入队只会产生永远没人领取的 queued job。
 */
export function filterClientsWithOnlineHelpers(
  clients: readonly string[],
  roster: readonly RouteProbeRosterEntry[],
  now = Date.now(),
  maxAgeMs = ROUTE_HELPER_ONLINE_WINDOW_MS,
): string[] {
  const online = new Set(
    roster
      .filter(
        (entry) =>
          typeof entry.helperSeenAt === "number" &&
          now - entry.helperSeenAt <= maxAgeMs &&
          entry.helperSeenAt <= now + 60_000,
      )
      .map((entry) => entry.client),
  );
  return clients.filter((client) => online.has(client));
}

export function enqueueRouteProbe(
  clients: string[],
  city: RouteProbeCity,
  signal?: AbortSignal,
): Promise<RouteProbeBatch> {
  return request(
    "/enqueue",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clients, city }),
    },
    parseBatch,
    signal,
  );
}

export function getRouteProbeStatus(
  batchId: string,
  signal?: AbortSignal,
): Promise<RouteProbeBatch> {
  const query = new URLSearchParams({ batch_id: batchId });
  return request(`/status?${query.toString()}`, { method: "GET" }, parseBatch, signal);
}

export function isRouteProbeBatchSettled(batch: RouteProbeBatch): boolean {
  return batch.jobs.every((job) => job.status === "completed" || job.status === "failed");
}

function delay(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}

/**
 * 外置伴生插件批次排队并轮询到批次结束（保留兼容）。
 */
export async function runRouteProbeBatch(
  clients: string[],
  city: RouteProbeCity,
  signal: AbortSignal,
  options: { pollIntervalMs?: number; maxPolls?: number } = {},
): Promise<RouteProbeBatch> {
  const pollIntervalMs = options.pollIntervalMs ?? 2_000;
  const maxPolls = options.maxPolls ?? 90;

  const chunks = chunkClients(clients, MAX_BATCH_CLIENTS);
  if (chunks.length === 0) return { batchId: "", jobs: [] };

  let batches = await Promise.all(
    chunks.map((chunk) => enqueueRouteProbe(chunk, city, signal)),
  );
  for (
    let attempt = 0;
    attempt < maxPolls && batches.some((batch) => !isRouteProbeBatchSettled(batch));
    attempt += 1
  ) {
    await delay(pollIntervalMs, signal);
    if (signal.aborted) break;
    batches = await Promise.all(
      batches.map((batch) => getRouteProbeStatus(batch.batchId, signal)),
    );
  }
  if (batches.length === 1) return batches[0];
  return {
    batchId: batches.map((batch) => batch.batchId).join("+"),
    jobs: batches.flatMap((batch) => batch.jobs),
  };
}

/** 只收集「完成且标签可解析」的结果；失败/空结果不会覆盖旧数据。 */
export function collectRouteProbeResults(
  batch: RouteProbeBatch,
): Record<string, string> {
  const results: Record<string, string> = {};
  for (const job of batch.jobs) {
    if (job.status !== "completed" || typeof job.tag !== "string") continue;
    const tag = job.tag.trim();
    if (!isValidRouteTag(tag)) continue;
    results[job.client] = tag;
  }
  return results;
}

function isValidRouteTag(tag: string): boolean {
  return tag.toLowerCase().startsWith("transit-route:") && tag.length <= 512;
}
