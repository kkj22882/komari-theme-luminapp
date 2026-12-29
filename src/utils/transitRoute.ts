/**
 * 三网回程线路标签解析。
 *
 * Komari 主题 Transit 会把探测结果写进节点 tag，格式为：
 *   transit-route:ct=4809.4837,cu=10099.4837,cm=58453@1730000000
 * 其中 ct/cu/cm 对应电信/联通/移动，点号分隔的是回程途经的 ASN（不含 "AS"），
 * @ 后面是 Unix 秒级采集时间。这里只解析展示所需字段，不做线路分级。
 */

export type TransitCarrier = "CT" | "CU" | "CM";

export type TransitGrade = "精品线路" | "优质线路" | "普通线路";

export interface TransitRouteEntry {
  carrier: TransitCarrier;
  carrierLabel: string;
  /** 规范化后的 ASN，如 ["AS10099", "AS4837"]。 */
  asns: string[];
  /** 徽标里显示的短文本：单跳取线路简称（CMI/CN2…），多跳显示 10099→4837。 */
  routeText: string;
  /** tooltip 里用的带说明的 ASN 名称。 */
  asnLabels: string[];
  /** 卡片上显示的「主要线路」：分级结论里的简称（163 / CN2GIA / CMI…）；跨网骨干也算有效线路（如联通槽位走 CN2GIA）；认不出骨干时退回 ASN 链或「未识别」。 */
  mainLine: string;
  grade: TransitGrade | null;
  /** 分级结论的细分名称，如「电信CN2GIA」「联通CUG」。 */
  gradeLabel: string;
}

export type TransitFreshness = "fresh" | "delayed" | "stale" | "unknown";

export interface TransitRouteInfo {
  entries: TransitRouteEntry[];
  measuredAt: number | null;
  freshness: TransitFreshness;
}

export const TRANSIT_ROUTE_TAG_PREFIX = "transit-route:";

const CARRIER_LABELS: Record<TransitCarrier, string> = {
  CT: "电信",
  CU: "联通",
  CM: "移动",
};

const CARRIER_KEYS: Record<string, TransitCarrier> = {
  ct: "CT",
  cu: "CU",
  cm: "CM",
};

const CARRIER_ORDER: TransitCarrier[] = ["CT", "CU", "CM"];

// 常见回程骨干 ASN 的简称；未收录的 ASN 直接显示数字。
const ASN_NAMES: Record<string, string> = {
  AS4809: "CN2",
  AS4134: "163",
  AS23764: "CTGNET",
  AS9929: "9929",
  AS10099: "CUG",
  AS4837: "4837",
  AS58807: "CMIN2",
  AS58453: "CMI",
  AS9808: "CMNET",
};

const ASN_FULL_LABELS: Record<string, string> = {
  AS4809: "电信 CN2",
  AS4134: "电信 163",
  AS23764: "电信 CTGNET",
  AS9929: "联通 9929",
  AS10099: "联通 CUG",
  AS4837: "联通 4837",
  AS58807: "移动 CMIN2",
  AS58453: "移动 CMI",
  AS9808: "移动 CMNET",
};

const DELAYED_AFTER_MS = 24 * 60 * 60 * 1000;
const STALE_AFTER_MS = 7 * DELAYED_AFTER_MS;
const ASN_SEGMENT = /^\d{1,10}$/;

interface Classification {
  label: string;
  grade: TransitGrade | null;
  rank: number;
}

function hopStats(hops: string[][], asn: string): [first: number, count: number] {
  let first = -1;
  let count = 0;
  hops.forEach((hop, index) => {
    if (!hop.includes(asn)) return;
    if (first < 0) first = index;
    count += 1;
  });
  return [first, count];
}

