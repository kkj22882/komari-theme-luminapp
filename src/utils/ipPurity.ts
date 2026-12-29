/**
 * IP 纯净度评分模型与多数据库 IP 类型对照结构（支持 IPv4 / IPv6 双栈）。
 *
 * 参考 ip.net.coffee / ipsuper.com / IPQuality（IP.Check.Place）主流体系：
 * 1. 「纯净度评分（0–100）」与「IP 类型（使用类型 / 公司类型 / 原生性）」清晰解耦：
 *    - 纯净度只针对真正的污染/风险信号扣分（AbuseIPDB 滥用置信分、Proxy/VPN/Tor、
 *      历史滥用/Bot、网段滥用率、ProxyCheck 风险分）；干净无污染的机房或广播 IP 依然保持高纯净度；
 *    - IP 类型（机房 IDC / 家宽 ISP / 商宽 / 教育 / 移动）与原生/广播作为客观属性独立展示，
 *      并在多库对照表中呈现 IPinfo / ipregistry / ipapi / IP2Location / AbuseIPDB / ProxyCheck 各自结论。
 * 2. 隐私原则：仅持久化脱敏后的评分、ASN/地区与各库风控维度，绝不保存真实公网 IP。
 */

export type IpPurityLevel = "excellent" | "good" | "fair" | "poor";

export type IpPurityUsageType =
  | "isp"
  | "mobile"
  | "business"
  | "education"
  | "hosting"
  | "unknown";

export type IpPurityNativeType = "native" | "broadcast" | "anycast" | "unknown";

export type IpPurityDatabaseId =
  | "ipinfo"
  | "ipregistry"
  | "ipapi"
  | "ip2location"
  | "abuseipdb"
  | "scamalytics"
  | "proxycheck";

export const IP_PURITY_DATABASE_LABELS: Record<IpPurityDatabaseId, string> = {
  ipinfo: "IPinfo",
  ipregistry: "ipregistry",
  ipapi: "ipapi",
  ip2location: "IP2Location",
  abuseipdb: "AbuseIPDB",
  scamalytics: "Scamalytics",
  proxycheck: "ProxyCheck",
};

export const IP_PURITY_DATABASE_ORDER: readonly IpPurityDatabaseId[] = [
  "scamalytics",
  "ipinfo",
  "ipregistry",
  "ipapi",
  "ip2location",
  "abuseipdb",
  "proxycheck",
];

export interface IpPurityDatabaseResult {
  id: IpPurityDatabaseId;
  /** 该库判定的使用类型（Usage Type） */
  usageType?: IpPurityUsageType;
  /** 该库判定的公司/机构类型（Company Type） */
  companyType?: IpPurityUsageType;
  /** 该库风险/滥用分（0–100，越高越危险） */
  riskScore?: number | null;
  /** 简短风控状态说明（如 "Low" / "0 举报" / "正常" / "VPN"） */
  riskLabel?: string;
  /** 该库识别到的国家代码 */
  countryCode?: string;
}

export interface IpPuritySignals {
  datacenter: boolean;
  proxy: boolean;
  vpn: boolean;
  tor: boolean;
  abuser: boolean;
  crawler: boolean;
  mobile?: boolean;
  anycast?: boolean;
}

export interface IpPurityDeduction {
  label: string;
  points: number;
}

export interface IpPurityScenarioScores {
  ai: number;
  streaming: number;
  social: number;
}

