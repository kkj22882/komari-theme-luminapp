/**
 * 去程路由（指定大陆 VPS → 目标 VPS）数据结构、规范化与编解码。
 *
 * 存储结构（写入 theme_settings，脱敏不保存真实 IP）：
 * - `outboundRouteSources`: 管理员配置的去程探测源列表（1 台或多台大陆 VPS，可指定电信/联通/移动/自定义角色）
 * - `outboundRouteResults`: `{ [targetUuid]: { [sourceUuid]: "outbound-route:asns=4809.4809;rtt=38.4;tool=traceroute@1764050000" } }`
 */
import {
  classifyBackboneAsns,
  type TransitCarrier,
  type TransitFreshness,
  type TransitGrade,
} from "@/utils/transitRoute";

export type OutboundCarrierRole = TransitCarrier | "CUSTOM";

export interface OutboundRouteSource {
  uuid: string;
  /** 卡片与表格展示的短名（如 "沪BGP" / "广移" / "京电"） */
  label: string;
  carrier: OutboundCarrierRole;
}

/** `targetUuid -> sourceUuid -> outbound-route:...` */
export type OutboundRouteResults = Record<string, Record<string, string>>;

export interface OutboundRouteEntry {
  sourceUuid: string;
  sourceLabel: string;
  carrier: OutboundCarrierRole;
  asns: string[];
  routeText: string;
  asnLabels: string[];
  mainLine: string;
  grade: TransitGrade | null;
  gradeLabel: string;
  rttMs: number | null;
  tool: string | null;
  measuredAt: number | null;
  freshness: TransitFreshness;
}

export const OUTBOUND_ROUTE_TAG_PREFIX = "outbound-route:";

export const OUTBOUND_CARRIER_ROLE_LABELS: Record<OutboundCarrierRole, string> = {
  CUSTOM: "自定义源",
  CT: "电信",
  CU: "联通",
  CM: "移动",
};

export const OUTBOUND_CARRIER_SHORT: Record<OutboundCarrierRole, string> = {
  CT: "电",
  CU: "联",
  CM: "移",
  CUSTOM: "去",
};

const VALID_ROLES = new Set<OutboundCarrierRole>(["CT", "CU", "CM", "CUSTOM"]);
const DELAYED_AFTER_MS = 24 * 60 * 60 * 1000;
const STALE_AFTER_MS = 7 * DELAYED_AFTER_MS;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function resolveFreshness(measuredAt: number | null, now = Date.now()): TransitFreshness {
  if (measuredAt === null) return "unknown";
  const age = now - measuredAt;
  if (age < 0 || age <= DELAYED_AFTER_MS) return "fresh";
  if (age <= STALE_AFTER_MS) return "delayed";
  return "stale";
}

export function suggestOutboundSourceLabel(name: string, maxLen = 6): string {
  const cleaned = name.trim();
  if (!cleaned) return "大陆源";
  return cleaned.length > maxLen ? cleaned.slice(0, maxLen) : cleaned;
}

export function normalizeOutboundRouteSources(raw: unknown): OutboundRouteSource[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const normalized: OutboundRouteSource[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const uuid = typeof item.uuid === "string" ? item.uuid.trim() : "";
    if (!uuid || seen.has(uuid)) continue;
    const rawCarrier =
      typeof item.carrier === "string" ? item.carrier.trim().toUpperCase() : "CUSTOM";
    const carrier: OutboundCarrierRole = VALID_ROLES.has(rawCarrier as OutboundCarrierRole)
      ? (rawCarrier as OutboundCarrierRole)
      : "CUSTOM";
    const label =
      typeof item.label === "string" ? item.label.trim().slice(0, 16) : "";
    seen.add(uuid);
    normalized.push({ uuid, label, carrier });
  }
  return normalized.slice(0, 12);
}

