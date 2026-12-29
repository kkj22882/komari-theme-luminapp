/**
 * 零插件 IP 纯净度与多库 IP 类型远程探测服务（IPv4 + IPv6 双栈，兼容多系统与 Alpine BusyBox sh）。
 *
 * 通过 Komari 原生 `/api/admin/task/exec` 在每台 VPS 自身运行轻量只读 POSIX sh + curl 脚本：
 * - 免 Key 默认并发查询多源风控与类型库：
 *   1. `Scamalytics` (`scamalytics.com/ip/$ip`)：0–100 连续欺诈分 / 外部黑名单 / VPN / Tor / Proxy / Bot / 机房
 *   2. `IPQuery` (`api.ipquery.io`)：机房 / 代理 / VPN / Tor / 移动网络与风控分
 *   3. `ipapi` (`api.ipapi.is`)：ASN / 公司 / 定位（填入可选 Key 解锁完整版 abuser_score 与详细风控）
 *   4. `IPinfo` (`ipinfo.io`)：ASN / 定位 / 任播 / 可选 Token 扩展公司与隐私类型
 *   5. `IP2Location` (`api.ip2location.io`)：ASN / 定位 / `is_proxy` / 可选 Key 扩展 usage_type
 *   6. `ProxyCheck` (`proxycheck.io/v2`)：独立风控分 / 使用类型 / 代理 VPN（已校准云机房一刀切误标）
 *   7. `ip.guide` (`ip.guide/$ip`)：RIR 机构注册国，用于精准识别原生 IP vs 广播 IP
 * - 管理员本地可选填免费 Key 后自动启用全量交叉验证：
 *   8. `AbuseIPDB` (`api.abuseipdb.com/api/v2/check`)：0–100% 滥用置信分 / 举报次数 / 使用类型
 *   9. `ipregistry` (`api.ipregistry.co`)：公司类型 / 使用类型 / 综合安全威胁标记
 *
 * 安全原则：可选 API Key 仅保存在当前管理员浏览器 localStorage，绝不写入公开 theme_settings；
 * 持久化结果仅保存脱敏评分与各库属性，绝不保存真实公网 IP。
 */
import {
  EXEC_DISABLED_REASON,
  KomariExecTwoFactorError,
  runKomariExecTask,
} from "@/services/komariExec";
import {
  evaluateIpPurity,
  ipPurityUsageShortLabel,
  normalizeUsageTypeString,
  parseAbuserScoreText,
  type IpPurityDatabaseResult,
  type IpPurityEntry,
  type IpPurityResults,
  type IpPurityUsageType,
  type NodeIpPurityRecord,
} from "@/utils/ipPurity";

export const NATIVE_IP_PURITY_PREFIX = "LUMINA_IP_PURITY_V1:";
const LEGACY_IP_PURITY_API_KEYS_STORAGE_KEY = "lumina_ip_purity_api_keys_v1";

/** 清掉旧版本写入浏览器持久存储的第三方 API Key；现版本只在页面内存中保留。 */
export function clearLegacyIpPurityApiKeys() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(LEGACY_IP_PURITY_API_KEYS_STORAGE_KEY);
  } catch {
    // localStorage 不可用时无需清理。
  }
}

export const IpPurityProbeTwoFactorError = KomariExecTwoFactorError;

const POLL_INTERVAL_MS = 2_000;
const POLL_TIMEOUT_MS = 85_000;

export interface IpPurityApiKeys {
  ipinfoToken?: string;
  ipregistryKey?: string;
  ip2locationKey?: string;
  abuseIpdbKey?: string;
  ipapiKey?: string;
}

export type IpPurityNodeOutcomeStatus =
  | "updated"
  | "no-curl"
  | "no-ip"
  | "failed"
  | "timeout";

export interface IpPurityNodeOutcome {
  uuid: string;
  status: IpPurityNodeOutcomeStatus;
  record: NodeIpPurityRecord | null;
  error: string | null;
}

export interface IpPurityProbeReport {
  taskId: string;
  outcomes: IpPurityNodeOutcome[];
  updatedResults: IpPurityResults;
  measuredAt: number;
}

/** 仅允许安全令牌字符，防止 shell 参数注入。 */
export function sanitizeApiKey(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.trim().replace(/[^A-Za-z0-9._-]/g, "").slice(0, 128);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function toStringOrNull(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed || null;
}

function toBoolean(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const lower = value.trim().toLowerCase();
    return lower === "true" || lower === "yes" || lower === "1";
  }
  return false;
}