/** 电信回程分级，规则沿用 Transit 主题。 */
function classifyTelecom(hops: string[][]): Classification {
  const [cn2, cn2Count] = hopStats(hops, "AS4809");
  const [c163, c163Count] = hopStats(hops, "AS4134");
  const [ctgnet] = hopStats(hops, "AS23764");

  if (cn2 >= 0) {
    if (cn2Count < 2) {
      return { label: "电信CN2混合", grade: "优质线路", rank: 3 };
    }
    if (c163 < 0 || (cn2 < c163 && c163Count <= 1)) {
      return { label: "电信CN2GIA", grade: "精品线路", rank: 5 };
    }
    if (cn2 < c163) {
      return { label: "电信CN2混合", grade: "优质线路", rank: 3 };
    }
    return { label: "电信CN2GT", grade: "优质线路", rank: 3 };
  }
  if (ctgnet >= 0) {
    return { label: "电信CTGNET", grade: "精品线路", rank: 4 };
  }
  if (c163 >= 0) {
    return c163Count <= 1
      ? { label: "仅见电信目的网", grade: null, rank: 0 }
      : { label: "电信163", grade: "普通线路", rank: 2 };
  }
  return { label: "未见电信骨干", grade: null, rank: 0 };
}

/** 联通回程分级，规则沿用 Transit 主题。 */
function classifyUnicom(hops: string[][]): Classification {
  const [a9929] = hopStats(hops, "AS9929");
  const [cug] = hopStats(hops, "AS10099");
  const [a4837, a4837Count] = hopStats(hops, "AS4837");

  if (a9929 >= 0) {
    return a4837 >= 0 && a4837 < a9929
      ? { label: "联通9929混合", grade: "优质线路", rank: 3 }
      : { label: "联通9929", grade: "精品线路", rank: 5 };
  }
  if (cug >= 0) {
    return { label: "联通CUG", grade: "优质线路", rank: 3 };
  }
  if (a4837 >= 0) {
    return a4837Count <= 1
      ? { label: "仅见联通目的网", grade: null, rank: 0 }
      : { label: "联通4837", grade: "普通线路", rank: 2 };
  }
  return { label: "未见联通骨干", grade: null, rank: 0 };
}

/** 移动回程分级，规则沿用 Transit 主题。 */
function classifyMobile(hops: string[][]): Classification {
  const [cmin2] = hopStats(hops, "AS58807");
  const [cmi] = hopStats(hops, "AS58453");
  const [cmnet] = hopStats(hops, "AS9808");

  if (cmin2 >= 0) {
    return cmi >= 0 && cmi < cmin2
      ? { label: "移动CMIN2混合", grade: "优质线路", rank: 3 }
      : { label: "移动CMIN2", grade: "精品线路", rank: 5 };
  }
  if (cmi >= 0) {
    return { label: "移动CMI", grade: "普通线路", rank: 2 };
  }
  if (cmnet >= 0) {
    return { label: "移动CMNET", grade: "普通线路", rank: 2 };
  }
  return { label: "未见移动骨干", grade: null, rank: 0 };
}

function classify(carrier: TransitCarrier, hops: string[][]): Classification {
  switch (carrier) {
    case "CT":
      return classifyTelecom(hops);
    case "CU":
      return classifyUnicom(hops);
    case "CM":
      return classifyMobile(hops);
  }
}

export function isTransitRouteTag(label: string): boolean {
  return label.trim().toLowerCase().startsWith(TRANSIT_ROUTE_TAG_PREFIX);
}

function parseAsns(value: string): string[] {
  return value
    .split(".")
    .map((part) => part.trim())
    .filter((part) => ASN_SEGMENT.test(part))
    .map((part) => `AS${Number(part)}`);
}

function routeText(asns: string[]): string {
  if (asns.length === 0) return "未识别";
  if (asns.length === 1) return ASN_NAMES[asns[0]] ?? asns[0];
  return asns.map((asn) => asn.slice(2)).join("→");
}

