/**
 * IP 解锁探测与插件兼容服务。
 *
 * 提供两条能力链路：
 * 1. Komari 原生远程执行检测（零插件、无需在节点部署守护进程）：
 *    - `POST /api/admin/task/exec` 下发轻量只读 POSIX sh + curl 脚本到目标节点
 *    - `GET  /api/admin/task/:task_id/result` 轮询执行输出并解析为标准 `unlock:...` 记录
 *    - 自动识别 2FA（X-2FA-Code）需求，向界面反馈并支持重放
 * 2. 可选外置 UnlockTest 伴生插件兼容（`/api/plugin/unlock-test`）：
 *    - `GET  /snapshot` 严格校验 JSON Content-Type，插件未安装（404 或 SPA HTML 回落）时静默返回 null
 *    - `POST /probe`    保留管理员手动触发外置插件探针的能力
 */
import {
  EXEC_DISABLED_REASON,
  KomariExecTwoFactorError,
  runKomariExecTask,
} from "@/services/komariExec";
import {
  DEFAULT_UNLOCK_PLATFORMS,
  getUnlockPlatformSpec,
  matchPlatformId,
  mergeDualStackUnlockEntries,
  serializeUnlockRecord,
  type UnlockEntry,
  type UnlockPlatformId,
  type UnlockStatus,
} from "@/utils/unlockBadges";
export {
  getUnlockTestSnapshot,
  triggerUnlockTestProbe,
  UNLOCK_TEST_BASE,
  UnlockTestUnavailableError,
  type UnlockNodeSnapshot,
  type UnlockServiceStatus,
  type UnlockSnapshot,
  type UnlockTaskProgress,
} from "@/services/unlockSnapshot";

export const NATIVE_UNLOCK_OUTPUT_PREFIX = "LUMINA_UNLOCK_V1:";

const POLL_INTERVAL_MS = 2_000;
const POLL_TIMEOUT_MS = 75_000;

export const UnlockProbeTwoFactorError = KomariExecTwoFactorError;

export type NativeUnlockNodeOutcomeStatus =
  | "updated"
  | "no-curl"
  | "failed"
  | "timeout";

export interface NativeUnlockNodeOutcome {
  uuid: string;
  status: NativeUnlockNodeOutcomeStatus;
  tag: string | null;
  entries: UnlockEntry[];
  v4?: UnlockEntry[];
  v6?: UnlockEntry[];
  error: string | null;
}

export interface NativeUnlockProbeReport {
  taskId: string;
  outcomes: NativeUnlockNodeOutcome[];
  updatedResults: Record<string, string>;
  measuredAt: number;
}

/**
 * 构建零依赖 POSIX sh + curl 双栈并发探测脚本（严格区分 IPv4 / IPv6）：
 * - 先并发判断节点是否存在公网 IPv4 / IPv6 出口
 * - 针对可用协议栈分别用 `curl -4` 与 `curl -6` 独立并发探测各平台，不跨栈回退
 * - 输出稳定协议：
 *     `LUMINA_UNLOCK_V1:V4:yt=no:CN;nf=ok:US;...`
 *     `LUMINA_UNLOCK_V1:V6:yt=ok:US;nf=ok:US;...`
 *     `LUMINA_UNLOCK_V1:DONE`
 */