function safeJsonParse(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  if (!trimmed || !trimmed.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

const KNOWN_CLOUD_ORG_RE =
  /\b(alibaba|aliyun|tencent|amazon|aws|google\s+cloud|microsoft|azure|digitalocean|vultr|linode|akamai|hetzner|ovh|oracle\s+cloud|cloudflare|choopa|dmit|bandwagon|it7|racknerd|contabo|scaleway|upcloud|kamatera|leaseweb|quadranet|psychz|zenlayer|cogent|gcore|datacamp|m247|hostinger|hostwinds|colocrossing|claw|bwh)\b/i;

function inferUsageFromOrg(org: string | null | undefined): IpPurityUsageType {
  if (!org) return "unknown";
  return KNOWN_CLOUD_ORG_RE.test(org) ? "hosting" : "unknown";
}

/** 构造在目标节点执行的纯 POSIX sh 多库双栈探测脚本（兼容 Alpine BusyBox ash，全程零内嵌单引号）。 */
export function buildNativeIpPurityCommand(apiKeys: IpPurityApiKeys = {}): string {
  const p = NATIVE_IP_PURITY_PREFIX;
  const ipinfoToken = sanitizeApiKey(apiKeys.ipinfoToken);
  const ipregistryKey = sanitizeApiKey(apiKeys.ipregistryKey);
  const ip2locationKey = sanitizeApiKey(apiKeys.ip2locationKey);
  const abuseIpdbKey = sanitizeApiKey(apiKeys.abuseIpdbKey);
  const ipapiKey = sanitizeApiKey(apiKeys.ipapiKey);

  const ipapiFetchCmd = ipapiKey
    ? `  cget "https://api.ipapi.is/?q=$ip&key=${ipapiKey}" "$TMPD/\${tag}_ipapi" &`
    : '  (cget "http://ip-api.com/json/$ip?fields=status,countryCode,city,isp,org,as,reverse,mobile,proxy,hosting" "$TMPD/${tag}_ipapi"; if ! grep -q "\\"status\\":\\"success\\"" "$TMPD/${tag}_ipapi" 2>/dev/null; then cget "https://api.ipapi.is/?q=$ip" "$TMPD/${tag}_ipapi"; fi) &';
  const ipinfoUrl = ipinfoToken
    ? "https://ipinfo.io/$ip/json?token=" + ipinfoToken
    : "https://ipinfo.io/$ip/json";
  const ip2locUrl = ip2locationKey
    ? "https://api.ip2location.io/?ip=$ip&key=" + ip2locationKey
    : "https://api.ip2location.io/?ip=$ip";

  const optionalProbes: string[] = [];
  if (ipregistryKey) {
    optionalProbes.push(
      `  cget "https://api.ipregistry.co/$ip?key=${ipregistryKey}&fields=ip,company.name,company.type,connection.asn,connection.type,location.country.code,location.city,security" "$TMPD/\${tag}_ipreg" &`,
      '  p8=$!;',
    );
  }
  if (abuseIpdbKey) {
    optionalProbes.push(
      `  cget "https://api.abuseipdb.com/api/v2/check" "$TMPD/\${tag}_abuse" -G --data-urlencode "ipAddress=$ip" -d "maxAgeInDays=90" -H "Key: ${abuseIpdbKey}" -H "Accept: application/json" &`,
      '  p9=$!;',
    );
  }

  return [
    "sh -c '",
    "if ! command -v curl >/dev/null 2>&1; then",
    `  echo "${p}NO_CURL";`,
    "  exit 0;",
    "fi;",
    'UA="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";',
    'TMPD=$(mktemp -d 2>/dev/null || echo "/tmp/lumina_ip_$$");',
    'mkdir -p "$TMPD";',
    'trap "rm -rf \\"$TMPD\\"" EXIT;',
    'cget() {',
    '  url="$1"; out="$2"; shift 2;',
    '  curl -g -fsS --max-time 12 --connect-timeout 6 -A "$UA" "$@" "$url" 2>/dev/null | tr -d "\\r\\n" > "$out";',
    '  if [ ! -s "$out" ]; then',
    '    sleep 1;',
    '    curl -g -fsS --max-time 12 --connect-timeout 6 -A "$UA" "$@" "$url" 2>/dev/null | tr -d "\\r\\n" > "$out";',
    '  fi;',
    '};',
    'fetch_ip() {',
    '  fam="$1"; shift;',
    '  for u in "$@"; do',
    '    res=$(curl -g -"$fam" -fsS --max-time 6 --connect-timeout 3 "$u" 2>/dev/null | tr -d "\\r\\n ");',
    '    case "$fam:$res" in',
    '      4:*.*.*.*) echo "$res"; return 0 ;;',
    '      6:*:*) echo "$res"; return 0 ;;',
    '    esac;',
    '  done;',
    '  return 1;',
    '};',
    'rev_ip6() {',
    '  printf "%s" "$1" | awk -F: "{ n=NF; z=0; for(i=1;i<=n;i++) if(\\$i==\\"\\") { z=i; break } out=\\"\\"; if(z>0) { miss=8-(n-1); if(\\$1==\\"\\") miss++; if(\\$n==\\"\\") miss++; for(i=1;i<=n;i++) { if(\\$i==\\"\\") { while(miss>0) { out=out \\"0000\\"; miss-- } } else { h=tolower(\\$i); while(length(h)<4) h=\\"0\\" h; out=out h } } } else { for(i=1;i<=n;i++) { h=tolower(\\$i); while(length(h)<4) h=\\"0\\" h; out=out h } } if(length(out)==32) { r=\\"\\"; for(i=32;i>=1;i--) r=r (r?\\".\\":\\"\\") substr(out,i,1); print r } }" 2>/dev/null;',
    '};',
    'dnsbl_doh() {',
    '  q="$1"; name="$2"; out="$3";',
    '  res=$(curl -g -fsS --max-time 5 --connect-timeout 3 "https://dns.google/resolve?name=$q&type=A" 2>/dev/null);',
    '  if printf "%s" "$res" | grep -qE "\\"data\\":\\"127\\.0\\.[01]\\.[1-9][0-9]*\\""; then echo "$name" > "$out"; fi;',
    '};',
    'dnsbl_local() {',
    '  q="$1"; name="$2"; out="$3"; ans="";',
    '  if command -v getent >/dev/null 2>&1; then ans=$(getent ahostsv4 "$q" 2>/dev/null | awk "{print \\$1}");',
    '  elif command -v nslookup >/dev/null 2>&1; then ans=$(nslookup "$q" 2>/dev/null); fi;',
    '  if printf "%s" "$ans" | grep -qE "127\\.0\\.0\\.([2-9]|1[01])([^0-9]|$)"; then echo "$name" > "$out"; fi;',
    '};',
    'check_dnsbl() {',
    '  tag="$1"; ip="$2"; rev=""; doh_list=""; loc_list=""; cnt=0;',
    '  if [ "$tag" = "V4" ]; then',
    '    oldifs="$IFS"; IFS=.; set -- $ip; IFS="$oldifs";',
    '    [ "$#" = "4" ] || return 0;',
    '    rev="$4.$3.$2.$1";',
    '    doh_list="SpamCop:bl.spamcop.net Barracuda:b.barracudacentral.org UCEPROTECT:dnsbl-1.uceprotect.net DroneBL:dnsbl.dronebl.org PSBL:psbl.surriel.com Mailspike:bl.mailspike.net 0spam:bl.0spam.org s5h:all.s5h.net SPFBL:dnsbl.spfbl.net BlocklistDE:bl.blocklist.de";',
    '    loc_list="Spamhaus:zen.spamhaus.org CBL:cbl.abuseat.org";',
    '  else',
    '    rev=$(rev_ip6 "$ip");',
    '    [ -n "$rev" ] || return 0;',
    '    doh_list="s5h:all.s5h.net 0spam:bl.0spam.org SPFBL:dnsbl.spfbl.net DroneBL:dnsbl.dronebl.org";',
    '    loc_list="Spamhaus:zen.spamhaus.org";',
    '  fi;',
    '  pids="";',
    '  for item in $doh_list; do',
    '    nm="${item%%:*}"; zn="${item#*:}"; cnt=$((cnt + 1));',
    '    dnsbl_doh "$rev.$zn" "$nm" "$TMPD/${tag}_bl_${cnt}" & pids="$pids $!";',
    '  done;',
    '  if command -v getent >/dev/null 2>&1 || command -v nslookup >/dev/null 2>&1; then',
    '    for item in $loc_list; do',
    '      nm="${item%%:*}"; zn="${item#*:}"; cnt=$((cnt + 1));',
    '      dnsbl_local "$rev.$zn" "$nm" "$TMPD/${tag}_bl_${cnt}" & pids="$pids $!";',
    '    done;',
    '  fi;',
    '  for pid in $pids; do wait "$pid" 2>/dev/null; done;',
    '  hits=""; i=1;',
    '  while [ "$i" -le "$cnt" ]; do',
    '    if [ -s "$TMPD/${tag}_bl_${i}" ]; then',
    '      h=$(cat "$TMPD/${tag}_bl_${i}" 2>/dev/null | tr -d "\\r\\n");',
    '      [ -n "$h" ] && hits="${hits:+$hits,}$h";',
    '    fi;',
    '    i=$((i + 1));',
    '  done;',
    '  printf "{\\"checked\\":%s,\\"hits\\":\\"%s\\"}" "$cnt" "$hits" > "$TMPD/${tag}_dnsbl";',
    '};',
    'parse_scam() {',
    '  f="$1";',
    '  sc=$(sed -n "s/.*\\"score\\"[ ]*:[ ]*\\"\\([0-9][0-9]*\\)\\".*/\\1/p" "$f" | head -n 1);',
    '  [ -n "$sc" ] || return 0;',
    '  rk=$(sed -n "s/.*\\"risk\\"[ ]*:[ ]*\\"\\([^\\"]*\\)\\".*/\\1/p" "$f" | head -n 1);',
    '  bl=false; grep -q "\\"is_blacklisted_external\\"[ ]*:[ ]*true" "$f" && bl=true;',
    '  cc=$(sed -n "/<th>Country Code<\\/th>/{n;s/.*<td>\\([A-Z][A-Z]\\)<\\/td>.*/\\1/p;}" "$f" | head -n 1);',
    '  ct=$(sed -n "/<th>Connection type<\\/th>/{n;s/.*<td>\\([^<]*\\)<\\/td>.*/\\1/p;}" "$f" | head -n 1 | tr -d "\\"\\\\");',
    '  has_yes() { [ -n "$(sed -n "/<th>$1<\\/th>/{n;/Yes/p;}" "$f" | head -n 1)" ]; };',
    '  has_no() { [ -n "$(sed -n "/<th>$1<\\/th>/{n;/>No</p;}" "$f" | head -n 1)" ]; };',
    '  vpn=false; has_yes "Anonymizing VPN" && vpn=true;',
    '  tor=false; has_yes "Tor Exit Node" && tor=true;',
    '  prox=false; (has_yes "Public Proxy" || has_yes "Web Proxy" || has_yes "Residential Proxy") && prox=true;',
    '  bot=false; has_yes "Search Engine Robot" && bot=true;',
    '  dc=false; (has_yes "Datacenter" || has_yes "Server") && dc=true;',
    '  dc_no=false; [ "$dc" = "false" ] && (has_no "Datacenter" || has_no "Server") && dc_no=true;',
    '  ls="";',
    '  for bn in Firehol IP2ProxyLite IPsum Spamhaus "X4Bnet Spambot"; do',
    '    if has_yes "$bn"; then',
    '      shrt="${bn%% *}";',
    '      [ "$shrt" = "IP2ProxyLite" ] && shrt="IP2Proxy";',
    '      ls="${ls:+$ls,}$shrt";',
    '    fi;',
    '  done;',
    '  printf "{\\"score\\":%s,\\"risk\\":\\"%s\\",\\"blacklisted\\":%s,\\"vpn\\":%s,\\"tor\\":%s,\\"proxy\\":%s,\\"bot\\":%s,\\"datacenter\\":%s,\\"non_dc\\":%s,\\"cc\\":\\"%s\\",\\"conn\\":\\"%s\\",\\"lists\\":\\"%s\\"}" "$sc" "$rk" "$bl" "$vpn" "$tor" "$prox" "$bot" "$dc" "$dc_no" "$cc" "$ct" "$ls";',
    '};',
    'probe_one() {',
    '  tag="$1"; ip="$2";',
    '  p8=""; p9="";',
    ipapiFetchCmd,
    '  p1=$!;',
    '  cget "https://proxycheck.io/v2/$ip?vpn=1&asn=1&risk=1" "$TMPD/${tag}_pc" &',
    '  p2=$!;',
    `  (cget "https://ipinfo.io/widget/demo/$ip" "$TMPD/\${tag}_ipinfo" -H "Referer: https://ipinfo.io/"; if ! grep -q "\\"data\\"" "$TMPD/\${tag}_ipinfo" 2>/dev/null; then cget "${ipinfoUrl}" "$TMPD/\${tag}_ipinfo"; fi) &`,
    '  p3=$!;',
    `  cget "${ip2locUrl}" "$TMPD/\${tag}_ip2loc" &`,
    '  p4=$!;',
    '  (curl -g -fsS --max-time 12 --connect-timeout 6 -A "$UA" "https://scamalytics.com/ip/$ip" 2>/dev/null > "$TMPD/${tag}_scam_html"; if [ ! -s "$TMPD/${tag}_scam_html" ]; then sleep 1; curl -g -fsS --max-time 12 --connect-timeout 6 -A "$UA" "https://scamalytics.com/ip/$ip" 2>/dev/null > "$TMPD/${tag}_scam_html"; fi; [ -s "$TMPD/${tag}_scam_html" ] && parse_scam "$TMPD/${tag}_scam_html" > "$TMPD/${tag}_scam" || true) &',
    '  p5=$!;',
    '  cget "https://api.ipquery.io/$ip" "$TMPD/${tag}_ipquery" &',
    '  p6=$!;',
    '  cget "https://ip.guide/$ip" "$TMPD/${tag}_ipguide" &',
    '  p7=$!;',
    '  check_dnsbl "$tag" "$ip" &',
    '  p10=$!;',
    ...optionalProbes,
    '  wait "$p1" 2>/dev/null; wait "$p2" 2>/dev/null; wait "$p3" 2>/dev/null; wait "$p4" 2>/dev/null;',
    '  wait "$p5" 2>/dev/null; wait "$p6" 2>/dev/null; wait "$p7" 2>/dev/null; wait "$p10" 2>/dev/null;',
    '  if [ -n "$p8" ]; then wait "$p8" 2>/dev/null; fi;',
    '  if [ -n "$p9" ]; then wait "$p9" 2>/dev/null; fi;',
    '  if [ ! -s "$TMPD/${tag}_scam" ] && [ ! -s "$TMPD/${tag}_ipapi" ] && [ ! -s "$TMPD/${tag}_pc" ] && [ ! -s "$TMPD/${tag}_ipinfo" ] && [ ! -s "$TMPD/${tag}_ip2loc" ] && [ ! -s "$TMPD/${tag}_ipquery" ]; then',
    '    cget "https://ipwho.is/$ip" "$TMPD/${tag}_ipwho";',
    '  fi;',
    '};',
    '(fetch_ip 4 "https://api.ipify.org" "https://ipv4.icanhazip.com" "https://ifconfig.me/ip" > "$TMPD/v4_ip" || true) & F4=$!;',
    '(fetch_ip 6 "https://api6.ipify.org" "https://ipv6.icanhazip.com" > "$TMPD/v6_ip" || true) & F6=$!;',
    'wait "$F4" 2>/dev/null; wait "$F6" 2>/dev/null;',
    'V4=$(cat "$TMPD/v4_ip" 2>/dev/null || true);',
    'V6=$(cat "$TMPD/v6_ip" 2>/dev/null || true);',
    'if [ -z "$V4" ] && [ -z "$V6" ]; then',
    `  echo "${p}NO_IP";`,
    "  exit 0;",
    "fi;",
    'if [ -n "$V4" ]; then probe_one V4 "$V4" & P4=$!; fi;',
    'if [ -n "$V6" ]; then probe_one V6 "$V6" & P6=$!; fi;',
    'if [ -n "$P4" ]; then wait "$P4" 2>/dev/null; fi;',
    'if [ -n "$P6" ]; then wait "$P6" 2>/dev/null; fi;',
    'for tag in V4 V6; do',
    `  if [ -s "$TMPD/\${tag}_scam" ]; then printf "%s%s_SCAM:%s\\n" "${p}" "$tag" "$(cat "$TMPD/\${tag}_scam")"; fi;`,
    `  if [ -s "$TMPD/\${tag}_dnsbl" ]; then printf "%s%s_DNSBL:%s\\n" "${p}" "$tag" "$(cat "$TMPD/\${tag}_dnsbl")"; fi;`,
    `  if [ -s "$TMPD/\${tag}_ipquery" ]; then printf "%s%s_IPQUERY:%s\\n" "${p}" "$tag" "$(cat "$TMPD/\${tag}_ipquery")"; fi;`,
    `  if [ -s "$TMPD/\${tag}_ipguide" ]; then printf "%s%s_IPGUIDE:%s\\n" "${p}" "$tag" "$(cat "$TMPD/\${tag}_ipguide")"; fi;`,
    `  if [ -s "$TMPD/\${tag}_ipapi" ]; then printf "%s%s_IPAPI:%s\\n" "${p}" "$tag" "$(cat "$TMPD/\${tag}_ipapi")"; fi;`,
    `  if [ -s "$TMPD/\${tag}_pc" ]; then printf "%s%s_PROXYCHECK:%s\\n" "${p}" "$tag" "$(cat "$TMPD/\${tag}_pc")"; fi;`,
    `  if [ -s "$TMPD/\${tag}_ipinfo" ]; then printf "%s%s_IPINFO:%s\\n" "${p}" "$tag" "$(cat "$TMPD/\${tag}_ipinfo")"; fi;`,
    `  if [ -s "$TMPD/\${tag}_ip2loc" ]; then printf "%s%s_IP2LOC:%s\\n" "${p}" "$tag" "$(cat "$TMPD/\${tag}_ip2loc")"; fi;`,
    `  if [ -s "$TMPD/\${tag}_ipreg" ]; then printf "%s%s_IPREG:%s\\n" "${p}" "$tag" "$(cat "$TMPD/\${tag}_ipreg")"; fi;`,
    `  if [ -s "$TMPD/\${tag}_abuse" ]; then printf "%s%s_ABUSE:%s\\n" "${p}" "$tag" "$(cat "$TMPD/\${tag}_abuse")"; fi;`,
    `  if [ -s "$TMPD/\${tag}_ipwho" ]; then printf "%s%s_IPWHO:%s\\n" "${p}" "$tag" "$(cat "$TMPD/\${tag}_ipwho")"; fi;`,
    "done;",
    `echo "${p}DONE";`,
    "'",
  ].join(" ");
}

function extractProxyCheckIpObject(
  payload: Record<string, unknown> | null,
): Record<string, unknown> | null {
  if (!payload) return null;
  const status = toStringOrNull(payload.status)?.toLowerCase();
  if (status && status !== "ok" && status !== "warning") return null;
  for (const [key, value] of Object.entries(payload)) {
    if (key === "status" || key === "node" || key === "query time" || key === "message") {
      continue;
    }
    if (isRecord(value)) return value;
  }
  return null;
}

interface RawFamilyPayloads {
  scam: Record<string, unknown> | null;
  dnsbl: Record<string, unknown> | null;
  ipquery: Record<string, unknown> | null;
  ipguide: Record<string, unknown> | null;
  ipapi: Record<string, unknown> | null;
  proxyCheck: Record<string, unknown> | null;
  ipinfo: Record<string, unknown> | null;
  ip2loc: Record<string, unknown> | null;
  ipreg: Record<string, unknown> | null;
  abuse: Record<string, unknown> | null;
  ipwho: Record<string, unknown> | null;
}

function parseIpinfoAsnOrg(rawOrg: string | null): { asn: string | null; org: string | null } {
  if (!rawOrg) return { asn: null, org: null };
  const match = rawOrg.match(/^(AS\d+)\s*(.*)$/i);
  if (match) {
    return {
      asn: match[1].toUpperCase(),
      org: match[2].trim() || null,
    };
  }
  return { asn: null, org: rawOrg };
}

function firstKnownUsageType(...candidates: Array<IpPurityUsageType | undefined>): IpPurityUsageType {
  for (const item of candidates) {
    if (item && item !== "unknown") return item;
  }
  return "unknown";
}

function buildEntryFromRawPayloads(
  family: 4 | 6,
  raw: RawFamilyPayloads,
  measuredAt: number,
): IpPurityEntry | null {
  const { scam, dnsbl, ipquery, ipguide, ipapi, ipinfo, ip2loc, ipreg, abuse, ipwho } = raw;
  const pc = extractProxyCheckIpObject(raw.proxyCheck);
  const scamScoreRaw = scam?.score != null ? Number(scam.score) : Number.NaN;
  const scamValid = Boolean(scam && Number.isFinite(scamScoreRaw));
  const dnsblCheckedRaw = dnsbl?.checked != null ? Number(dnsbl.checked) : Number.NaN;
  const dnsblChecked =
    Number.isFinite(dnsblCheckedRaw) && dnsblCheckedRaw > 0
      ? Math.floor(dnsblCheckedRaw)
      : null;
  const dnsblHits = (toStringOrNull(dnsbl?.hits) ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  const ipqueryRiskObj = ipquery && isRecord(ipquery.risk) ? ipquery.risk : null;
  const ipqueryIspObj = ipquery && isRecord(ipquery.isp) ? ipquery.isp : null;
  const ipqueryLocObj = ipquery && isRecord(ipquery.location) ? ipquery.location : null;
  const ipqueryValid = Boolean(ipquery && (ipqueryRiskObj || ipqueryIspObj || ipqueryLocObj));
  const ipguideNet = ipguide && isRecord(ipguide.network) ? ipguide.network : null;
  const ipguideAs =
    ipguideNet && isRecord(ipguideNet.autonomous_system) ? ipguideNet.autonomous_system : null;
  const ipapiIsCom = Boolean(ipapi && toStringOrNull(ipapi.status)?.toLowerCase() === "success");
  const ipapiValid = Boolean(
    ipapi && !ipapi.error && (ipapiIsCom || ipapi.ip || ipapi.asn || ipapi.location),
  );
  const ipinfoBody = ipinfo && isRecord(ipinfo.data) ? ipinfo.data : ipinfo;
  const ipinfoValid = Boolean(
    ipinfoBody && !ipinfoBody.error && (ipinfoBody.ip || ipinfoBody.country || ipinfoBody.org),
  );
  const ip2locValid = Boolean(ip2loc && !ip2loc.error && (ip2loc.country_code || ip2loc.asn || ip2loc.ip));
  const ipregValid = Boolean(ipreg && !ipreg.code && (ipreg.ip || ipreg.connection || ipreg.company));
  const abuseData = abuse && isRecord(abuse.data) ? abuse.data : null;
  const abuseValid = Boolean(abuseData && !abuse?.errors);
  const ipwhoValid = Boolean(ipwho && ipwho.success !== false && (ipwho.country_code || ipwho.connection));

  if (
    !scamValid &&
    !ipqueryValid &&
    !ipapiValid &&
    !pc &&
    !ipinfoValid &&
    !ip2locValid &&
    !ipregValid &&
    !abuseValid &&
    !ipwhoValid
  ) {
    return null;
  }

  const sources: string[] = [];
  const databases: IpPurityDatabaseResult[] = [];

  // ── 0. Scamalytics（免 Key 0–100 连续欺诈分 + 外部黑名单 + 精准代理/VPN/Tor/机房/地区） ──
  let scamalyticsScore: number | null = null;
  let scamalyticsRisk: string | null = null;
  let externalBlacklists: string[] = [];
  let scamUsage: IpPurityUsageType | undefined;
  let scamCountryCode: string | null = null;
  let scamIsDc = false;
  let scamIsVpn = false;
  let scamIsTor = false;
  let scamIsProxy = false;
  let scamIsBot = false;
  let scamBlacklisted = false;

  if (scamValid && scam) {
    sources.push("Scamalytics");
    scamalyticsScore = Math.max(0, Math.min(100, Math.round(scamScoreRaw)));
    scamalyticsRisk = toStringOrNull(scam.risk);
    scamCountryCode = toStringOrNull(scam.cc);
    scamIsDc = toBoolean(scam.datacenter);
    const scamNonDc = toBoolean(scam.non_dc);
    const scamConn = toStringOrNull(scam.conn);
    scamIsVpn = toBoolean(scam.vpn);
    scamIsTor = toBoolean(scam.tor);
    scamIsProxy = toBoolean(scam.proxy);
    scamIsBot = toBoolean(scam.bot);
    scamBlacklisted = toBoolean(scam.blacklisted);
    const rawLists = toStringOrNull(scam.lists) ?? "";
    externalBlacklists = rawLists
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    if (scamBlacklisted && externalBlacklists.length === 0) {
      externalBlacklists = ["External"];
    }
    const connUsage =
      scamConn && scamConn.toLowerCase() !== "n/a" ? normalizeUsageTypeString(scamConn) : "unknown";
    scamUsage = scamIsDc
      ? "hosting"
      : connUsage !== "unknown"
        ? connUsage
        : scamNonDc
          ? "isp"
          : "unknown";

    const scamFlags: string[] = [];
    if (scamIsTor) scamFlags.push("Tor");
    if (scamIsProxy) scamFlags.push("Proxy");
    if (scamIsVpn) scamFlags.push("VPN");
    if (externalBlacklists.length > 0) scamFlags.push("黑名单");

    databases.push({
      id: "scamalytics",
      usageType: scamUsage,
      riskScore: scamalyticsScore,
      riskLabel:
        scamFlags.length > 0
          ? `${scamFlags.join("/")} (${scamalyticsScore})`
          : `欺诈 ${scamalyticsScore}${scamalyticsRisk ? ` (${scamalyticsRisk})` : ""}`,
      ...(scamCountryCode ? { countryCode: scamCountryCode } : {}),
    });
  }

  // ── 0.5 IPQuery（免 Key 双栈机房/匿名/风控分辅助源） ──
  let ipqueryRisk: number | null = null;
  let ipqueryUsage: IpPurityUsageType | undefined;
  const ipqueryIsDc = Boolean(ipqueryRiskObj && toBoolean(ipqueryRiskObj.is_datacenter));
  const ipqueryIsMob = Boolean(ipqueryRiskObj && toBoolean(ipqueryRiskObj.is_mobile));
  const ipqueryIsVpn = Boolean(ipqueryRiskObj && toBoolean(ipqueryRiskObj.is_vpn));
  const ipqueryIsTor = Boolean(ipqueryRiskObj && toBoolean(ipqueryRiskObj.is_tor));
  const ipqueryIsProxy = Boolean(ipqueryRiskObj && toBoolean(ipqueryRiskObj.is_proxy));
  if (ipqueryValid) {
    sources.push("IPQuery");
    const rawIqRisk = ipqueryRiskObj?.risk_score != null ? Number(ipqueryRiskObj.risk_score) : Number.NaN;
    ipqueryRisk = Number.isFinite(rawIqRisk) ? Math.max(0, Math.min(100, Math.round(rawIqRisk))) : null;
    ipqueryUsage = ipqueryIsMob ? "mobile" : ipqueryIsDc ? "hosting" : "unknown";
  }

  // ── 1. ipapi（免 Key 优先 ip-api.com 含 hosting/mobile/proxy/reverse，填 Key 走 ipapi.is 完整版） ──
  const ipapiAsn = ipapiValid && !ipapiIsCom && isRecord(ipapi?.asn) ? ipapi.asn : null;
  const ipapiAsnParsed = ipapiIsCom
    ? parseIpinfoAsnOrg(toStringOrNull(ipapi?.as))
    : !ipapiAsn
      ? parseIpinfoAsnOrg(toStringOrNull(ipapi?.asn))
      : { asn: null, org: null };
  const ipapiCompany = ipapiValid && !ipapiIsCom && isRecord(ipapi?.company) ? ipapi.company : null;
  const ipapiCompanyStr = ipapiIsCom
    ? toStringOrNull(ipapi?.org) ?? toStringOrNull(ipapi?.isp)
    : !ipapiCompany
      ? toStringOrNull(ipapi?.company)
      : null;
  const ipapiLocation = ipapiValid && !ipapiIsCom && isRecord(ipapi?.location) ? ipapi.location : null;
  const ipapiFullTier = Boolean(ipapiAsn || ipapiCompany || ipapiLocation);
  const ipapiIsDatacenter = Boolean(
    ipapiValid && (ipapiIsCom ? toBoolean(ipapi?.hosting) : toBoolean(ipapi?.is_datacenter)),
  );
  const ipapiIsMobile = Boolean(
    ipapiValid && (ipapiIsCom ? toBoolean(ipapi?.mobile) : toBoolean(ipapi?.is_mobile)),
  );
  const ipapiIsProxy = Boolean(
    ipapiValid && (ipapiIsCom ? toBoolean(ipapi?.proxy) : toBoolean(ipapi?.is_proxy)),
  );
  const ipapiCountryCode = ipapiIsCom
    ? toStringOrNull(ipapi?.countryCode)
    : toStringOrNull(ipapiLocation?.country_code);
  const ipapiReverse = ipapiIsCom ? toStringOrNull(ipapi?.reverse) : null;
  let ipapiUsage: IpPurityUsageType | undefined;
  let ipapiCompanyType: IpPurityUsageType | undefined;
  let abuserScore: number | null = null;
  let abuserLevel: string | null = null;

  if (ipapiValid) {
    sources.push("ipapi");
    if (ipapiIsCom) {
      ipapiUsage = ipapiIsMobile
        ? "mobile"
        : ipapiIsDatacenter
          ? "hosting"
          : inferUsageFromOrg(ipapiCompanyStr ?? ipapiAsnParsed.org) === "hosting"
            ? "hosting"
            : "isp";
      ipapiCompanyType = ipapiUsage;
    } else if (ipapiFullTier) {
      ipapiCompanyType = normalizeUsageTypeString(ipapiCompany?.type, {
        isDatacenter: ipapiIsDatacenter,
        isMobile: ipapiIsMobile,
      });
      ipapiUsage = normalizeUsageTypeString(ipapiAsn?.type ?? ipapiCompany?.type, {
        isDatacenter: ipapiIsDatacenter,
        isMobile: ipapiIsMobile,
      });
    } else {
      const inferred = inferUsageFromOrg(ipapiCompanyStr ?? ipapiAsnParsed.org);
      ipapiCompanyType = inferred;
      ipapiUsage = inferred;
    }

    const companyAbuse = parseAbuserScoreText(ipapiCompany?.abuser_score);
    const asnAbuse = parseAbuserScoreText(ipapiAsn?.abuser_score);
    if (companyAbuse.score != null && asnAbuse.score != null) {
      if (companyAbuse.score >= asnAbuse.score) {
        abuserScore = companyAbuse.score;
        abuserLevel = companyAbuse.level ?? null;
      } else {
        abuserScore = asnAbuse.score;
        abuserLevel = asnAbuse.level ?? null;
      }
    } else if (companyAbuse.score != null) {
      abuserScore = companyAbuse.score;
      abuserLevel = companyAbuse.level ?? null;
    } else if (asnAbuse.score != null) {
      abuserScore = asnAbuse.score;
      abuserLevel = asnAbuse.level ?? null;
    }

    const ipapiFlags: string[] = [];
    if (toBoolean(ipapi?.is_tor)) ipapiFlags.push("Tor");
    if (ipapiIsProxy) ipapiFlags.push("Proxy");
    if (toBoolean(ipapi?.is_vpn)) ipapiFlags.push("VPN");
    if (toBoolean(ipapi?.is_abuser)) ipapiFlags.push("滥用");

    databases.push({
      id: "ipapi",
      usageType: ipapiUsage,
      companyType: ipapiCompanyType,
      ...(abuserScore != null ? { riskScore: Math.round(abuserScore * 100) } : {}),
      riskLabel:
        ipapiFlags.length > 0
          ? ipapiFlags.join("/")
          : abuserLevel
            ? abuserLevel
            : ipapiIsCom || ipapiFullTier
              ? "正常"
              : "基础档",
      ...(ipapiCountryCode ? { countryCode: ipapiCountryCode } : {}),
    });
  }

  // ── 2. IPinfo（兼容 widget/demo 完整类型与隐私字段 + 官方 JSON） ──
  const ipinfoParsedOrg = parseIpinfoAsnOrg(toStringOrNull(ipinfoBody?.org));
  const ipinfoAsnObj = ipinfoValid && isRecord(ipinfoBody?.asn) ? ipinfoBody.asn : null;
  const ipinfoCompanyObj = ipinfoValid && isRecord(ipinfoBody?.company) ? ipinfoBody.company : null;
  const ipinfoPrivacy = ipinfoValid && isRecord(ipinfoBody?.privacy) ? ipinfoBody.privacy : null;
  const ipinfoAbuseObj = ipinfoValid && isRecord(ipinfoBody?.abuse) ? ipinfoBody.abuse : null;
  const ipinfoIsHosting = Boolean(
    (ipinfoPrivacy && toBoolean(ipinfoPrivacy.hosting)) ||
      (ipinfoValid && toBoolean(ipinfoBody?.is_hosting)),
  );
  const ipinfoIsMobile = Boolean(ipinfoValid && toBoolean(ipinfoBody?.is_mobile));
  let ipinfoUsage: IpPurityUsageType | undefined;
  let ipinfoCompanyType: IpPurityUsageType | undefined;

  if (ipinfoValid) {
    sources.push("IPinfo");
    const explicitCompanyType = toStringOrNull(ipinfoCompanyObj?.type);
    const explicitAsnType = toStringOrNull(ipinfoAsnObj?.type);
    ipinfoCompanyType = explicitCompanyType
      ? normalizeUsageTypeString(explicitCompanyType, {
          isDatacenter: ipinfoIsHosting,
          isMobile: ipinfoIsMobile,
        })
      : ipinfoIsMobile
        ? "mobile"
        : ipinfoIsHosting
          ? "hosting"
          : inferUsageFromOrg(ipinfoParsedOrg.org);
    ipinfoUsage = explicitAsnType
      ? normalizeUsageTypeString(explicitAsnType, {
          isDatacenter: ipinfoIsHosting,
          isMobile: ipinfoIsMobile,
        })
      : ipinfoCompanyType;

    const flags: string[] = [];
    if (ipinfoPrivacy && toBoolean(ipinfoPrivacy.tor)) flags.push("Tor");
    if (ipinfoPrivacy && toBoolean(ipinfoPrivacy.proxy)) flags.push("Proxy");
    if (ipinfoPrivacy && toBoolean(ipinfoPrivacy.vpn)) flags.push("VPN");

    databases.push({
      id: "ipinfo",
      usageType: ipinfoUsage,
      companyType: ipinfoCompanyType,
      riskLabel: flags.length > 0 ? flags.join("/") : "正常",
      countryCode: toStringOrNull(ipinfoBody?.country) ?? undefined,
    });
  }

  // ── 3. ipregistry ──
  const ipregCompany = ipregValid && isRecord(ipreg?.company) ? ipreg.company : null;
  const ipregConn = ipregValid && isRecord(ipreg?.connection) ? ipreg.connection : null;
  const ipregSecurity = ipregValid && isRecord(ipreg?.security) ? ipreg.security : null;
  const ipregLoc = ipregValid && isRecord(ipreg?.location) ? ipreg.location : null;
  const ipregCountry = ipregLoc && isRecord(ipregLoc.country) ? ipregLoc.country : null;
  let ipregUsage: IpPurityUsageType | undefined;
  let ipregCompanyType: IpPurityUsageType | undefined;

  if (ipregValid) {
    sources.push("ipregistry");
    const isCloud = Boolean(ipregSecurity && toBoolean(ipregSecurity.is_cloud_provider));
    ipregCompanyType = normalizeUsageTypeString(ipregCompany?.type, { isDatacenter: isCloud });
    ipregUsage = normalizeUsageTypeString(ipregConn?.type ?? ipregCompany?.type, {
      isDatacenter: isCloud,
    });
    const flags: string[] = [];
    if (ipregSecurity && toBoolean(ipregSecurity.is_tor)) flags.push("Tor");
    if (ipregSecurity && toBoolean(ipregSecurity.is_proxy)) flags.push("Proxy");
    if (ipregSecurity && toBoolean(ipregSecurity.is_vpn)) flags.push("VPN");
    if (ipregSecurity && (toBoolean(ipregSecurity.is_abuser) || toBoolean(ipregSecurity.is_threat))) {
      flags.push("高危");
    }

    databases.push({
      id: "ipregistry",
      usageType: ipregUsage,
      companyType: ipregCompanyType,
      riskLabel: flags.length > 0 ? flags.join("/") : "正常",
      countryCode: toStringOrNull(ipregCountry?.code) ?? undefined,
    });
  }

  // ── 4. IP2Location ──
  const ip2ProxyObj = ip2locValid && isRecord(ip2loc?.proxy) ? ip2loc.proxy : null;
  const ip2IsProxy = Boolean(ip2locValid && toBoolean(ip2loc?.is_proxy));
  const ip2ProxyType = toStringOrNull(ip2ProxyObj?.proxy_type)?.toUpperCase() ?? "";
  let ip2locUsage: IpPurityUsageType | undefined;

  if (ip2locValid) {
    sources.push("IP2Location");
    const explicitUsage = toStringOrNull(ip2loc?.usage_type);
    ip2locUsage = explicitUsage
      ? normalizeUsageTypeString(explicitUsage)
      : ip2ProxyType === "DCH"
        ? "hosting"
        : ip2ProxyType === "RES"
          ? "isp"
          : inferUsageFromOrg(toStringOrNull(ip2loc?.as));

    databases.push({
      id: "ip2location",
      usageType: ip2locUsage,
      riskLabel: ip2IsProxy ? (ip2ProxyType || "代理") : "正常",
      countryCode: toStringOrNull(ip2loc?.country_code) ?? undefined,
    });
  }

  // ── 5. AbuseIPDB ──
  let abuseIpdbScore: number | null = null;
  let abuseIpdbReports: number | null = null;
  let abuseUsage: IpPurityUsageType | undefined;

  if (abuseValid && abuseData) {
    sources.push("AbuseIPDB");
    const rawScore = Number(abuseData.abuseConfidenceScore);
    abuseIpdbScore = Number.isFinite(rawScore) ? Math.max(0, Math.min(100, Math.round(rawScore))) : 0;
    const rawReports = Number(abuseData.totalReports);
    abuseIpdbReports = Number.isFinite(rawReports) ? Math.max(0, Math.floor(rawReports)) : 0;
    abuseUsage = normalizeUsageTypeString(abuseData.usageType);

    databases.push({
      id: "abuseipdb",
      usageType: abuseUsage,
      riskScore: abuseIpdbScore,
      riskLabel: `${abuseIpdbScore}% (${abuseIpdbReports}举报)`,
      countryCode: toStringOrNull(abuseData.countryCode) ?? undefined,
    });
  }

  // ── 6. ProxyCheck（暂存字段，待与独立库交叉印证后写入 databases，校准云机房一刀切误标） ──
  const pcRiskRaw = pc?.risk != null ? Number(pc.risk) : Number.NaN;
  const proxyCheckRisk = Number.isFinite(pcRiskRaw) ? pcRiskRaw : null;
  const pcType = toStringOrNull(pc?.type) ?? "";
  const pcTypeLower = pcType.toLowerCase();
  const pcIsProxy = toBoolean(pc?.proxy);
  const pcIsVpn = pcIsProxy && pcTypeLower === "vpn";
  const pcIsTor = pcTypeLower === "tor";
  const pcIsHosting = pcTypeLower === "hosting" || pcTypeLower === "datacenter";
  let pcUsage: IpPurityUsageType | undefined;

  if (pc) {
    sources.push("ProxyCheck");
    pcUsage =
      pcTypeLower && pcTypeLower !== "vpn" && pcTypeLower !== "tor"
        ? normalizeUsageTypeString(pcType, { isDatacenter: pcIsHosting })
        : pcIsHosting
          ? "hosting"
          : "unknown";
  }

  // ── 兜底 ipwho.is ──
  const ipwhoConn = ipwhoValid && isRecord(ipwho?.connection) ? ipwho.connection : null;
  if (ipwhoValid && sources.length === 0) {
    sources.push("ipwho.is");
  }

  // ── 汇总元数据 ──
  let asn: string | null = null;
  if (ipapiAsn?.asn != null) {
    const n = String(ipapiAsn.asn).replace(/^AS/i, "").trim();
    if (n) asn = `AS${n}`;
  } else if (ipapiAsnParsed.asn) {
    asn = ipapiAsnParsed.asn;
  } else if (ipinfoParsedOrg.asn) {
    asn = ipinfoParsedOrg.asn;
  } else if (ipregConn?.asn != null) {
    const n = String(ipregConn.asn).replace(/^AS/i, "").trim();
    if (n) asn = `AS${n}`;
  } else if (ip2loc?.asn != null && String(ip2loc.asn).trim()) {
    const n = String(ip2loc.asn).replace(/^AS/i, "").trim();
    if (n) asn = `AS${n}`;
  } else if (ipqueryIspObj?.asn != null) {
    const s = String(ipqueryIspObj.asn).trim();
    if (s) asn = s.toUpperCase().startsWith("AS") ? s.toUpperCase() : `AS${s}`;
  } else if (pc?.asn != null) {
    const s = String(pc.asn).trim();
    if (s) asn = s.toUpperCase().startsWith("AS") ? s.toUpperCase() : `AS${s}`;
  } else if (ipguideAs?.asn != null) {
    const n = String(ipguideAs.asn).replace(/^AS/i, "").trim();
    if (n) asn = `AS${n}`;
  } else if (ipwhoConn?.asn != null) {
    const n = String(ipwhoConn.asn).replace(/^AS/i, "").trim();
    if (n) asn = `AS${n}`;
  }

  const org =
    toStringOrNull(ipapiCompany?.name) ??
    toStringOrNull(ipapiAsn?.org) ??
    ipapiCompanyStr ??
    ipapiAsnParsed.org ??
    toStringOrNull(ipregCompany?.name) ??
    ipinfoParsedOrg.org ??
    toStringOrNull(ip2loc?.as) ??
    toStringOrNull(ipqueryIspObj?.org) ??
    toStringOrNull(abuseData?.isp) ??
    toStringOrNull(pc?.organisation) ??
    toStringOrNull(pc?.provider) ??
    toStringOrNull(ipguideAs?.organization) ??
    toStringOrNull(ipwhoConn?.org);

  const countryCode =
    ipapiCountryCode ??
    toStringOrNull(ipregCountry?.code) ??
    toStringOrNull(ipinfoBody?.country) ??
    toStringOrNull(ip2loc?.country_code) ??
    scamCountryCode ??
    toStringOrNull(ipqueryLocObj?.country_code) ??
    toStringOrNull(pc?.isocode) ??
    toStringOrNull(abuseData?.countryCode) ??
    toStringOrNull(ipwho?.country_code);

  const registeredCountryCode =
    toStringOrNull(ipapiAsn?.country) ??
    toStringOrNull(ipguideAs?.country) ??
    toStringOrNull(ipinfoAbuseObj?.country);
  const secondaryCountryCode =
    toStringOrNull(pc?.isocode) ??
    toStringOrNull(ipinfoBody?.country) ??
    toStringOrNull(ip2loc?.country_code) ??
    toStringOrNull(ipqueryLocObj?.country_code);
  const city =
    toStringOrNull(ipapiLocation?.city) ??
    toStringOrNull(ipapi?.city) ??
    toStringOrNull(ipregLoc?.city) ??
    toStringOrNull(ipinfoBody?.city) ??
    toStringOrNull(ip2loc?.city_name) ??
    toStringOrNull(ipqueryLocObj?.city) ??
    toStringOrNull(pc?.city) ??
    toStringOrNull(ipwho?.city);

  // ── 汇总风险信号（跨库交叉印证，排除云机房一刀切误标） ──
  const isDatacenter =
    scamIsDc ||
    ipqueryIsDc ||
    ipapiIsDatacenter ||
    ipinfoIsHosting ||
    Boolean(ipregSecurity && toBoolean(ipregSecurity.is_cloud_provider)) ||
    ip2locUsage === "hosting" ||
    abuseUsage === "hosting" ||
    pcIsHosting ||
    inferUsageFromOrg(org) === "hosting";
  const isMobile =
    ipqueryIsMob ||
    ipapiIsMobile ||
    ipinfoIsMobile ||
    pcTypeLower === "wireless" ||
    ip2locUsage === "mobile" ||
    abuseUsage === "mobile";
  const isAnycast =
    Boolean(ipapiValid && toBoolean(ipapi?.is_anycast)) ||
    Boolean(ipinfoValid && (toBoolean(ipinfoBody?.anycast) || toBoolean(ipinfoBody?.is_anycast)));
  const isTor =
    scamIsTor ||
    ipqueryIsTor ||
    (ipapiValid && toBoolean(ipapi?.is_tor)) ||
    Boolean(ipinfoPrivacy && toBoolean(ipinfoPrivacy.tor)) ||
    Boolean(ipregSecurity && toBoolean(ipregSecurity.is_tor)) ||
    Boolean(abuseData && toBoolean(abuseData.isTor)) ||
    ip2ProxyType === "TOR" ||
    pcIsTor;

  // 独立高置信 VPN / Proxy 证据（不含 ProxyCheck 对机房的默认 risk<=66 标记）
  const corroboratedVpn =
    scamIsVpn ||
    ipqueryIsVpn ||
    (ipapiValid && toBoolean(ipapi?.is_vpn)) ||
    Boolean(ipinfoPrivacy && toBoolean(ipinfoPrivacy.vpn)) ||
    Boolean(ipregSecurity && toBoolean(ipregSecurity.is_vpn)) ||
    ip2ProxyType === "VPN";
  const ip2ConfirmedProxy =
    ip2IsProxy &&
    ip2ProxyType !== "VPN" &&
    ip2ProxyType !== "TOR" &&
    ip2ProxyType !== "DCH" &&
    (Boolean(ip2ProxyType) || !isDatacenter);
  const corroboratedProxy =
    scamIsProxy ||
    ipqueryIsProxy ||
    ipapiIsProxy ||
    Boolean(ipinfoPrivacy && toBoolean(ipinfoPrivacy.proxy)) ||
    Boolean(ipregSecurity && toBoolean(ipregSecurity.is_proxy)) ||
    ip2ConfirmedProxy;

  // ProxyCheck 对绝大多数云厂商（阿里云/腾讯云/Vultr/Linode/Hetzner/OVH/DO）统一返回 proxy=yes, type=VPN, risk=66
  const proxyCheckUncorroboratedDatacenter = Boolean(
    pc &&
      pcIsProxy &&
      !pcIsTor &&
      isDatacenter &&
      (proxyCheckRisk == null || proxyCheckRisk <= 66) &&
      !corroboratedVpn &&
      !corroboratedProxy &&
      !isTor,
  );

  const isVpn = corroboratedVpn || (pcIsVpn && !proxyCheckUncorroboratedDatacenter);
  const isProxy =
    corroboratedProxy || (pcIsProxy && !pcIsVpn && !pcIsTor && !proxyCheckUncorroboratedDatacenter);
  const isAbuser =
    scamBlacklisted ||
    externalBlacklists.length > 0 ||
    dnsblHits.length > 0 ||
    Boolean(ipapiValid && toBoolean(ipapi?.is_abuser)) ||
    Boolean(ipregSecurity && (toBoolean(ipregSecurity.is_abuser) || toBoolean(ipregSecurity.is_threat)));
  if (dnsblChecked != null) {
    sources.push("DNSBL");
  }
  const isCrawler =
    scamIsBot ||
    Boolean(ipapiValid && toBoolean(ipapi?.is_crawler)) ||
    Boolean(ipregSecurity && toBoolean(ipregSecurity.is_known_attacker));

  if (pc) {
    databases.push({
      id: "proxycheck",
      usageType: proxyCheckUncorroboratedDatacenter ? "hosting" : pcUsage,
      ...(proxyCheckRisk != null ? { riskScore: Math.round(proxyCheckRisk) } : {}),
      riskLabel: pcIsTor
        ? "Tor"
        : proxyCheckUncorroboratedDatacenter
          ? `机房标记 (${proxyCheckRisk ?? 66})`
          : pcIsVpn
            ? `VPN (${proxyCheckRisk ?? 0})`
            : pcIsProxy
              ? `代理 (${proxyCheckRisk ?? 0})`
              : proxyCheckRisk != null
                ? `风险 ${Math.round(proxyCheckRisk)}`
                : ipPurityUsageShortLabel(pcUsage),
      countryCode: toStringOrNull(pc.isocode) ?? undefined,
    });
  }

  const usageType = firstKnownUsageType(
    ipregUsage,
    ipinfoUsage,
    ipapiUsage,
    abuseUsage,
    ip2locUsage,
    ipqueryUsage,
    scamUsage,
    pcUsage,
    isDatacenter ? "hosting" : undefined,
  );
  const companyType = firstKnownUsageType(
    ipregCompanyType,
    ipinfoCompanyType,
    ipapiCompanyType,
    usageType,
  );

  const hasRdns =
    ipinfoValid || Boolean(pc) || ipapiIsCom
      ? Boolean(
          toStringOrNull(ipinfoBody?.hostname) ||
            toStringOrNull(pc?.hostname) ||
            ipapiReverse,
        )
      : undefined;

  return evaluateIpPurity({
    family,
    usageType,
    companyType,
    asn,
    org,
    countryCode,
    registeredCountryCode,
    secondaryCountryCode,
    city,
    scamalyticsScore,
    scamalyticsRisk,
    externalBlacklists,
    dnsblChecked,
    dnsblHits,
    abuserScore,
    abuserLevel,
    abuseIpdbScore,
    abuseIpdbReports,
    proxyCheckRisk,
    proxyCheckUncorroboratedDatacenter,
    ipqueryRisk,
    hasRdns,
    signals: {
      datacenter: isDatacenter,
      proxy: isProxy,
      vpn: isVpn,
      tor: isTor,
      abuser: isAbuser,
      crawler: isCrawler,
      mobile: isMobile,
      anycast: isAnycast,
    },
    databases,
    sources,
    measuredAt,
  });
}

export function parseNativeIpPurityOutput(
  output: string,
  measuredAt: number = Date.now(),
): {
  status: IpPurityNodeOutcomeStatus;
  record: NodeIpPurityRecord | null;
  error: string | null;
} {
  const lines = output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith(NATIVE_IP_PURITY_PREFIX));

  if (lines.length === 0) {
    return { status: "failed", record: null, error: "节点未返回纯净度探测结果" };
  }

  const createEmptyPayloads = (): RawFamilyPayloads => ({
    scam: null,
    dnsbl: null,
    ipquery: null,
    ipguide: null,
    ipapi: null,
    proxyCheck: null,
    ipinfo: null,
    ip2loc: null,
    ipreg: null,
    abuse: null,
    ipwho: null,
  });
  const v4Raw = createEmptyPayloads();
  const v6Raw = createEmptyPayloads();

  for (const line of lines) {
    const body = line.slice(NATIVE_IP_PURITY_PREFIX.length);
    if (body === "NO_CURL") {
      return { status: "no-curl", record: null, error: "节点未安装 curl" };
    }
    if (body === "NO_IP") {
      return { status: "no-ip", record: null, error: "未能获取节点公网 IPv4 / IPv6" };
    }

    const match = body.match(
      /^(V4|V6)_(SCAM|DNSBL|IPQUERY|IPGUIDE|IPAPI|PROXYCHECK|IPINFO|IP2LOC|IPREG|ABUSE|IPWHO):(.*)$/,
    );
    if (!match) continue;
    const target = match[1] === "V4" ? v4Raw : v6Raw;
    const kind = match[2];
    const parsed = safeJsonParse(match[3]);
    if (kind === "SCAM") target.scam = parsed;
    else if (kind === "DNSBL") target.dnsbl = parsed;
    else if (kind === "IPQUERY") target.ipquery = parsed;
    else if (kind === "IPGUIDE") target.ipguide = parsed;
    else if (kind === "IPAPI") target.ipapi = parsed;
    else if (kind === "PROXYCHECK") target.proxyCheck = parsed;
    else if (kind === "IPINFO") target.ipinfo = parsed;
    else if (kind === "IP2LOC") target.ip2loc = parsed;
    else if (kind === "IPREG") target.ipreg = parsed;
    else if (kind === "ABUSE") target.abuse = parsed;
    else if (kind === "IPWHO") target.ipwho = parsed;
  }

  const v4 = buildEntryFromRawPayloads(4, v4Raw, measuredAt);
  const v6 = buildEntryFromRawPayloads(6, v6Raw, measuredAt);

  if (!v4 && !v6) {
    return {
      status: "failed",
      record: null,
      error: "第三方风控接口不可达或限流，未获得有效评分",
    };
  }

  return {
    status: "updated",
    record: {
      ...(v4 ? { v4 } : {}),
      ...(v6 ? { v6 } : {}),
    },
    error: null,
  };
}

/** 通过 Komari 原生远程执行批量探测节点 IPv4 / IPv6 纯净度与多库 IP 类型。 */
export async function runNativeIpPurityProbe({
  clients,
  apiKeys,
  twoFactorCode,
  signal,
  onProgress,
}: {
  clients: string[];
  apiKeys?: IpPurityApiKeys;
  twoFactorCode?: string;
  signal?: AbortSignal;
  onProgress?: (finished: number, total: number) => void;
}): Promise<IpPurityProbeReport> {
  const uniqueClients = Array.from(new Set(clients.map((id) => id.trim()).filter(Boolean)));
  if (uniqueClients.length === 0) {
    throw new Error("没有可探测的目标节点");
  }

  const measuredAt = Date.now();
  const execResult = await runKomariExecTask(
    uniqueClients,
    buildNativeIpPurityCommand(apiKeys),
    {
      twoFactorCode,
      pollIntervalMs: POLL_INTERVAL_MS,
      pollTimeoutMs: POLL_TIMEOUT_MS,
      signal,
      isRowComplete: (row) =>
        Boolean(row.finishedAt) ||
        row.result.includes(`${NATIVE_IP_PURITY_PREFIX}DONE`) ||
        row.result.includes(`${NATIVE_IP_PURITY_PREFIX}NO_CURL`) ||
        row.result.includes(`${NATIVE_IP_PURITY_PREFIX}NO_IP`),
      onProgress,
    },
  );

  const outcomes: IpPurityNodeOutcome[] = [];
  const updatedResults: IpPurityResults = {};
  const disabledSet = new Set(execResult.disabledClients);

  for (const uuid of uniqueClients) {
    const rec = execResult.results.get(uuid);
    if (disabledSet.has(uuid)) {
      outcomes.push({
        uuid,
        status: "failed",
        record: null,
        error: EXEC_DISABLED_REASON,
      });
      continue;
    }
    if (!rec) {
      outcomes.push({
        uuid,
        status: "timeout",
        record: null,
        error: "节点未响应或已离线",
      });
      continue;
    }

    const parsed = parseNativeIpPurityOutput(rec.result || "", measuredAt);
    if (parsed.status === "updated" && parsed.record) {
      updatedResults[uuid] = parsed.record;
      outcomes.push({
        uuid,
        status: "updated",
        record: parsed.record,
        error: null,
      });
    } else if (rec.finishedAt == null && rec.exitCode == null) {
      outcomes.push({
        uuid,
        status: "timeout",
        record: null,
        error: "节点执行超时",
      });
    } else {
      outcomes.push({
        uuid,
        status: parsed.status,
        record: null,
        error: parsed.error,
      });
    }
  }

  return {
    taskId: execResult.taskId,
    outcomes,
    updatedResults,
    measuredAt,
  };
}