/**
 * 回程线路按「路径里实际出现的骨干」判定，而不是按探测目标的运营商判定。
 *
 * 联通目标也可能整条回程都走电信 CN2GIA（也就是常说的「三网 CN2GIA」），
 * 9929 / 4837 / CMIN2 同理，都是有效线路，不能因为跨网就判成「未见联通骨干」。
 * 所以：先用本网判据；判不出分级时，再借用另外两家的规则，取等级最高的结论。
 */
function classifyForSlot(carrier: TransitCarrier, hops: string[][]): Classification {
  const own = classify(carrier, hops);
  if (own.grade !== null) return own;

  let best: Classification | null = null;
  for (const other of CARRIER_ORDER) {
    if (other === carrier) continue;
    const candidate = classify(other, hops);
    if (candidate.grade === null) continue;
    if (best === null || candidate.rank > best.rank) best = candidate;
  }
  return best ?? own;
}

/** 供去程等自定义源复用：按指定运营商或全网自动识别骨干网线路名称与等级。 */
export function classifyBackboneAsns(
  asns: readonly string[],
  preferredCarrier?: TransitCarrier | null,
): {
  mainLine: string;
  grade: TransitGrade | null;
  gradeLabel: string;
  routeText: string;
  asnLabels: string[];
} {
  const normalized = asns
    .map((item) => item.trim().toUpperCase())
    .map((item) => (item.startsWith("AS") ? item : /^\d+$/.test(item) ? `AS${item}` : ""))
    .filter(Boolean);
  const hops = normalized.map((asn) => [asn]);
  const text = routeText(normalized);
  const asnLabels = normalized.map((asn) => ASN_FULL_LABELS[asn] ?? asn);

  if (preferredCarrier) {
    const result = classifyForSlot(preferredCarrier, hops);
    return {
      mainLine: mainLineLabel(result.label, text),
      grade: result.grade,
      gradeLabel: result.label,
      routeText: text,
      asnLabels,
    };
  }

  let best: Classification | null = null;
  for (const carrier of CARRIER_ORDER) {
    const candidate = classify(carrier, hops);
    if (candidate.grade === null) continue;
    if (best === null || candidate.rank > best.rank) best = candidate;
  }

  if (best) {
    return {
      mainLine: mainLineLabel(best.label, text),
      grade: best.grade,
      gradeLabel: best.label,
      routeText: text,
      asnLabels,
    };
  }

  return {
    mainLine: text,
    grade: null,
    gradeLabel: normalized.length > 0 ? text : "直连 / 未识别",
    routeText: text,
    asnLabels,
  };
}

const CARRIER_PREFIX = /^(?:电信|联通|移动)/;

/** 分级结论 → 卡片上的主要线路简称（CN2GIA / 9929 / 4837 / CMIN2…）。 */
function mainLineLabel(label: string, fallback: string): string {
  const trimmed = label.trim();
  if (!trimmed || trimmed.startsWith("未见") || trimmed.startsWith("仅见")) {
    return fallback;
  }
  const stripped = trimmed.replace(CARRIER_PREFIX, "").trim();
  return stripped || fallback;
}

/**
 * 连续重复的 ASN 只保留一次：分级仍按原始跳数计算，但展示没必要把同一跳的
 * 「23764 → 23764 → 4134」原样铺在徽标里。
 */
function displayAsns(asns: string[]): string[] {
  const unique: string[] = [];
  for (const asn of asns) {
    if (unique[unique.length - 1] !== asn) unique.push(asn);
  }
  return unique;
}

function resolveFreshness(measuredAt: number | null, now: number): TransitFreshness {
  if (measuredAt === null) return "unknown";
  const age = Math.max(0, now - measuredAt);
  if (age >= STALE_AFTER_MS) return "stale";
  if (age >= DELAYED_AFTER_MS) return "delayed";
  return "fresh";
}