export function buildNativeUnlockProbeCommand(
  platforms: readonly UnlockPlatformId[] = DEFAULT_UNLOCK_PLATFORMS,
): string {
  const unique = [...new Set(platforms)];
  const list = (unique.length > 0 ? unique : [...DEFAULT_UNLOCK_PLATFORMS]).join(" ");

  return [
    "sh -c '",
    "command -v curl >/dev/null 2>&1 || { echo LUMINA_UNLOCK_ERR:no-curl; exit 0; };",
    "UA=\"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36\";",
    "D=$(mktemp -d 2>/dev/null || echo /tmp/lumina_ul_$$); mkdir -p \"$D\"; trap \"rm -rf \\\"$D\\\"\" EXIT;",
    "has_stack(){ fam=$1; shift; for u in \"$@\"; do res=$(curl -g -\"$fam\" -fsS --connect-timeout 3 --max-time 6 \"$u\" 2>/dev/null | tr -d \"\\r\\n \"); case \"$fam:$res\" in 4:*.*.*.*|6:*:*) return 0;; esac; done; return 1; };",
    "fetch(){ fam=$1; url=$2; shift 2; out=$(curl -g -\"$fam\" -sSL --connect-timeout 6 --max-time 12 -A \"$UA\" \"$@\" -w \"\\n__C__%{http_code}\" \"$url\" 2>/dev/null); code=$(printf \"%s\" \"$out\"|sed -n \"s/.*__C__\\([0-9]\\{3\\}\\).*/\\1/p\"|tail -n1); if [ -z \"$code\" ] || [ \"$code\" = \"000\" ]; then sleep 1; out=$(curl -g -\"$fam\" -sSL --connect-timeout 6 --max-time 12 -A \"$UA\" \"$@\" -w \"\\n__C__%{http_code}\" \"$url\" 2>/dev/null); fi; printf \"%s\" \"$out\"; };",
    "trace_get(){ fam=$1; url=$2; out=$(curl -g -\"$fam\" -sS --connect-timeout 6 --max-time 12 \"$url\" 2>/dev/null); if [ -z \"$out\" ]; then sleep 1; out=$(curl -g -\"$fam\" -sS --connect-timeout 6 --max-time 12 \"$url\" 2>/dev/null); fi; printf \"%s\" \"$out\"; };",
    "probe(){ fam=$1; p=$2; s=no; r=\"\";",
    "  case \"$p\" in",
    "    yt) b=$(fetch \"$fam\" \"https://www.youtube.com/premium\" -H \"Accept-Language: en\" -b \"CONSENT=YES+cb.20220301-11-p0.en+FX+700; SOCS=CAI\"); c=$(printf \"%s\" \"$b\"|sed -n \"s/.*__C__\\([0-9]\\{3\\}\\).*/\\1/p\"|tail -n1); if printf \"%s\" \"$b\"|grep -qiF \"www.google.cn\"; then r=\"CN\"; s=no; else r=$(printf \"%s\" \"$b\"|grep -oE \"\\\"contentRegion\\\":\\\"[A-Z]{2}\\\"\"|head -n1|sed \"s/.*:\\\"//;s/\\\"//\"); [ -z \"$r\" ] && r=$(printf \"%s\" \"$b\"|grep -oE \"\\\"INNERTUBE_CONTEXT_GL\\\":\\\"[A-Z]{2}\\\"\"|head -n1|sed \"s/.*:\\\"//;s/\\\"//\"); [ -z \"$r\" ] && r=$(printf \"%s\" \"$b\"|grep -oE \"\\\"GL\\\":\\\"[A-Z]{2}\\\"\"|head -n1|sed \"s/.*:\\\"//;s/\\\"//\"); case \"$c\" in 2*|3*) if [ \"$r\" = \"CN\" ] || printf \"%s\" \"$b\"|grep -qiF \"not available in your country\"; then s=no; if [ -z \"$r\" ] || [ \"$r\" = \"US\" ]; then if curl -g -\"$fam\" -sI --connect-timeout 3 --max-time 6 \"https://www.google.com/\" 2>/dev/null|grep -qiF \"google.cn\"; then r=\"CN\"; else r=\"\"; fi; fi; elif [ -n \"$r\" ] && printf \"%s\" \"$b\"|grep -qiE \"ad-free|YouTube Premium\"; then s=ok; else [ \"$r\" = \"US\" ] && r=\"\"; fi;; *) r=\"\";; esac; fi;;",
    "    nf) b=$(fetch \"$fam\" \"https://www.netflix.com/title/81280792\"); c=$(printf \"%s\" \"$b\"|sed -n \"s/.*__C__\\([0-9]\\{3\\}\\).*/\\1/p\"|tail -n1); r=$(printf \"%s\" \"$b\"|grep -oE \"\\\"requestCountry\\\":\\{[^}]*\\\"id\\\":\\\"[A-Z]{2}\\\"\"|head -n1|grep -oE \"[A-Z]{2}\"|tail -n1); if [ \"$c\" = \"200\" ] && ! printf \"%s\" \"$b\"|grep -qiF \"Not Available\"; then s=ok; else b1=$(fetch \"$fam\" \"https://www.netflix.com/title/70143836\"); c1=$(printf \"%s\" \"$b1\"|sed -n \"s/.*__C__\\([0-9]\\{3\\}\\).*/\\1/p\"|tail -n1); [ -z \"$r\" ] && r=$(printf \"%s\" \"$b1\"|grep -oE \"\\\"requestCountry\\\":\\{[^}]*\\\"id\\\":\\\"[A-Z]{2}\\\"\"|head -n1|grep -oE \"[A-Z]{2}\"|tail -n1); if [ \"$c1\" = \"200\" ] && ! printf \"%s\" \"$b1\"|grep -qiF \"Not Available\"; then s=ok; else b2=$(fetch \"$fam\" \"https://www.netflix.com/title/80018499\"); c2=$(printf \"%s\" \"$b2\"|sed -n \"s/.*__C__\\([0-9]\\{3\\}\\).*/\\1/p\"|tail -n1); [ -z \"$r\" ] && r=$(printf \"%s\" \"$b2\"|grep -oE \"\\\"requestCountry\\\":\\{[^}]*\\\"id\\\":\\\"[A-Z]{2}\\\"\"|head -n1|grep -oE \"[A-Z]{2}\"|tail -n1); if [ \"$c2\" = \"200\" ] && ! printf \"%s\" \"$b2\"|grep -qiF \"Not Available\"; then s=orig; fi; fi; fi;;",
    "    dp) b=$(fetch \"$fam\" \"https://www.disneyplus.com/\"); c=$(printf \"%s\" \"$b\"|sed -n \"s/.*__C__\\([0-9]\\{3\\}\\).*/\\1/p\"|tail -n1); r=$(printf \"%s\" \"$b\"|grep -oE \"\\\"countryCode\\\":\\\"[A-Z]{2}\\\"\"|head -n1|sed \"s/.*:\\\"//;s/\\\"//\"); case \"$c\" in 2*|3*) if ! printf \"%s\" \"$b\"|grep -qiE \"not available in your (region|country)|/unavailable\"; then s=ok; fi;; esac;;",
    "    gpt) t=$(trace_get \"$fam\" \"https://chatgpt.com/cdn-cgi/trace\"); r=$(printf \"%s\" \"$t\"|sed -n \"s/^loc=\\([A-Z]\\{2\\}\\).*/\\1/p\"|head -n1); b=$(fetch \"$fam\" \"https://api.openai.com/v1/models\"); c=$(printf \"%s\" \"$b\"|sed -n \"s/.*__C__\\([0-9]\\{3\\}\\).*/\\1/p\"|tail -n1); case \"$c\" in 200|401) if ! printf \"%s\" \"$b\"|grep -qiF \"unsupported_country\"; then case \"$r\" in CN|HK|MO|RU|KP|IR|BY) s=no;; *) s=ok;; esac; fi;; esac;;",
    "    tt) b=$(fetch \"$fam\" \"https://www.tiktok.com/\"); c=$(printf \"%s\" \"$b\"|sed -n \"s/.*__C__\\([0-9]\\{3\\}\\).*/\\1/p\"|tail -n1); r=$(printf \"%s\" \"$b\"|grep -oE \"\\\"region\\\":\\\"[A-Z]{2}\\\"\"|head -n1|sed \"s/.*:\\\"//;s/\\\"//\"); case \"$c\" in 2*|3*) if ! printf \"%s\" \"$b\"|grep -qiF \"not available in your country\"; then case \"$r\" in CN|HK) s=no;; *) [ \"${#b}\" -gt 2000 ] && s=ok;; esac; fi;; esac;;",
    "    pv) b=$(fetch \"$fam\" \"https://www.primevideo.com/\"); c=$(printf \"%s\" \"$b\"|sed -n \"s/.*__C__\\([0-9]\\{3\\}\\).*/\\1/p\"|tail -n1); r=$(printf \"%s\" \"$b\"|grep -oE \"\\\"currentTerritory\\\":\\\"[A-Z]{2}\\\"\"|head -n1|sed \"s/.*:\\\"//;s/\\\"//\"); case \"$c\" in 2*|3*) if ! printf \"%s\" \"$b\"|grep -qiE \"not available in your (location|country)\"; then s=ok; fi;; esac;;",
    "    cl) t=$(trace_get \"$fam\" \"https://claude.ai/cdn-cgi/trace\"); r=$(printf \"%s\" \"$t\"|sed -n \"s/^loc=\\([A-Z]\\{2\\}\\).*/\\1/p\"|head -n1); b=$(fetch \"$fam\" \"https://claude.ai/\"); c=$(printf \"%s\" \"$b\"|sed -n \"s/.*__C__\\([0-9]\\{3\\}\\).*/\\1/p\"|tail -n1); case \"$c\" in 2*|3*) case \"$r\" in CN|HK|MO|RU|KP|IR|BY) s=no;; *) s=ok;; esac;; esac;;",
    "    gm) b=$(fetch \"$fam\" \"https://gemini.google.com/\" -H \"Accept-Language: en\"); c=$(printf \"%s\" \"$b\"|sed -n \"s/.*__C__\\([0-9]\\{3\\}\\).*/\\1/p\"|tail -n1); r=$(printf \"%s\" \"$b\"|grep -oE \"2,1,200,\\\"[A-Z]{3}\\\"\"|head -n1|sed \"s/.*\\\"\\([A-Z]\\{3\\}\\)\\\"/\\1/\"); case \"$c\" in 2*|3*) if [ -n \"$r\" ] && ! printf \"%s\" \"$b\"|grep -qiE \"not (supported|available) in your country\"; then case \"$r\" in CHN|HKG|MAC|RUS|BLR|PRK|IRN|SYR|CUB) s=no;; *) s=ok;; esac; fi;; esac;;",
    "    sp) b=$(fetch \"$fam\" \"https://open.spotify.com/\"); c=$(printf \"%s\" \"$b\"|sed -n \"s/.*__C__\\([0-9]\\{3\\}\\).*/\\1/p\"|tail -n1); case \"$c\" in 2*|3*) if ! printf \"%s\" \"$b\"|grep -qiF \"not available in your country\"; then s=ok; fi;; esac;;",
    "    rd) b=$(fetch \"$fam\" \"https://www.reddit.com/\"); c=$(printf \"%s\" \"$b\"|sed -n \"s/.*__C__\\([0-9]\\{3\\}\\).*/\\1/p\"|tail -n1); case \"$c\" in 2*|3*) s=ok;; esac;;",
    "    bili) b=$(fetch \"$fam\" \"https://api.bilibili.com/pgc/player/web/playurl?avid=50762638&cid=100279344&qn=0&otype=json&ep_id=268176&module=bangumi\"); if printf \"%s\" \"$b\"|grep -q \"\\\"code\\\":0\"; then s=ok; r=TW; fi;;",
    "  esac;",
    "  printf \"%s=%s:%s\" \"$p\" \"$s\" \"$r\" > \"$D/v${fam}_$p\";",
    "};",
    "(has_stack 4 \"https://api.ipify.org\" \"https://ipv4.icanhazip.com\" && echo 1 > \"$D/has4\" || true) & H4=$!;",
    "(has_stack 6 \"https://api6.ipify.org\" \"https://ipv6.icanhazip.com\" && echo 1 > \"$D/has6\" || true) & H6=$!;",
    "wait \"$H4\" 2>/dev/null; wait \"$H6\" 2>/dev/null;",
    "FAMS=\"\"; [ -s \"$D/has4\" ] && FAMS=\"4\"; [ -s \"$D/has6\" ] && FAMS=\"$FAMS${FAMS:+ }6\"; [ -z \"$FAMS\" ] && FAMS=\"4\";",
    `for fam in $FAMS; do for p in ${list}; do probe "$fam" "$p" & done; done; wait;`,
    `for fam in $FAMS; do out=""; for p in ${list}; do v=$(cat "$D/v\${fam}_$p" 2>/dev/null); [ -n "$v" ] && out="$out\${out:+;}$v"; done; [ -n "$out" ] && echo "${NATIVE_UNLOCK_OUTPUT_PREFIX}V\${fam}:$out"; done;`,
    `echo "${NATIVE_UNLOCK_OUTPUT_PREFIX}DONE"`,
    "'",
  ].join(" ");
}