export function normalizeOutboundRouteResults(raw: unknown): OutboundRouteResults {
  if (!isRecord(raw)) return {};
  const result: OutboundRouteResults = {};
  for (const [targetUuid, perSource] of Object.entries(raw)) {
    const tId = targetUuid.trim();
    if (!tId || !isRecord(perSource)) continue;
    const cleanedSources: Record<string, string> = {};
    for (const [sourceUuid, tag] of Object.entries(perSource)) {
      const sId = sourceUuid.trim();
      if (!sId || typeof tag !== "string") continue;
      const trimmed = tag.trim();
      if (!trimmed.toLowerCase().startsWith(OUTBOUND_ROUTE_TAG_PREFIX) || trimmed.length > 512) {
        continue;
      }
      cleanedSources[sId] = trimmed;
    }
    if (Object.keys(cleanedSources).length > 0) {
      result[tId] = cleanedSources;
    }
  }
  return result;
}

export function mergeOutboundRouteResults(
  current: OutboundRouteResults,
  sourceUuid: string,
  updatesByTargetUuid: Record<string, string>,
): OutboundRouteResults {
  const sId = sourceUuid.trim();
  if (!sId) return current;
  const next: OutboundRouteResults = { ...current };
  for (const [targetUuid, tag] of Object.entries(updatesByTargetUuid)) {
    const tId = targetUuid.trim();
    if (!tId || !tag) continue;
    next[tId] = {
      ...(next[tId] ?? {}),
      [sId]: tag,
    };
  }
  return next;
}

export function serializeOutboundRouteTag({
  asns,
  rttMs,
  tool,
  measuredAt = Date.now(),
}: {
  asns: readonly string[];
  rttMs?: number | null;
  tool?: string | null;
  measuredAt?: number;
}): string {
  const cleanAsns = asns
    .map((item) => item.trim().replace(/^AS/i, ""))
    .filter((item) => /^\d{1,10}$/.test(item));
  const parts: string[] = [`asns=${cleanAsns.join(".")}`];
  if (typeof rttMs === "number" && Number.isFinite(rttMs) && rttMs >= 0) {
    parts.push(`rtt=${rttMs.toFixed(1)}`);
  }
  const cleanTool = (tool ?? "").trim().replace(/[^a-z0-9_-]/gi, "").slice(0, 16);
  if (cleanTool) {
    parts.push(`tool=${cleanTool}`);
  }
  const unixSec = Math.floor(measuredAt / 1000);
  const tsPart = Number.isFinite(unixSec) && unixSec > 0 ? `@${unixSec}` : "";
  return `${OUTBOUND_ROUTE_TAG_PREFIX}${parts.join(";")}${tsPart}`;
}

export function parseOutboundRouteTag(
  raw: string,
  source: Pick<OutboundRouteSource, "uuid" | "label" | "carrier">,
  now = Date.now(),
): OutboundRouteEntry | null {
  const trimmed = raw.trim();
  if (!trimmed.toLowerCase().startsWith(OUTBOUND_ROUTE_TAG_PREFIX)) return null;
  let body = trimmed.slice(OUTBOUND_ROUTE_TAG_PREFIX.length);
  let measuredAt: number | null = null;
  const atIdx = body.lastIndexOf("@");
  if (atIdx >= 0) {
    const tsRaw = body.slice(atIdx + 1).trim();
    if (/^\d{9,13}$/.test(tsRaw)) {
      const ts = Number(tsRaw);
      measuredAt = tsRaw.length <= 10 ? ts * 1000 : ts;
      body = body.slice(0, atIdx);
    }
  }

  let rawAsns = "";
  let rttMs: number | null = null;
  let tool: string | null = null;

  for (const segment of body.split(";")) {
    const eqIdx = segment.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = segment.slice(0, eqIdx).trim().toLowerCase();
    const value = segment.slice(eqIdx + 1).trim();
    if (key === "asns") {
      rawAsns = value;
    } else if (key === "rtt") {
      const parsed = Number(value);
      if (Number.isFinite(parsed) && parsed >= 0) rttMs = parsed;
    } else if (key === "tool") {
      tool = value || null;
    }
  }

  const asns = rawAsns
    .split(".")
    .map((part) => part.trim().replace(/^AS/i, ""))
    .filter((part) => /^\d{1,10}$/.test(part))
    .map((part) => `AS${Number(part)}`);

  if (asns.length === 0 && rttMs === null) return null;

  const preferredCarrier = source.carrier === "CUSTOM" ? null : source.carrier;
  const classified = classifyBackboneAsns(asns, preferredCarrier);
  const mainLine =
    classified.mainLine !== "未识别"
      ? classified.mainLine
      : rttMs != null
        ? `${Math.round(rttMs)}ms`
        : "直连";

  return {
    sourceUuid: source.uuid,
    sourceLabel: source.label || "大陆源",
    carrier: source.carrier,
    asns,
    routeText: classified.routeText,
    asnLabels: classified.asnLabels,
    mainLine,
    grade: classified.grade,
    gradeLabel: classified.gradeLabel,
    rttMs,
    tool,
    measuredAt,
    freshness: resolveFreshness(measuredAt, now),
  };
}

