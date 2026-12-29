import type { ResolvedThemeSettings } from "@/utils/themeSettings";
import { parseTransitRoute } from "@/utils/transitRoute";
import {
  parseUnlockTag,
  type UnlockStatus,
} from "@/utils/unlockBadges";
import {
  ipPurityUsageShortLabel,
  type IpPurityEntry,
  type NodeIpPurityRecord,
} from "@/utils/ipPurity";
import {
  parseOutboundRouteTag,
  type OutboundRouteSource,
} from "@/utils/outboundRoute";

/**
 * 探测事实快照（本地浏览器）：
 * - 每条快照只存“可比较的事实”（解析后的线路 / 解锁状态 / 纯净度评分等），不存时间戳；
 * - 相同结果 24 小时内不重复写入；结果有变化立即追加；每天最多补一条“未变化”的时间点；
 * - 每类保留最近 40 条且淘汰 45 天前的旧快照，避免撑爆 localStorage。
 *
 * 注意：这里只剥离会随时间变化的 @timestamp，因此同一次重复探测不会产生“变化”。
 */
export type ProbeHistoryKind = "route" | "outbound" | "unlock" | "ipPurity";

export const PROBE_HISTORY_KINDS: readonly ProbeHistoryKind[] = [
  "route",
  "outbound",
  "unlock",
  "ipPurity",
];

export const PROBE_HISTORY_KEY = "luminapp:probe-history:v1";
export const PROBE_HISTORY_MAX_SNAPSHOTS = 40;
const DAILY_CHECKPOINT_MS = 24 * 60 * 60 * 1000;
const MAX_SNAPSHOT_AGE_MS = 45 * 24 * 60 * 60 * 1000;

export interface ProbeFactItem {
  label: string;
  facts: Record<string, string>;
}

export interface ProbeHistorySnapshot {
  at: number;
  items: Record<string, ProbeFactItem>;
}

type ProbeHistoryStore = Record<ProbeHistoryKind, ProbeHistorySnapshot[]>;

export interface ProbeFactChange {
  field: string;
  from: string;
  to: string;
}

export interface ProbeHistoryChange {
  kind: ProbeHistoryKind;
  key: string;
  label: string;
  /** 用于告警跳转的节点（去程变化取目标节点）。 */
  nodeUuid: string;
  status: "changed" | "added" | "removed";
  changes: ProbeFactChange[];
}

const CITY_LABELS: Record<string, string> = {
  beijing: "北京",
  shanghai: "上海",
  guangzhou: "广东",
};

const UNLOCK_STATUS_LABELS: Record<UnlockStatus, string> = {
  unlocked: "已解锁",
  originals: "仅原声",
  blocked: "不可用",
  unknown: "未知",
};

const listeners = new Set<() => void>();
let store: ProbeHistoryStore | null = null;
let version = 0;

function emptyStore(): ProbeHistoryStore {
  return { route: [], outbound: [], unlock: [], ipPurity: [] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function sanitizeItem(value: unknown): ProbeFactItem | null {
  if (!isRecord(value)) return null;
  if (typeof value.label !== "string" || !isRecord(value.facts)) return null;
  const facts: Record<string, string> = {};
  for (const [field, fact] of Object.entries(value.facts)) {
    if (typeof fact === "string") facts[field] = fact;
  }
  return { label: value.label, facts };
}

function sanitizeSnapshot(value: unknown): ProbeHistorySnapshot | null {
  if (!isRecord(value)) return null;
  if (typeof value.at !== "number" || !Number.isFinite(value.at) || value.at <= 0) return null;
  if (!isRecord(value.items)) return null;
  const items: Record<string, ProbeFactItem> = {};
  for (const [key, item] of Object.entries(value.items)) {
    const sanitized = sanitizeItem(item);
    if (sanitized) items[key] = sanitized;
  }
  return { at: value.at, items };
}

function readStore(): ProbeHistoryStore {
  if (store) return store;
  store = emptyStore();
  if (typeof window === "undefined") return store;
  try {
    const raw = window.localStorage.getItem(PROBE_HISTORY_KEY);
    if (!raw) return store;
    const parsed = JSON.parse(raw) as unknown;
    if (!isRecord(parsed)) return store;
    for (const kind of PROBE_HISTORY_KINDS) {
      const list = parsed[kind];
      if (!Array.isArray(list)) continue;
      store[kind] = list
        .map(sanitizeSnapshot)
        .filter((snapshot): snapshot is ProbeHistorySnapshot => snapshot !== null)
        .sort((left, right) => left.at - right.at)
        .slice(-PROBE_HISTORY_MAX_SNAPSHOTS);
    }
  } catch {
    store = emptyStore();
  }
  return store;
}

function persistStore() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PROBE_HISTORY_KEY, JSON.stringify(store));
  } catch {
    // 配额不足时只保留本次会话的内存历史。
  }
}

function emit() {
  version += 1;
  for (const listener of listeners) listener();
}

