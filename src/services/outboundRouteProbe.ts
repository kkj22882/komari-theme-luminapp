/**
 * Komari 原生远程去程探测服务：
 * - 在管理员指定的某台（或多台）大陆 VPS 上通过 `/api/admin/task/exec` 执行零依赖 POSIX sh 追踪脚本
 * - 对目标 VPS 的公网 IPv4 追踪去程路径并提取骨干 ASN 与延迟 RTT
 * - 持久化结果严格脱敏，仅保存骨干 ASN 链与延迟，绝不写入目标真实 IP
 */
import {
  EXEC_DISABLED_REASON,
  KomariExecTwoFactorError,
  runKomariExecTask,
} from "@/services/komariExec";
import { inferBackboneAsnFromIp } from "@/services/routeProbe";
import { serializeOutboundRouteTag } from "@/utils/outboundRoute";
import { IPV4_RE, isPublicIpv4 } from "@/utils/publicIpv4";

export const NATIVE_OUTBOUND_OUTPUT_PREFIX = "LUMINA_OUTBOUND_V1:";
export const OutboundProbeTwoFactorError = KomariExecTwoFactorError;

export interface OutboundProbeTarget {
  uuid: string;
  ip: string;
}

export interface OutboundProbeResult {
  taskId: string;
  sourceUuid: string;
  tool: string | null;
  status: "updated" | "no-tool" | "timeout" | "failed";
  /** `targetUuid -> outbound-route:...` */
  updatedByTarget: Record<string, string>;
  error: string | null;
  measuredAt: number;
}

const SAFE_UUID_RE = /^[A-Za-z0-9_-]{1,80}$/;

export { isPublicIpv4 };

/**
 * 构建 100% POSIX sh 去程探测脚本（零单引号、零 `[[`，兼容 Alpine BusyBox / Debian / Ubuntu / CentOS）：
 * - 自动按 nexttrace → traceroute → mtr → tracepath → ping 降级
 * - 最多 4 路并发追踪目标列表，避免把源大陆小鸡 CPU 或连接数打满
 * - 同时通过 ping -c 2 -W 2 提取平均 RTT，并输出稳定 `LUMINA_OUTBOUND_V1:ITEM:<uuid>=<chain>|<rtt>`
 */
export function buildNativeOutboundProbeCommand(
  targets: readonly OutboundProbeTarget[],
): string {
  const sanitized = targets
    .map((item) => ({
      uuid: item.uuid.trim(),
      ip: item.ip.trim(),
    }))
    .filter((item) => SAFE_UUID_RE.test(item.uuid) && isPublicIpv4(item.ip));

  const pairList = sanitized.map((item) => `${item.uuid}=${item.ip}`).join(" ");

  return [
    "sh -c '",
    "pick_tool(){ for t in nexttrace traceroute mtr tracepath ping; do command -v \"$t\" >/dev/null 2>&1 && { echo \"$t\"; return; }; done; echo none; };",
    "TOOL=$(pick_tool);",
    "[ \"$TOOL\" = \"none\" ] && { echo LUMINA_OUTBOUND_ERR:no-tool; exit 0; };",
    "D=$(mktemp -d 2>/dev/null || echo /tmp/lumina_ob_$$); mkdir -p \"$D\"; trap \"rm -rf \\\"$D\\\"\" EXIT;",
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
    "ping_rtt(){ target=$1; command -v ping >/dev/null 2>&1 || return 0; ping -c 2 -W 2 \"$target\" 2>/dev/null | sed -n \"s/.*= [0-9.]*\\/\\([0-9.]*\\)\\/.*/\\1/p\" | head -n1; };",
    "run_target(){ id=$1; ip=$2; res=\"\"; for item in $(trace_ips \"$ip\"); do",
    "  case \"$item\" in",
    "    *[!0-9]*) is_priv \"$item\" && continue; val=$(ip2asn \"$item\" 2>/dev/null) || val=\"$item\";;",
    "    *) val=\"$item\";;",
    "  esac;",
    "  res=\"$res${res:+,}$val\";",
    "done; rtt=$(ping_rtt \"$ip\"); printf \"%s|%s\" \"$res\" \"$rtt\" > \"$D/t_$id\"; };",
    `echo "${NATIVE_OUTBOUND_OUTPUT_PREFIX}TOOL=$TOOL";`,
    `n=0; for pair in ${pairList}; do id=\${pair%%=*}; ip=\${pair#*=}; run_target "$id" "$ip" & n=$((n+1)); [ "$n" -ge 4 ] && { wait; n=0; }; done; wait;`,
    `for pair in ${pairList}; do id=\${pair%%=*}; val=$(cat "$D/t_$id" 2>/dev/null); [ -n "$val" ] && echo "${NATIVE_OUTBOUND_OUTPUT_PREFIX}ITEM:$id=$val"; done;`,
    `echo "${NATIVE_OUTBOUND_OUTPUT_PREFIX}DONE"`,
    "'",
  ].join(" ");
}

function normalizeHopChainToAsns(rawChain: string): string[] {
  if (!rawChain) return [];
  const items = rawChain.includes(",")
    ? rawChain.split(",").map((s) => s.trim()).filter(Boolean)
    : [rawChain.trim()];
  const asns: string[] = [];

  for (const item of items) {
    if (/^\d{1,10}$/.test(item)) {
      const cleaned = String(Number(item));
      if (cleaned !== "0" && asns[asns.length - 1] !== cleaned) {
        asns.push(cleaned);
      }
      continue;
    }
    if (IPV4_RE.test(item)) {
      const inferred = inferBackboneAsnFromIp(item);
      if (inferred && asns[asns.length - 1] !== inferred) {
        asns.push(inferred);
      }
      continue;
    }
    // 兼容点分隔的纯 ASN 链（如 4809.4809）
    for (const part of item.split(".")) {
      if (!/^\d{1,10}$/.test(part)) continue;
      const cleaned = String(Number(part));
      if (cleaned !== "0" && asns[asns.length - 1] !== cleaned) {
        asns.push(cleaned);
      }
    }
  }

  return asns;
}