export function parseTransitRoute(
  tags: string | null | undefined,
  now: number = Date.now(),
): TransitRouteInfo | null {  if (!tags) return null;

  const rawTag = tags
    .split(";")
    .map((tag) => tag.trim())
    .find(isTransitRouteTag);
  if (!rawTag) return null;

  let body = rawTag.slice(TRANSIT_ROUTE_TAG_PREFIX.length).trim();
  let measuredAt: number | null = null;

  const atIndex = body.lastIndexOf("@");
  if (atIndex >= 0) {
    const seconds = Number(body.slice(atIndex + 1).trim());
    body = body.slice(0, atIndex);
    if (Number.isInteger(seconds) && seconds > 0) measuredAt = seconds * 1000;
  }

  const entries: TransitRouteEntry[] = [];
  for (const part of body.split(",")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;

    const carrier = CARRIER_KEYS[part.slice(0, separator).trim().toLowerCase()];
    if (!carrier || entries.some((entry) => entry.carrier === carrier)) continue;

    const asns = parseAsns(part.slice(separator + 1));
    // `cu=` 空值是「探过但没认出骨干」，和完全没写 cu 不同：保留占位，避免三网缺一行。
    const classification = classifyForSlot(carrier, asns.map((asn) => [asn]));
    const chain = displayAsns(asns);
    const chainText = routeText(chain);
    // 有分级 → 用线路简称（跨网也会得到 CN2GIA / 9929 / 4837 / CMIN2 这类名字）；
    // 只有「仅见目的网」或完全没认出骨干时，才退回 ASN 链/未识别。
    const mainLine =
      classification.grade !== null
        ? mainLineLabel(classification.label, chainText)
        : chainText;
    entries.push({
      carrier,
      carrierLabel: CARRIER_LABELS[carrier],
      asns,
      routeText: chainText,
      asnLabels: chain.map((asn) => ASN_FULL_LABELS[asn] ?? asn),
      mainLine,
      grade: classification.grade,
      gradeLabel: classification.label,
    });
  }

  if (entries.length === 0) return null;

  entries.sort(
    (left, right) => CARRIER_ORDER.indexOf(left.carrier) - CARRIER_ORDER.indexOf(right.carrier),
  );

  return { entries, measuredAt, freshness: resolveFreshness(measuredAt, now) };
}

/** 组装徽标 title：回程 ASN 链路 + 采集时间/过期提示。 */
export function formatTransitRouteTitle(
  entry: TransitRouteEntry,
  route: Pick<TransitRouteInfo, "measuredAt" | "freshness">,
  formatTime: (timeMs: number) => string,
): string {
  const chain = entry.asnLabels.length
    ? entry.asnLabels.join(" → ")
    : "未识别到骨干网跳点";
  const lines = [`${entry.carrierLabel}回程：${chain}`];
  lines.push(
    entry.grade
      ? `线路分级：${entry.grade}（${entry.gradeLabel}）`
      : `线路分级：未判定（${entry.gradeLabel}）`,
  );
  if (route.measuredAt !== null) {
    lines.push(`采集于 ${formatTime(route.measuredAt)}`);
  } else {
    lines.push("采集时间未知");
  }
  if (route.freshness === "stale") lines.push("数据已超过 7 天未更新");
  else if (route.freshness === "delayed") lines.push("数据已超过 1 天未更新");
  return lines.join("\n");
}

/**
 * 节点自带标签和主题里保存的探测结果同时存在时，取采集时间更新的那份；
 * 都没有时间戳时优先主题结果（探测写回比手写标签更可靠）。
 */
export function pickTransitRoute(
  nodeTags: string | null | undefined,
  storedTag: string | null | undefined,
  now: number = Date.now(),
): TransitRouteInfo | null {
  const nodeRoute = parseTransitRoute(nodeTags, now);
  const storedRoute = parseTransitRoute(storedTag, now);
  if (!nodeRoute) return storedRoute;
  if (!storedRoute) return nodeRoute;
  return (storedRoute.measuredAt ?? Number.POSITIVE_INFINITY) >=
    (nodeRoute.measuredAt ?? 0)
    ? storedRoute
    : nodeRoute;
}