export function subscribeProbeHistory(listener: () => void): () => void {
  readStore();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getProbeHistoryVersion(): number {
  readStore();
  return version;
}

export function getProbeHistory(kind: ProbeHistoryKind): ProbeHistorySnapshot[] {
  return readStore()[kind];
}

function stripTimestamp(raw: string): string {
  return raw.replace(/@\d{9,13}\s*$/, "");
}

export function buildProbeFactItems(
  kind: ProbeHistoryKind,
  settings: Pick<
    ResolvedThemeSettings,
    | "routeProbeResults"
    | "unlockResults"
    | "ipPurityResults"
    | "outboundRouteResults"
    | "outboundRouteSources"
  >,
  names?: Readonly<Record<string, string>>,
): Record<string, ProbeFactItem> {
  const nameOf = (uuid: string) => names?.[uuid]?.trim() || uuid;
  const items: Record<string, ProbeFactItem> = {};

  if (kind === "route") {
    for (const [uuid, byCity] of Object.entries(settings.routeProbeResults)) {
      const facts: Record<string, string> = {};
      for (const [city, raw] of Object.entries(byCity ?? {})) {
        if (typeof raw !== "string" || !raw.trim()) continue;
        const cityLabel = CITY_LABELS[city] ?? city;
        const parsed = parseTransitRoute(raw);
        if (!parsed || parsed.entries.length === 0) {
          facts[cityLabel] = stripTimestamp(raw);
          continue;
        }
        for (const entry of parsed.entries) {
          const asnText = entry.asns.length > 0 ? `（${entry.asns.join("→")}）` : "";
          facts[`${cityLabel}·${entry.carrierLabel}`] =
            `${entry.mainLine}${asnText}${entry.gradeLabel ? ` ${entry.gradeLabel}` : ""}`.trim();
        }
      }
      if (Object.keys(facts).length > 0) {
        items[uuid] = { label: nameOf(uuid), facts };
      }
    }
    return items;
  }

  if (kind === "unlock") {
    for (const [uuid, raw] of Object.entries(settings.unlockResults)) {
      if (typeof raw !== "string" || !raw.trim()) continue;
      const facts: Record<string, string> = {};
      const parsed = parseUnlockTag(raw);
      if (!parsed) {
        facts["记录"] = stripTimestamp(raw);
      } else {
        const families: Array<["IPv4" | "IPv6", typeof parsed.entries] | ["", typeof parsed.entries]> =
          parsed.v4?.length || parsed.v6?.length
            ? [
                ["IPv4", parsed.v4 ?? []],
                ["IPv6", parsed.v6 ?? []],
              ]
            : [["", parsed.entries]];
        for (const [family, entries] of families) {
          for (const entry of entries) {
            const prefix = family ? `${family} ` : "";
            const status = UNLOCK_STATUS_LABELS[entry.status] ?? entry.status;
            facts[`${prefix}${entry.label}`] =
              `${status}${entry.region ? ` · ${entry.region}` : ""}`;
          }
        }
        if (Object.keys(facts).length === 0) facts["记录"] = stripTimestamp(raw);
      }
      items[uuid] = { label: nameOf(uuid), facts };
    }
    return items;
  }

  if (kind === "ipPurity") {
    for (const [uuid, record] of Object.entries(settings.ipPurityResults)) {
      const normalized = record as NodeIpPurityRecord | undefined;
      if (!normalized) continue;
      const facts: Record<string, string> = {};
      for (const family of ["v4", "v6"] as const) {
        const entry: IpPurityEntry | undefined = normalized[family];
        if (!entry) continue;
        const prefix = family === "v4" ? "IPv4" : "IPv6";
        facts[`${prefix} 纯净度`] = `${Math.round(entry.score)}`;
        facts[`${prefix} 使用类型`] =
          ipPurityUsageShortLabel(entry.usageType) ?? entry.usageType ?? "未知";
        facts[`${prefix} ASN`] = entry.asn?.trim() || "—";
      }
      if (Object.keys(facts).length > 0) {
        items[uuid] = { label: nameOf(uuid), facts };
      }
    }
    return items;
  }

  // outbound：按“源 → 目标”拆分，便于判断哪一段线路变了。
  const sourceByUuid = new Map<string, OutboundRouteSource>(
    settings.outboundRouteSources.map((source) => [source.uuid, source]),
  );
  for (const [sourceUuid, byTarget] of Object.entries(settings.outboundRouteResults)) {
    const source: OutboundRouteSource =
      sourceByUuid.get(sourceUuid) ??
      ({ uuid: sourceUuid, label: sourceUuid || "未知源", carrier: "CUSTOM" } as OutboundRouteSource);
    for (const [targetUuid, raw] of Object.entries(byTarget ?? {})) {
      if (typeof raw !== "string" || !raw.trim()) continue;
      const facts: Record<string, string> = {};
      const entry = parseOutboundRouteTag(raw, source);
      if (!entry) {
        facts["记录"] = stripTimestamp(raw);
      } else {
        const line = [entry.mainLine, entry.gradeLabel].filter(Boolean).join(" · ") || "未识别";
        facts["去程线路"] = line;
        facts["ASN 链"] = entry.asns.length > 0 ? entry.asns.join("→") : "—";
        facts["RTT"] = entry.rttMs != null ? `${entry.rttMs.toFixed(1)} ms` : "—";
      }
      items[`${sourceUuid}>${targetUuid}`] = {
        label: `${source.label || sourceUuid} → ${nameOf(targetUuid)}`,
        facts,
      };
    }
  }
  return items;
}

function equalFactItems(
  left: Record<string, ProbeFactItem>,
  right: Record<string, ProbeFactItem>,
): boolean {
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  if (leftKeys.length !== rightKeys.length) return false;
  for (const key of leftKeys) {
    const a = left[key]!;
    const b = right[key];
    if (!b || a.label !== b.label) return false;
    const aFields = Object.keys(a.facts);
    if (aFields.length !== Object.keys(b.facts).length) return false;
    for (const field of aFields) {
      if (a.facts[field] !== b.facts[field]) return false;
    }
  }
  return true;
}

function nodeUuidFromKey(kind: ProbeHistoryKind, key: string): string {
  if (kind === "outbound") {
    const separator = key.indexOf(">");
    return separator >= 0 ? key.slice(separator + 1) : key;
  }
  return key;
}

export function diffProbeItems(
  kind: ProbeHistoryKind,
  previous: Record<string, ProbeFactItem>,
  next: Record<string, ProbeFactItem>,
): ProbeHistoryChange[] {
  const result: ProbeHistoryChange[] = [];
  const keys = new Set([...Object.keys(previous), ...Object.keys(next)]);
  for (const key of keys) {
    const before = previous[key];
    const after = next[key];
    const nodeUuid = nodeUuidFromKey(kind, key);
    if (!before && after) {
      result.push({
        kind,
        key,
        label: after.label,
        nodeUuid,
        status: "added",
        changes: Object.entries(after.facts).map(([field, to]) => ({ field, from: "—", to })),
      });
      continue;
    }
    if (before && !after) {
      result.push({
        kind,
        key,
        label: before.label,
        nodeUuid,
        status: "removed",
        changes: Object.entries(before.facts).map(([field, from]) => ({ field, from, to: "—" })),
      });
      continue;
    }
    if (!before || !after) continue;
    const changes: ProbeFactChange[] = [];
    const fields = new Set([...Object.keys(before.facts), ...Object.keys(after.facts)]);
    for (const field of fields) {
      const from = before.facts[field] ?? "—";
      const to = after.facts[field] ?? "—";
      if (from !== to) changes.push({ field, from, to });
    }
    if (changes.length > 0) {
      result.push({
        kind,
        key,
        label: after.label || before.label,
        nodeUuid,
        status: "changed",
        changes,
      });
    }
  }
  return result;
}

function pruneHistory(list: ProbeHistorySnapshot[], now: number): ProbeHistorySnapshot[] {
  const kept = list.filter((snapshot, index) => {
    if (index === list.length - 1) return true;
    return now - snapshot.at <= MAX_SNAPSHOT_AGE_MS;
  });
  return kept.slice(-PROBE_HISTORY_MAX_SNAPSHOTS);
}

/**
 * 观察一类探测结果：写入必要的新快照并返回与上一条快照相比的变化。
 * 首次观察（该类别还没有任何历史）只建立基线，不产生变化事件，避免升级后一次刷屏。
 */
export function observeProbeResults(
  kind: ProbeHistoryKind,
  items: Record<string, ProbeFactItem>,
  now = Date.now(),
): ProbeHistoryChange[] {
  const history = readStore()[kind];
  const last = history[history.length - 1];
  if (!last) {
    history.push({ at: now, items });
    store![kind] = pruneHistory(history, now);
    persistStore();
    emit();
    return [];
  }
  const unchanged = equalFactItems(last.items, items);
  const changes = unchanged ? [] : diffProbeItems(kind, last.items, items);
  if (unchanged && now - last.at < DAILY_CHECKPOINT_MS) {
    return [];
  }
  history.push({ at: now, items });
  store![kind] = pruneHistory(history, now);
  persistStore();
  emit();
  return changes;
}

export function formatProbeChangeMessage(change: ProbeHistoryChange): string {
  const shown = change.changes.slice(0, 3).map((item) => {
    const from = item.from.length > 36 ? `${item.from.slice(0, 36)}…` : item.from;
    const to = item.to.length > 36 ? `${item.to.slice(0, 36)}…` : item.to;
    return `${item.field} ${from} → ${to}`;
  });
  if (change.changes.length > 3) shown.push(`等共 ${change.changes.length} 项变更`);
  return `${change.label}：${shown.join("；")}`;
}

/** 测试辅助：清空模块状态（下次读取会重新从 localStorage 加载）。 */
export function __resetProbeHistoryForTests() {
  store = null;
  version = 0;
  listeners.clear();
}