const ISO3_TO_ISO2: Record<string, string> = {
  USA: "US",
  CHN: "CN",
  HKG: "HK",
  MAC: "MO",
  TWN: "TW",
  JPN: "JP",
  KOR: "KR",
  SGP: "SG",
  GBR: "GB",
  DEU: "DE",
  FRA: "FR",
  NLD: "NL",
  CAN: "CA",
  AUS: "AU",
  NZL: "NZ",
  IND: "IN",
  MYS: "MY",
  THA: "TH",
  VNM: "VN",
  PHL: "PH",
  IDN: "ID",
  BRA: "BR",
  ARG: "AR",
  MEX: "MX",
  TUR: "TR",
  RUS: "RU",
  UKR: "UA",
  POL: "PL",
  CHE: "CH",
  SWE: "SE",
  FIN: "FI",
  NOR: "NO",
  DNK: "DK",
  ITA: "IT",
  ESP: "ES",
  PRT: "PT",
  IRL: "IE",
  BEL: "BE",
  AUT: "AT",
  CZE: "CZ",
  ARE: "AE",
  ISR: "IL",
  ZAF: "ZA",
  BLR: "BY",
  PRK: "KP",
  IRN: "IR",
  SYR: "SY",
  CUB: "CU",
};

function parseUnlockSegments(payload: string): UnlockEntry[] {
  const entries: UnlockEntry[] = [];
  const seen = new Set<UnlockPlatformId>();

  for (const segment of payload.split(";")) {
    const trimmed = segment.trim();
    if (!trimmed) continue;
    const eqIndex = trimmed.indexOf("=");
    if (eqIndex <= 0) continue;
    const rawPlatform = trimmed.slice(0, eqIndex).trim();
    const rawValue = trimmed.slice(eqIndex + 1).trim();
    const id = matchPlatformId(rawPlatform);
    if (!id || seen.has(id)) continue;

    const [rawVerdict = "", rawRegion = ""] = rawValue.split(":");
    const verdict = rawVerdict.trim().toLowerCase();
    const status: UnlockStatus =
      verdict === "ok" || verdict === "yes" || verdict === "unlocked"
        ? "unlocked"
        : verdict === "orig" || verdict === "originals" || verdict === "partial"
          ? "originals"
          : verdict === "no" || verdict === "blocked"
            ? "blocked"
            : "unknown";
    const cleanedRegion = rawRegion.trim().toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 8);
    const region = ISO3_TO_ISO2[cleanedRegion] ?? cleanedRegion;
    const spec = getUnlockPlatformSpec(id);
    seen.add(id);
    entries.push({
      id,
      label: spec.label,
      name: spec.name,
      status,
      region,
    });
  }

  return entries;
}