export interface IpPurityEntry {
  family: 4 | 6;
  /** 0–100 综合纯净度评分（越高越纯净，100 = 0 风险污染） */
  score: number;
  level: IpPurityLevel;
  /** 综合使用类型（Usage Type） */
  usageType: IpPurityUsageType;
  /** 综合公司/机构类型（Company Type） */
  companyType?: IpPurityUsageType;
  nativeType: IpPurityNativeType;
  asn?: string;
  org?: string;
  countryCode?: string;
  registeredCountryCode?: string;
  city?: string;
  /** Scamalytics 连续欺诈分（0–100，越高越脏） */
  scamalyticsScore?: number | null;
  /** Scamalytics 风险等级（low / medium / high / very high） */
  scamalyticsRisk?: string;
  /** 命中的外部黑名单（如 Firehol / IPsum / Spamhaus / IP2Proxy / X4Bnet） */
  externalBlacklists?: string[];
  /** 实时 DNSBL 黑名单已检家数（IPv4 最多 12 家，IPv6 最多 5 家） */
  dnsblChecked?: number;
  /** 实时 DNSBL 命中的黑名单列表（如 SpamCop / Barracuda / UCEPROTECT） */
  dnsblHits?: string[];
  /** 网段/机构滥用率（0–1，源自 ipapi.is abuser_score） */
  abuserScore?: number | null;
  /** 滥用率等级描述（Low / Elevated / High / Very High） */
  abuserLevel?: string;
  /** AbuseIPDB 滥用置信分（0–100） */
  abuseIpdbScore?: number | null;
  /** AbuseIPDB 近期举报总数 */
  abuseIpdbReports?: number | null;
  /** ProxyCheck 独立风控分（0–100，越高越危险） */
  proxyCheckRisk?: number | null;
  /** 是否存在反向 DNS (PTR) 记录（不保存具体主机名） */
  hasRdns?: boolean;
  signals: IpPuritySignals;
  deductions: IpPurityDeduction[];
  /** 多数据库 IP 类型与风险分对照明细 */
  databases: IpPurityDatabaseResult[];
  sources: string[];
  /** Unix 毫秒时间戳 */
  measuredAt: number;
}

export interface NodeIpPurityRecord {
  v4?: IpPurityEntry;
  v6?: IpPurityEntry;
}

export type IpPurityResults = Record<string, NodeIpPurityRecord>;

export interface RawIpPurityEvidence {
  family: 4 | 6;
  usageType?: IpPurityUsageType;
  companyType?: IpPurityUsageType;
  asn?: string | null;
  org?: string | null;
  countryCode?: string | null;
  registeredCountryCode?: string | null;
  secondaryCountryCode?: string | null;
  city?: string | null;
  scamalyticsScore?: number | null;
  scamalyticsRisk?: string | null;
  externalBlacklists?: string[];
  dnsblChecked?: number | null;
  dnsblHits?: string[];
  abuserScore?: number | null;
  abuserLevel?: string | null;
  abuseIpdbScore?: number | null;
  abuseIpdbReports?: number | null;
  proxyCheckRisk?: number | null;
  /** ProxyCheck 仅因云机房段返回默认的 <=66 风险且无其他库印证为 VPN/Proxy/Tor */
  proxyCheckUncorroboratedDatacenter?: boolean;
  /** IPQuery 风险分（0–100） */
  ipqueryRisk?: number | null;
  /** 是否检测到反向 DNS (PTR) 记录；未拿到支持 rDNS 的库时为 undefined */
  hasRdns?: boolean;
  signals: Partial<IpPuritySignals>;
  databases?: IpPurityDatabaseResult[];
  sources: string[];
  measuredAt?: number;
}

const VALID_LEVELS = new Set<IpPurityLevel>(["excellent", "good", "fair", "poor"]);
const VALID_USAGE_TYPES = new Set<IpPurityUsageType>([
  "isp",
  "mobile",
  "business",
  "education",
  "hosting",
  "unknown",
]);
const VALID_NATIVE_TYPES = new Set<IpPurityNativeType>([
  "native",
  "broadcast",
  "anycast",
  "unknown",
]);
const VALID_DATABASE_IDS = new Set<IpPurityDatabaseId>(IP_PURITY_DATABASE_ORDER);

function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function cleanText(value: unknown, maxLength = 80): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim().replace(/\s+/g, " ");
  return trimmed ? trimmed.slice(0, maxLength) : undefined;
}

function cleanCountryCode(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const upper = value.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(upper) ? upper : undefined;
}

export function resolveIpPurityLevel(score: number): IpPurityLevel {
  if (score >= 90) return "excellent";
  if (score >= 75) return "good";
  if (score >= 50) return "fair";
  return "poor";
}

export function ipPurityLevelLabel(level: IpPurityLevel): string {
  switch (level) {
    case "excellent":
      return "极净";
    case "good":
      return "纯净";
    case "fair":
      return "一般";
    case "poor":
      return "污染";
  }
}

export function ipPurityUsageLabel(type: IpPurityUsageType | undefined): string {
  switch (type) {
    case "isp":
      return "家宽 ISP";
    case "mobile":
      return "移动网络";
    case "business":
      return "商业专线";
    case "education":
      return "教育网";
    case "hosting":
      return "机房 IDC";
    default:
      return "未知";
  }
}