export function resolveNodeOutboundRoutes(
  targetUuid: string,
  sources: readonly OutboundRouteSource[],
  results: OutboundRouteResults,
  sourceNameByUuid?: ReadonlyMap<string, string>,
  now = Date.now(),
): OutboundRouteEntry[] {
  const perSource = results[targetUuid];
  if (!perSource) return [];

  const entries: OutboundRouteEntry[] = [];
  const seen = new Set<string>();

  // 优先按管理员配置的源顺序展示
  for (const source of sources) {
    const raw = perSource[source.uuid];
    if (!raw) continue;
    const fallbackName = sourceNameByUuid?.get(source.uuid) ?? source.uuid;
    const resolvedLabel = source.label || suggestOutboundSourceLabel(fallbackName);
    const parsed = parseOutboundRouteTag(raw, { ...source, label: resolvedLabel }, now);
    if (parsed) {
      seen.add(source.uuid);
      entries.push(parsed);
    }
  }

  // 兼容源已从配置移除但历史结果仍在的情况
  for (const [sourceUuid, raw] of Object.entries(perSource)) {
    if (seen.has(sourceUuid)) continue;
    const fallbackName = sourceNameByUuid?.get(sourceUuid) ?? sourceUuid;
    const parsed = parseOutboundRouteTag(
      raw,
      {
        uuid: sourceUuid,
        label: suggestOutboundSourceLabel(fallbackName),
        carrier: "CUSTOM",
      },
      now,
    );
    if (parsed) entries.push(parsed);
  }

  return entries;
}

export function formatOutboundRouteTitle(
  entry: OutboundRouteEntry,
  formatTime?: (timeMs: number) => string,
): string {
  const rolePrefix =
    entry.carrier === "CUSTOM"
      ? entry.sourceLabel
      : `${entry.sourceLabel}（${OUTBOUND_CARRIER_ROLE_LABELS[entry.carrier]}）`;
  const lines = [
    `去程 · ${rolePrefix} → 本节点`,
    `线路：${entry.gradeLabel}${entry.grade ? `（${entry.grade}）` : ""}`,
  ];
  if (entry.rttMs != null) {
    lines.push(`延迟：${entry.rttMs.toFixed(1)} ms`);
  }
  if (entry.asnLabels.length > 0) {
    lines.push(`骨干 ASN：${entry.asnLabels.join(" → ")}`);
  }
  if (entry.measuredAt != null && formatTime) {
    lines.push(`检测于 ${formatTime(entry.measuredAt)}`);
  }
  if (entry.freshness === "stale") lines.push("数据已超过 7 天未更新");
  else if (entry.freshness === "delayed") lines.push("数据已超过 1 天未更新");
  return lines.join("\n");
}