/** 解析节点远程执行输出的 `LUMINA_UNLOCK_V1:...`（支持双栈 V4:/V6: 与旧版单行），返回结构化条目与紧凑存储串。 */
export function parseNativeUnlockOutput(
  stdout: string,
  measuredAt = Date.now(),
): {
  status: "ok" | "no-curl" | "invalid";
  entries: UnlockEntry[];
  v4?: UnlockEntry[];
  v6?: UnlockEntry[];
  tag: string | null;
} {
  if (/LUMINA_UNLOCK_ERR:no-curl/i.test(stdout)) {
    return { status: "no-curl", entries: [], tag: null };
  }

  const lines = stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.includes(NATIVE_UNLOCK_OUTPUT_PREFIX));

  if (lines.length === 0) {
    return { status: "invalid", entries: [], tag: null };
  }

  let v4: UnlockEntry[] | undefined;
  let v6: UnlockEntry[] | undefined;
  let legacyEntries: UnlockEntry[] | undefined;

  for (const line of lines) {
    const payload = line
      .slice(line.indexOf(NATIVE_UNLOCK_OUTPUT_PREFIX) + NATIVE_UNLOCK_OUTPUT_PREFIX.length)
      .trim();
    if (!payload || payload === "DONE") continue;

    if (/^V4:/i.test(payload)) {
      const parsed = parseUnlockSegments(payload.slice(3));
      if (parsed.length > 0) v4 = parsed;
    } else if (/^V6:/i.test(payload)) {
      const parsed = parseUnlockSegments(payload.slice(3));
      if (parsed.length > 0) v6 = parsed;
    } else {
      const parsed = parseUnlockSegments(payload);
      if (parsed.length > 0) legacyEntries = parsed;
    }
  }

  if (v4 || v6) {
    const entries = mergeDualStackUnlockEntries(v4, v6);
    if (entries.length === 0) {
      return { status: "invalid", entries: [], tag: null };
    }
    const tag = serializeUnlockRecord({ v4, v6 }, measuredAt);
    return {
      status: "ok",
      entries,
      ...(v4 ? { v4 } : {}),
      ...(v6 ? { v6 } : {}),
      tag: tag || null,
    };
  }

  if (!legacyEntries || legacyEntries.length === 0) {
    return { status: "invalid", entries: [], tag: null };
  }

  const tag = serializeUnlockRecord(legacyEntries, measuredAt);
  return { status: "ok", entries: legacyEntries, tag: tag || null };
}