export function parseNativeOutboundProbeOutput(
  stdout: string,
  measuredAt = Date.now(),
): {
  status: "ok" | "no-tool" | "invalid";
  tool: string | null;
  updatedByTarget: Record<string, string>;
} {
  if (/LUMINA_OUTBOUND_ERR:no-tool/i.test(stdout)) {
    return { status: "no-tool", tool: null, updatedByTarget: {} };
  }

  const lines = stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.includes(NATIVE_OUTBOUND_OUTPUT_PREFIX));

  if (lines.length === 0) {
    return { status: "invalid", tool: null, updatedByTarget: {} };
  }

  let tool: string | null = null;
  const updatedByTarget: Record<string, string> = {};

  for (const line of lines) {
    const payload = line
      .slice(line.indexOf(NATIVE_OUTBOUND_OUTPUT_PREFIX) + NATIVE_OUTBOUND_OUTPUT_PREFIX.length)
      .trim();
    if (!payload || payload === "DONE") continue;

    if (payload.startsWith("TOOL=")) {
      tool = payload.slice(5).trim() || null;
      continue;
    }

    if (payload.startsWith("ITEM:")) {
      const rest = payload.slice(5);
      const eqIdx = rest.indexOf("=");
      if (eqIdx <= 0) continue;
      const targetUuid = rest.slice(0, eqIdx).trim();
      if (!SAFE_UUID_RE.test(targetUuid)) continue;
      const valuePart = rest.slice(eqIdx + 1);
      const [rawChain = "", rawRtt = ""] = valuePart.split("|");
      const asns = normalizeHopChainToAsns(rawChain.trim());
      const parsedRtt = rawRtt.trim() ? Number(rawRtt.trim()) : null;
      const rttMs =
        parsedRtt != null && Number.isFinite(parsedRtt) && parsedRtt >= 0
          ? parsedRtt
          : null;
      if (asns.length === 0 && rttMs === null) continue;
      updatedByTarget[targetUuid] = serializeOutboundRouteTag({
        asns,
        rttMs,
        tool,
        measuredAt,
      });
    }
  }

  if (Object.keys(updatedByTarget).length === 0) {
    return { status: "invalid", tool, updatedByTarget: {} };
  }

  return { status: "ok", tool, updatedByTarget };
}

export async function runNativeOutboundRouteProbe({
  sourceUuid,
  targets,
  twoFactorCode,
  signal,
  pollIntervalMs = 2_000,
  pollTimeoutMs,
}: {
  sourceUuid: string;
  targets: readonly OutboundProbeTarget[];
  twoFactorCode?: string;
  signal?: AbortSignal;
  pollIntervalMs?: number;
  pollTimeoutMs?: number;
}): Promise<OutboundProbeResult> {
  const validTargets = targets.filter(
    (item) => item.uuid !== sourceUuid && SAFE_UUID_RE.test(item.uuid) && isPublicIpv4(item.ip),
  );
  if (validTargets.length === 0) {
    throw new Error("没有可探测的目标节点（目标节点需具备公网 IPv4）");
  }

  const command = buildNativeOutboundProbeCommand(validTargets);
  // 每 4 台并行一批，动态估算总轮询超时，避免大批目标时提前超时
  const batches = Math.ceil(validTargets.length / 4);
  const adaptiveTimeout = Math.min(150_000, Math.max(55_000, 30_000 + batches * 22_000));

  const { taskId, results, disabledClients } = await runKomariExecTask([sourceUuid], command, {
    twoFactorCode,
    signal,
    pollIntervalMs,
    pollTimeoutMs: pollTimeoutMs ?? adaptiveTimeout,
    isRowComplete: (row) =>
      Boolean(row.finishedAt) ||
      row.result.includes(`${NATIVE_OUTBOUND_OUTPUT_PREFIX}DONE`) ||
      row.result.includes("LUMINA_OUTBOUND_ERR:"),
  });

  const measuredAt = Date.now();
  if (disabledClients.includes(sourceUuid)) {
    return {
      taskId,
      sourceUuid,
      tool: null,
      status: "failed",
      updatedByTarget: {},
      error: EXEC_DISABLED_REASON,
      measuredAt,
    };
  }
  const row = results.get(sourceUuid);
  if (!row) {
    return {
      taskId,
      sourceUuid,
      tool: null,
      status: "timeout",
      updatedByTarget: {},
      error: "探测源节点未在超时前返回结果（可能离线或路由追踪超时）",
      measuredAt,
    };
  }

  const parsed = parseNativeOutboundProbeOutput(row.result, measuredAt);
  if (parsed.status === "no-tool") {
    return {
      taskId,
      sourceUuid,
      tool: null,
      status: "no-tool",
      updatedByTarget: {},
      error: "探测源节点未安装 nexttrace / traceroute / mtr / tracepath / ping",
      measuredAt,
    };
  }

  if (parsed.status === "ok") {
    return {
      taskId,
      sourceUuid,
      tool: parsed.tool,
      status: "updated",
      updatedByTarget: parsed.updatedByTarget,
      error: null,
      measuredAt,
    };
  }

  return {
    taskId,
    sourceUuid,
    tool: parsed.tool,
    status: "failed",
    updatedByTarget: {},
    error: row.result.trim().slice(0, 120) || "未返回可解析的去程路由结果",
    measuredAt,
  };
}