export function ipPurityUsageShortLabel(type: IpPurityUsageType | undefined): string {
  switch (type) {
    case "isp":
      return "家宽";
    case "mobile":
      return "移动";
    case "business":
      return "商宽";
    case "education":
      return "教育";
    case "hosting":
      return "机房";
    default:
      return "—";
  }
}

export function ipPurityNativeLabel(type: IpPurityNativeType): string {
  switch (type) {
    case "native":
      return "原生 IP";
    case "broadcast":
      return "广播 IP";
    case "anycast":
      return "任播 IP";
    default:
      return "归属未知";
  }
}

/** 解析 ipapi.is 风格的 abuser_score 字符串，如 `"0.0125 (Elevated)"`。 */
export function parseAbuserScoreText(
  raw: unknown,
): { score: number | null; level?: string } {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return { score: Math.max(0, Math.min(1, raw)) };
  }
  if (typeof raw !== "string") return { score: null };
  const trimmed = raw.trim();
  if (!trimmed) return { score: null };
  const numMatch = trimmed.match(/(\d+(?:\.\d+)?)/);
  const levelMatch = trimmed.match(/\(([^)]+)\)/);
  const parsed = numMatch ? Number.parseFloat(numMatch[1]) : Number.NaN;
  return {
    score: Number.isFinite(parsed) ? Math.max(0, Math.min(1, parsed)) : null,
    level: levelMatch ? levelMatch[1].trim().slice(0, 24) : undefined,
  };
}

/**
 * 映射各大数据库（IPinfo / ipregistry / ipapi / IP2Location / AbuseIPDB / ProxyCheck）
 * 返回的网络类型字符串到统一枚举。
 */
export function normalizeUsageTypeString(
  raw: unknown,
  hints?: { isDatacenter?: boolean; isMobile?: boolean },
): IpPurityUsageType {
  if (hints?.isMobile) return "mobile";
  const text = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (
    text === "mob" ||
    text === "mobile" ||
    text === "wireless" ||
    text === "cellular" ||
    text.includes("mobile isp")
  ) {
    return "mobile";
  }
  if (
    text === "isp" ||
    text === "isp/mob" ||
    text === "residential" ||
    text === "fixed line isp" ||
    text.includes("fixed line") ||
    text.includes("broadband")
  ) {
    return "isp";
  }
  if (
    text === "com" ||
    text === "business" ||
    text === "commercial" ||
    text === "corporate" ||
    text === "gov" ||
    text === "mil" ||
    text === "org"
  ) {
    return "business";
  }
  if (text === "edu" || text === "education" || text === "university" || text === "lib") {
    return "education";
  }
  if (
    text === "dch" ||
    text === "cdn" ||
    text === "ses" ||
    text === "hosting" ||
    text === "datacenter" ||
    text === "data center" ||
    text.includes("data center") ||
    text.includes("web hosting") ||
    text.includes("transit") ||
    text === "vpn" ||
    hints?.isDatacenter
  ) {
    return "hosting";
  }
  return "unknown";
}

function resolveNativeType(
  countryCode: string | undefined,
  registeredCountryCode: string | undefined,
  secondaryCountryCode: string | undefined,
  isAnycast: boolean,
): IpPurityNativeType {
  if (isAnycast) return "anycast";
  if (countryCode && registeredCountryCode) {
    if (countryCode !== registeredCountryCode) return "broadcast";
    if (secondaryCountryCode && secondaryCountryCode !== countryCode) return "broadcast";
    return "native";
  }
  if (countryCode && secondaryCountryCode) {
    return countryCode === secondaryCountryCode ? "native" : "broadcast";
  }
  return "unknown";
}

/**
 * 计算 0–100 纯净度评分（与 IP 类型/原生性解耦）：
 * 仅对真正的风险、污染、滥用、匿名代理因子扣分，干净无污染的机房或广播 IP 亦可保持极高纯净度。
 */