/**
 * 通过 Komari 原生远程执行接口批量检测节点 IP 解锁（IPv4 + IPv6 双栈）：
 * 1. `POST /api/admin/task/exec` 下发轻量只读 curl 双栈检测脚本
 * 2. 轮询 `GET /api/admin/task/:task_id/result` 直至全部完成或超时
 * 3. 解析为标准 `unlock:v4:...|v6:...@ts` 记录映射，由调用方写入 `theme_settings.unlockResults`
 */
export async function runNativeUnlockProbe(
  clients: string[],
  options?: {
    platforms?: readonly UnlockPlatformId[];
    twoFactorCode?: string;
    signal?: AbortSignal;
    pollIntervalMs?: number;
    pollTimeoutMs?: number;
    onProgress?: (finished: number, total: number) => void;
  },
): Promise<NativeUnlockProbeReport> {
  const uniqueClients = [...new Set(clients.map((c) => c.trim()).filter(Boolean))];
  if (uniqueClients.length === 0) {
    throw new Error("没有可检测的节点");
  }

  const command = buildNativeUnlockProbeCommand(options?.platforms);
  const { taskId, results: finishedMap, disabledClients } = await runKomariExecTask(uniqueClients, command, {
    twoFactorCode: options?.twoFactorCode,
    signal: options?.signal,
    pollIntervalMs: options?.pollIntervalMs ?? POLL_INTERVAL_MS,
    pollTimeoutMs: options?.pollTimeoutMs ?? POLL_TIMEOUT_MS,
    onProgress: options?.onProgress,
    isRowComplete: (row) =>
      Boolean(row.finishedAt) ||
      row.result.includes(`${NATIVE_UNLOCK_OUTPUT_PREFIX}DONE`) ||
      row.result.includes("LUMINA_UNLOCK_ERR:"),
  });

  const measuredAt = Date.now();
  const outcomes: NativeUnlockNodeOutcome[] = [];
  const updatedResults: Record<string, string> = {};

  const disabledSet = new Set(disabledClients);
  for (const uuid of uniqueClients) {
    const row = finishedMap.get(uuid);
    if (disabledSet.has(uuid)) {
      outcomes.push({
        uuid,
        status: "failed",
        tag: null,
        entries: [],
        error: EXEC_DISABLED_REASON,
      });
      continue;
    }
    if (!row) {
      outcomes.push({
        uuid,
        status: "timeout",
        tag: null,
        entries: [],
        error: "节点未在超时前返回结果（可能离线或命令执行超时）",
      });
      continue;
    }

    const parsed = parseNativeUnlockOutput(row.result, measuredAt);
    if (parsed.status === "no-curl") {
      outcomes.push({
        uuid,
        status: "no-curl",
        tag: null,
        entries: [],
        error: "节点未安装 curl",
      });
    } else if (parsed.status === "ok" && parsed.tag) {
      updatedResults[uuid] = parsed.tag;
      outcomes.push({
        uuid,
        status: "updated",
        tag: parsed.tag,
        entries: parsed.entries,
        ...(parsed.v4 ? { v4: parsed.v4 } : {}),
        ...(parsed.v6 ? { v6: parsed.v6 } : {}),
        error: null,
      });
    } else {
      outcomes.push({
        uuid,
        status: "failed",
        tag: null,
        entries: [],
        error: row.result.trim().slice(0, 120) || "未返回可解析的解锁结果",
      });
    }
  }

  return {
    taskId,
    outcomes,
    updatedResults,
    measuredAt,
  };
}