export function evaluateIpPurity(evidence: RawIpPurityEvidence): IpPurityEntry {
  const signals: IpPuritySignals = {
    datacenter: Boolean(evidence.signals.datacenter),
    proxy: Boolean(evidence.signals.proxy),
    vpn: Boolean(evidence.signals.vpn),
    tor: Boolean(evidence.signals.tor),
    abuser: Boolean(evidence.signals.abuser),
    crawler: Boolean(evidence.signals.crawler),
    ...(evidence.signals.mobile ? { mobile: true } : {}),
    ...(evidence.signals.anycast ? { anycast: true } : {}),
  };

  const usageType =
    evidence.usageType && evidence.usageType !== "unknown"
      ? evidence.usageType
      : normalizeUsageTypeString(undefined, {
          isDatacenter: signals.datacenter,
          isMobile: signals.mobile,
        });
  const companyType =
    evidence.companyType && evidence.companyType !== "unknown"
      ? evidence.companyType
      : undefined;
  if (usageType === "hosting") {
    signals.datacenter = true;
  }

  const countryCode = cleanCountryCode(evidence.countryCode);
  const registeredCountryCode = cleanCountryCode(evidence.registeredCountryCode);
  const secondaryCountryCode = cleanCountryCode(evidence.secondaryCountryCode);
  const nativeType = resolveNativeType(
    countryCode,
    registeredCountryCode,
    secondaryCountryCode,
    Boolean(signals.anycast),
  );

  const deductions: IpPurityDeduction[] = [];
  const isHosting = usageType === "hosting" || signals.datacenter;
  const hasRdns = typeof evidence.hasRdns === "boolean" ? evidence.hasRdns : undefined;

  // 0. 网络属性与基础设施信任基线（对齐 ip.net.coffee / ipfinal.com：
  //    原生干净家宽可拿 95–100 极净；干净原生机房/服务器约 78–85 纯净；广播与缺失 rDNS 适度扣分）
  if (isHosting) {
    deductions.push({ label: "机房 / 服务器 IP", points: 15 });
  } else if (usageType === "business") {
    deductions.push({ label: "商业专线属性", points: 6 });
  }

  if (nativeType === "broadcast") {
    deductions.push({ label: "异地广播 IP", points: 6 });
  } else if (nativeType === "anycast") {
    deductions.push({ label: "任播 Anycast", points: 4 });
  }

  if (isHosting && hasRdns === false) {
    deductions.push({ label: "无反向 DNS (rDNS)", points: 4 });
  }

  // 1. 连续欺诈 / 滥用评分主基准（Scamalytics + AbuseIPDB 协同，避免双库叠加过度扣分）
  const scamalyticsScore =
    typeof evidence.scamalyticsScore === "number" && Number.isFinite(evidence.scamalyticsScore)
      ? Math.max(0, Math.min(100, Math.round(evidence.scamalyticsScore)))
      : null;
  const scamalyticsRisk = cleanText(evidence.scamalyticsRisk, 24);
  const externalBlacklists = Array.from(
    new Set(
      (evidence.externalBlacklists ?? [])
        .map((item) => cleanText(item, 24))
        .filter((item): item is string => Boolean(item)),
    ),
  ).slice(0, 6);
  const dnsblChecked =
    typeof evidence.dnsblChecked === "number" &&
    Number.isFinite(evidence.dnsblChecked) &&
    evidence.dnsblChecked > 0
      ? Math.min(64, Math.floor(evidence.dnsblChecked))
      : undefined;
  const dnsblHits = Array.from(
    new Set(
      (evidence.dnsblHits ?? [])
        .map((item) => cleanText(item, 24))
        .filter((item): item is string => Boolean(item)),
    ),
  ).slice(0, 12);
  const combinedBlacklists = Array.from(new Set([...externalBlacklists, ...dnsblHits]));
  if (combinedBlacklists.length > 0) {
    signals.abuser = true;
  }

  const abuseIpdbScore =
    typeof evidence.abuseIpdbScore === "number" && Number.isFinite(evidence.abuseIpdbScore)
      ? Math.max(0, Math.min(100, Math.round(evidence.abuseIpdbScore)))
      : null;
  const abuseIpdbReports =
    typeof evidence.abuseIpdbReports === "number" && Number.isFinite(evidence.abuseIpdbReports)
      ? Math.max(0, Math.floor(evidence.abuseIpdbReports))
      : null;

  if (scamalyticsScore != null && scamalyticsScore > 0 && abuseIpdbScore != null && abuseIpdbScore > 0) {
    const scamPts = Math.min(45, Math.max(1, Math.round(scamalyticsScore * 0.4)));
    const abusePts = Math.min(38, Math.max(1, Math.round(abuseIpdbScore * 0.35)));
    deductions.push({ label: `Scamalytics 欺诈分 ${scamalyticsScore}`, points: scamPts });
    deductions.push({ label: `AbuseIPDB 滥用分 ${abuseIpdbScore}%`, points: abusePts });
  } else if (scamalyticsScore != null && scamalyticsScore > 0) {
    const pts = Math.min(55, Math.max(1, Math.round(scamalyticsScore * 0.55)));
    deductions.push({ label: `Scamalytics 欺诈分 ${scamalyticsScore}`, points: pts });
  } else if (abuseIpdbScore != null && abuseIpdbScore > 0) {
    const pts = Math.min(50, Math.max(2, Math.round(abuseIpdbScore * 0.5)));
    deductions.push({ label: `AbuseIPDB 滥用分 ${abuseIpdbScore}%`, points: pts });
  }

  // 2. 外部黑名单 + 实时 DNSBL 黑名单 / 历史滥用记录（按命中数量分级扣分）
  if (combinedBlacklists.length > 0) {
    const blPenalty =
      combinedBlacklists.length >= 3 ? 32 : combinedBlacklists.length === 2 ? 24 : 16;
    const sampleNames = combinedBlacklists.slice(0, 2).join("/");
    const suffix =
      combinedBlacklists.length > 2 ? ` 等 ${combinedBlacklists.length} 家` : "";
    deductions.push({
      label: `黑名单命中 (${sampleNames}${suffix})`,
      points: blPenalty,
    });
  } else if (signals.abuser) {
    deductions.push({ label: "历史滥用 / 黑名单", points: 22 });
  }

  // 3. 匿名通道风险（Tor / 真实代理 Proxy / 真实 VPN，组合扣分封顶 38）
  let anonPenalty = 0;
  if (signals.tor) {
    deductions.push({ label: "Tor 出口节点", points: 32 });
    anonPenalty += 32;
  }
  if (signals.proxy) {
    const pts = Math.min(20, Math.max(0, 38 - anonPenalty));
    if (pts > 0) {
      deductions.push({ label: "命中代理 Proxy", points: pts });
      anonPenalty += pts;
    }
  }
  if (signals.vpn) {
    const pts = Math.min(15, Math.max(0, 38 - anonPenalty));
    if (pts > 0) {
      deductions.push({ label: "命中 VPN 出口", points: pts });
      anonPenalty += pts;
    }
  }

  // 4. 爬虫 / Bot 特征
  if (signals.crawler) {
    deductions.push({ label: "爬虫 / Bot 特征", points: 8 });
  }

  // 5. 网段滥用率（源自 ipapi.is 完整版 abuser_score）
  const abuserScore =
    typeof evidence.abuserScore === "number" && Number.isFinite(evidence.abuserScore)
      ? Math.max(0, Math.min(1, evidence.abuserScore))
      : null;
  const abuserLevel = cleanText(evidence.abuserLevel, 24);
  const abuserLevelLower = abuserLevel?.toLowerCase() ?? "";
  if ((abuserScore != null && abuserScore >= 0.1) || abuserLevelLower.includes("very high")) {
    deductions.push({ label: "网段滥用率极高", points: 20 });
  } else if ((abuserScore != null && abuserScore >= 0.03) || abuserLevelLower === "high") {
    deductions.push({ label: "网段滥用率较高", points: 12 });
  } else if ((abuserScore != null && abuserScore >= 0.01) || abuserLevelLower.includes("elevated")) {
    deductions.push({ label: "网段滥用率偏高", points: 5 });
  }

  // 6. ProxyCheck 校准风控分：
  //    ProxyCheck 对常见云机房普遍一刀切返回 risk=66 + type=VPN；若无其他库印证，仅做轻微标记扣 3 分，
  //    避免全屏云 VPS 全部坍缩成同一个分数。
  const proxyCheckRisk =
    typeof evidence.proxyCheckRisk === "number" && Number.isFinite(evidence.proxyCheckRisk)
      ? Math.max(0, Math.min(100, Math.round(evidence.proxyCheckRisk)))
      : null;
  if (evidence.proxyCheckUncorroboratedDatacenter) {
    deductions.push({ label: "ProxyCheck 云机房标记", points: 3 });
  } else if (proxyCheckRisk != null && proxyCheckRisk > 25) {
    const factor = scamalyticsScore != null ? 0.18 : 0.3;
    const cap = scamalyticsScore != null ? 14 : 24;
    const pts = Math.min(cap, Math.max(2, Math.round((proxyCheckRisk - 25) * factor)));
    deductions.push({ label: `ProxyCheck 风险 ${proxyCheckRisk}`, points: pts });
  }

  // 7. IPQuery 补充风险分（仅在未拿到 Scamalytics / AbuseIPDB 且 IPQuery 明确报告高风险时兜底）
  const ipqueryRisk =
    typeof evidence.ipqueryRisk === "number" && Number.isFinite(evidence.ipqueryRisk)
      ? Math.max(0, Math.min(100, Math.round(evidence.ipqueryRisk)))
      : null;
  if (
    ipqueryRisk != null &&
    ipqueryRisk >= 20 &&
    scamalyticsScore == null &&
    abuseIpdbScore == null &&
    !signals.tor
  ) {
    const pts = Math.min(35, Math.max(3, Math.round(ipqueryRisk * 0.4)));
    deductions.push({ label: `IPQuery 风险 ${ipqueryRisk}`, points: pts });
  }

  const totalPenalty = deductions.reduce((sum, item) => sum + item.points, 0);
  const score = clampScore(100 - totalPenalty);

  const uniqueSources = Array.from(
    new Set(
      evidence.sources
        .map((item) => cleanText(item, 32))
        .filter((item): item is string => Boolean(item)),
    ),
  );

  const databases = (evidence.databases ?? [])
    .filter((item) => VALID_DATABASE_IDS.has(item.id))
    .sort(
      (a, b) =>
        IP_PURITY_DATABASE_ORDER.indexOf(a.id) - IP_PURITY_DATABASE_ORDER.indexOf(b.id),
    );

  return {
    family: evidence.family,
    score,
    level: resolveIpPurityLevel(score),
    usageType,
    ...(companyType ? { companyType } : {}),
    nativeType,
    ...(cleanText(evidence.asn, 24) ? { asn: cleanText(evidence.asn, 24) } : {}),
    ...(cleanText(evidence.org, 64) ? { org: cleanText(evidence.org, 64) } : {}),
    ...(countryCode ? { countryCode } : {}),
    ...(registeredCountryCode ? { registeredCountryCode } : {}),
    ...(cleanText(evidence.city, 48) ? { city: cleanText(evidence.city, 48) } : {}),
    ...(scamalyticsScore != null ? { scamalyticsScore } : {}),
    ...(scamalyticsRisk ? { scamalyticsRisk } : {}),
    ...(externalBlacklists.length > 0 ? { externalBlacklists } : {}),
    ...(dnsblChecked !== undefined ? { dnsblChecked } : {}),
    ...(dnsblHits.length > 0 ? { dnsblHits } : {}),
    ...(abuserScore != null ? { abuserScore } : {}),
    ...(abuserLevel ? { abuserLevel } : {}),
    ...(abuseIpdbScore != null ? { abuseIpdbScore } : {}),
    ...(abuseIpdbReports != null ? { abuseIpdbReports } : {}),
    ...(proxyCheckRisk != null ? { proxyCheckRisk } : {}),
    ...(hasRdns !== undefined ? { hasRdns } : {}),
    signals,
    deductions,
    databases,
    sources: uniqueSources,
    measuredAt:
      typeof evidence.measuredAt === "number" &&
      Number.isFinite(evidence.measuredAt) &&
      evidence.measuredAt > 0
        ? Math.floor(evidence.measuredAt)
        : Date.now(),
  };
}

/**
 * 场景适配参考分（AI / 流媒体 / 社媒跨境）：
 * 在综合纯净度基线之上，按各业务场景对原生性与住宅属性的额外敏感度微调。
 */
export function computeIpPurityScenarios(entry: IpPurityEntry): IpPurityScenarioScores {
  const isHosting = entry.usageType === "hosting" || entry.signals.datacenter;
  const isBroadcast = entry.nativeType === "broadcast";
  const hasAnon = entry.signals.proxy || entry.signals.vpn || entry.signals.tor;

  const ai = clampScore(
    entry.score -
      (isBroadcast ? 4 : 0) -
      (hasAnon ? 10 : 0),
  );

  const streaming = clampScore(
    entry.score -
      (isHosting ? 4 : 0) -
      (isBroadcast ? 10 : 0) -
      (hasAnon ? 10 : 0),
  );

  const social = clampScore(
    entry.score -
      (isHosting ? 12 : entry.usageType === "business" ? 4 : 0) -
      (isBroadcast ? 8 : 0) -
      (entry.signals.crawler || entry.signals.abuser ? 8 : 0),
  );

  return { ai, streaming, social };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function normalizeDatabaseResult(raw: unknown): IpPurityDatabaseResult | null {
  if (!isRecord(raw) || !VALID_DATABASE_IDS.has(raw.id as IpPurityDatabaseId)) {
    return null;
  }
  const id = raw.id as IpPurityDatabaseId;
  const usageType = VALID_USAGE_TYPES.has(raw.usageType as IpPurityUsageType)
    ? (raw.usageType as IpPurityUsageType)
    : undefined;
  const companyType = VALID_USAGE_TYPES.has(raw.companyType as IpPurityUsageType)
    ? (raw.companyType as IpPurityUsageType)
    : undefined;
  const riskScore =
    typeof raw.riskScore === "number" && Number.isFinite(raw.riskScore)
      ? clampScore(raw.riskScore)
      : undefined;
  const riskLabel = cleanText(raw.riskLabel, 24);
  const countryCode = cleanCountryCode(raw.countryCode);

  return {
    id,
    ...(usageType ? { usageType } : {}),
    ...(companyType ? { companyType } : {}),
    ...(riskScore !== undefined ? { riskScore } : {}),
    ...(riskLabel ? { riskLabel } : {}),
    ...(countryCode ? { countryCode } : {}),
  };
}

function normalizeEntry(raw: unknown, expectedFamily: 4 | 6): IpPurityEntry | undefined {
  if (!isRecord(raw)) return undefined;
  const rawScore = Number(raw.score);
  if (!Number.isFinite(rawScore)) return undefined;
  const score = clampScore(rawScore);
  const level = VALID_LEVELS.has(raw.level as IpPurityLevel)
    ? (raw.level as IpPurityLevel)
    : resolveIpPurityLevel(score);
  const usageType = VALID_USAGE_TYPES.has(raw.usageType as IpPurityUsageType)
    ? (raw.usageType as IpPurityUsageType)
    : "unknown";
  const companyType = VALID_USAGE_TYPES.has(raw.companyType as IpPurityUsageType)
    ? (raw.companyType as IpPurityUsageType)
    : undefined;
  const nativeType = VALID_NATIVE_TYPES.has(raw.nativeType as IpPurityNativeType)
    ? (raw.nativeType as IpPurityNativeType)
    : "unknown";

  const rawSignals = isRecord(raw.signals) ? raw.signals : {};
  const signals: IpPuritySignals = {
    datacenter: Boolean(rawSignals.datacenter),
    proxy: Boolean(rawSignals.proxy),
    vpn: Boolean(rawSignals.vpn),
    tor: Boolean(rawSignals.tor),
    abuser: Boolean(rawSignals.abuser),
    crawler: Boolean(rawSignals.crawler),
    ...(rawSignals.mobile ? { mobile: true } : {}),
    ...(rawSignals.anycast ? { anycast: true } : {}),
  };

  const deductions: IpPurityDeduction[] = Array.isArray(raw.deductions)
    ? raw.deductions
        .filter(isRecord)
        .map((item) => {
          const label = cleanText(item.label, 48);
          const points = Number(item.points);
          if (!label || !Number.isFinite(points) || points <= 0) return null;
          return { label, points: Math.round(points) };
        })
        .filter((item): item is IpPurityDeduction => item !== null)
        .slice(0, 10)
    : [];

  const databases: IpPurityDatabaseResult[] = Array.isArray(raw.databases)
    ? raw.databases
        .map(normalizeDatabaseResult)
        .filter((item): item is IpPurityDatabaseResult => item !== null)
        .slice(0, 8)
    : [];

  const sources = Array.isArray(raw.sources)
    ? Array.from(
        new Set(
          raw.sources
            .map((item) => cleanText(item, 32))
            .filter((item): item is string => Boolean(item)),
        ),
      ).slice(0, 8)
    : [];

  const asn = cleanText(raw.asn, 24);
  const org = cleanText(raw.org, 64);
  const countryCode = cleanCountryCode(raw.countryCode);
  const registeredCountryCode = cleanCountryCode(raw.registeredCountryCode);
  const city = cleanText(raw.city, 48);
  const scamalyticsScore =
    typeof raw.scamalyticsScore === "number" && Number.isFinite(raw.scamalyticsScore)
      ? clampScore(raw.scamalyticsScore)
      : undefined;
  const scamalyticsRisk = cleanText(raw.scamalyticsRisk, 24);
  const externalBlacklists = Array.isArray(raw.externalBlacklists)
    ? Array.from(
        new Set(
          raw.externalBlacklists
            .map((item) => cleanText(item, 24))
            .filter((item): item is string => Boolean(item)),
        ),
      ).slice(0, 6)
    : [];
  const dnsblChecked =
    typeof raw.dnsblChecked === "number" &&
    Number.isFinite(raw.dnsblChecked) &&
    raw.dnsblChecked > 0
      ? Math.min(64, Math.floor(raw.dnsblChecked))
      : undefined;
  const dnsblHits = Array.isArray(raw.dnsblHits)
    ? Array.from(
        new Set(
          raw.dnsblHits
            .map((item) => cleanText(item, 24))
            .filter((item): item is string => Boolean(item)),
        ),
      ).slice(0, 12)
    : [];
  const abuserLevel = cleanText(raw.abuserLevel, 24);
  const abuserScore =
    typeof raw.abuserScore === "number" && Number.isFinite(raw.abuserScore)
      ? Math.max(0, Math.min(1, raw.abuserScore))
      : undefined;
  const abuseIpdbScore =
    typeof raw.abuseIpdbScore === "number" && Number.isFinite(raw.abuseIpdbScore)
      ? clampScore(raw.abuseIpdbScore)
      : undefined;
  const abuseIpdbReports =
    typeof raw.abuseIpdbReports === "number" && Number.isFinite(raw.abuseIpdbReports)
      ? Math.max(0, Math.floor(raw.abuseIpdbReports))
      : undefined;
  const proxyCheckRisk =
    typeof raw.proxyCheckRisk === "number" && Number.isFinite(raw.proxyCheckRisk)
      ? clampScore(raw.proxyCheckRisk)
      : undefined;
  const hasRdns = typeof raw.hasRdns === "boolean" ? raw.hasRdns : undefined;
  const measuredAt =
    typeof raw.measuredAt === "number" && Number.isFinite(raw.measuredAt) && raw.measuredAt > 0
      ? Math.floor(raw.measuredAt)
      : 0;

  return {
    family: expectedFamily,
    score,
    level,
    usageType,
    ...(companyType ? { companyType } : {}),
    nativeType,
    ...(asn ? { asn } : {}),
    ...(org ? { org } : {}),
    ...(countryCode ? { countryCode } : {}),
    ...(registeredCountryCode ? { registeredCountryCode } : {}),
    ...(city ? { city } : {}),
    ...(scamalyticsScore !== undefined ? { scamalyticsScore } : {}),
    ...(scamalyticsRisk ? { scamalyticsRisk } : {}),
    ...(externalBlacklists.length > 0 ? { externalBlacklists } : {}),
    ...(dnsblChecked !== undefined ? { dnsblChecked } : {}),
    ...(dnsblHits.length > 0 ? { dnsblHits } : {}),
    ...(abuserScore !== undefined ? { abuserScore } : {}),
    ...(abuserLevel ? { abuserLevel } : {}),
    ...(abuseIpdbScore !== undefined ? { abuseIpdbScore } : {}),
    ...(abuseIpdbReports !== undefined ? { abuseIpdbReports } : {}),
    ...(proxyCheckRisk !== undefined ? { proxyCheckRisk } : {}),
    ...(hasRdns !== undefined ? { hasRdns } : {}),
    signals,
    deductions,
    databases,
    sources,
    measuredAt,
  };
}

export function normalizeIpPurityResults(raw: unknown): IpPurityResults {
  if (!isRecord(raw)) return {};
  const result: IpPurityResults = {};
  for (const [uuid, value] of Object.entries(raw)) {
    const key = uuid.trim();
    if (!key || !isRecord(value)) continue;
    const v4 = normalizeEntry(value.v4, 4);
    const v6 = normalizeEntry(value.v6, 6);
    if (v4 || v6) {
      result[key] = {
        ...(v4 ? { v4 } : {}),
        ...(v6 ? { v6 } : {}),
      };
    }
  }
  return result;
}

export function mergeIpPurityResults(
  base: IpPurityResults,
  updates: IpPurityResults,
): IpPurityResults {
  const next: IpPurityResults = { ...base };
  for (const [uuid, incoming] of Object.entries(updates)) {
    const existing = next[uuid];
    const merged: NodeIpPurityRecord = {
      ...(existing?.v4 ? { v4: existing.v4 } : {}),
      ...(existing?.v6 ? { v6: existing.v6 } : {}),
      ...(incoming.v4 ? { v4: incoming.v4 } : {}),
      ...(incoming.v6 ? { v6: incoming.v6 } : {}),
    };
    if (merged.v4 || merged.v6) {
      next[uuid] = merged;
    }
  }
  return next;
}
