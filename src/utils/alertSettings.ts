import type { NodeInfo } from "@/types/komari";
import { collectMatchingNodeUuids } from "@/utils/nodeIdentity";
import type { AttentionThresholds } from "@/utils/nodeAttention";

/**
 * 告警阈值与自动探测调度的可持久化配置。
 *
 * 全局阈值 + 覆盖表：覆盖键为节点 UUID 或 `group:<分组名>`，节点级覆盖优先于分组级。
 * 覆盖里的缺省字段继续继承上一层，避免“改一个值就把其它规则恢复到默认”。
 */
export interface AlertThresholdConfig {
  cpuPct: number;
  memoryPct: number;
  diskPct: number;
  trafficRemainPct: number;
  expireDays: number;
  hysteresisPct: number;
  staleMinutes: number;
}

export type AlertThresholdOverride = Partial<AlertThresholdConfig>;
export type AlertThresholdOverrides = Record<string, AlertThresholdOverride>;

export const DEFAULT_ALERT_THRESHOLD_CONFIG: AlertThresholdConfig = {
  cpuPct: 90,
  memoryPct: 90,
  diskPct: 90,
  trafficRemainPct: 10,
  expireDays: 7,
  hysteresisPct: 3,
  staleMinutes: 3,
};

export const DEFAULT_ALERT_THRESHOLD_OVERRIDES: AlertThresholdOverrides = {};

export type ProbeAutoKind = "route" | "outbound" | "unlock" | "ipPurity";
export type ProbeAutoToggles = Record<Exclude<ProbeAutoKind, "route">, boolean>;
export type ProbeAutoIntervals = Record<ProbeAutoKind, number>;
export type ProbeAutoMissingOnly = Record<ProbeAutoKind, boolean>;

export const PROBE_AUTO_KINDS: readonly ProbeAutoKind[] = [
  "route",
  "outbound",
  "unlock",
  "ipPurity",
];

export const DEFAULT_PROBE_AUTO_ENABLED: ProbeAutoToggles = {
  outbound: false,
  unlock: false,
  ipPurity: false,
};

export const DEFAULT_PROBE_AUTO_INTERVAL_HOURS: ProbeAutoIntervals = {
  route: 24,
  outbound: 24,
  unlock: 24,
  ipPurity: 24,
};

export const DEFAULT_PROBE_AUTO_MISSING_ONLY: ProbeAutoMissingOnly = {
  route: false,
  outbound: false,
  unlock: false,
  ipPurity: false,
};

export const DEFAULT_PROBE_AUTO_COOLDOWN_MINUTES = 30;

function clampNumber(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
  integer = true,
): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    const clamped = Math.min(max, Math.max(min, value));
    return integer ? Math.round(clamped) : clamped;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      const clamped = Math.min(max, Math.max(min, parsed));
      return integer ? Math.round(clamped) : clamped;
    }
  }
  return fallback;
}

const ALERT_THRESHOLD_BOUNDS: Record<
  keyof AlertThresholdConfig,
  { min: number; max: number; fallback: number }
> = {
  cpuPct: { min: 1, max: 100, fallback: DEFAULT_ALERT_THRESHOLD_CONFIG.cpuPct },
  memoryPct: { min: 1, max: 100, fallback: DEFAULT_ALERT_THRESHOLD_CONFIG.memoryPct },
  diskPct: { min: 1, max: 100, fallback: DEFAULT_ALERT_THRESHOLD_CONFIG.diskPct },
  trafficRemainPct: {
    min: 0,
    max: 99,
    fallback: DEFAULT_ALERT_THRESHOLD_CONFIG.trafficRemainPct,
  },
  expireDays: { min: 0, max: 365, fallback: DEFAULT_ALERT_THRESHOLD_CONFIG.expireDays },
  hysteresisPct: { min: 0, max: 50, fallback: DEFAULT_ALERT_THRESHOLD_CONFIG.hysteresisPct },
  staleMinutes: { min: 1, max: 1440, fallback: DEFAULT_ALERT_THRESHOLD_CONFIG.staleMinutes },
};

const ALERT_THRESHOLD_KEYS = Object.keys(ALERT_THRESHOLD_BOUNDS) as Array<
  keyof AlertThresholdConfig
>;

export function normalizeAlertThresholds(value: unknown): AlertThresholdConfig {
  const raw =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  const next = { ...DEFAULT_ALERT_THRESHOLD_CONFIG };
  for (const key of ALERT_THRESHOLD_KEYS) {
    const bounds = ALERT_THRESHOLD_BOUNDS[key];
    next[key] = clampNumber(raw[key], bounds.fallback, bounds.min, bounds.max);
  }
  return next;
}

export function emptyAlertThresholdOverride(): AlertThresholdOverride {
  return {};
}

/** 仅保留合法键与范围内的数值；空覆盖会被丢弃，键按字典序排序便于签名比较。 */
export function normalizeAlertThresholdOverrides(value: unknown): AlertThresholdOverrides {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const raw = value as Record<string, unknown>;
  const next: AlertThresholdOverrides = {};
  for (const key of Object.keys(raw).sort()) {
    const trimmed = key.trim();
    if (!trimmed) continue;
    const entry = raw[key];
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const source = entry as Record<string, unknown>;
    const override: AlertThresholdOverride = {};
    for (const field of ALERT_THRESHOLD_KEYS) {
      if (!(field in source)) continue;
      const candidate = source[field];
      if (candidate === null || candidate === undefined || candidate === "") continue;
      const bounds = ALERT_THRESHOLD_BOUNDS[field];
      const numeric = typeof candidate === "number" ? candidate : Number(candidate);
      if (!Number.isFinite(numeric)) continue;
      override[field] = clampNumber(numeric, bounds.fallback, bounds.min, bounds.max);
    }
    if (Object.keys(override).length > 0) next[trimmed] = override;
  }
  return next;
}

export interface AlertThresholdTarget {
  uuid?: string | null;
  group?: string | null;
}

/** 把全局阈值与分组/节点覆盖合并成节点判定实际使用的阈值。 */
export function resolveAttentionThresholds(
  config: AlertThresholdConfig,
  overrides: AlertThresholdOverrides,
  target?: AlertThresholdTarget,
): AttentionThresholds {
  const merged: AlertThresholdConfig = { ...config };
  const group = target?.group?.trim();
  if (group) {
    const groupOverride = overrides[`group:${group}`];
    if (groupOverride) Object.assign(merged, groupOverride);
  }
  const uuid = target?.uuid?.trim();
  if (uuid) {
    const nodeOverride = overrides[uuid];
    if (nodeOverride) Object.assign(merged, nodeOverride);
  }
  const effective = normalizeAlertThresholds(merged);
  return {
    cpuPct: effective.cpuPct,
    memoryPct: effective.memoryPct,
    diskPct: effective.diskPct,
    trafficRemainPct: effective.trafficRemainPct,
    expireDays: effective.expireDays,
    hysteresisPct: effective.hysteresisPct,
    staleMs: effective.staleMinutes * 60_000,
  };
}

export function normalizeAlertMaintenanceNodes(value: unknown): string[] {
  return normalizeNodeList(value);
}

function normalizeNodeList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return Array.from(
      new Set(
        value
          .map((item) => (typeof item === "string" ? item.trim() : ""))
          .filter(Boolean),
      ),
    );
  }
  if (typeof value === "string") {
    return Array.from(
      new Set(
        value
          .split(/[\n,，;；]+/)
          .map((item) => item.trim())
          .filter(Boolean),
      ),
    );
  }
  return [];
}

/** 维护名单支持节点名称与 UUID（复用隐藏节点同一套匹配规则）。 */
export function isAlertMaintenanceNode(
  node: Pick<NodeInfo, "uuid" | "name">,
  maintenanceList: readonly string[],
): boolean {
  if (maintenanceList.length === 0) return false;
  return collectMatchingNodeUuids([node as NodeInfo], [...maintenanceList]).has(node.uuid);
}

export function normalizeProbeAutoEnabled(value: unknown): ProbeAutoToggles {
  const raw =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  return {
    outbound: raw.outbound === true,
    unlock: raw.unlock === true,
    ipPurity: raw.ipPurity === true,
  };
}

export function normalizeProbeAutoIntervalHours(value: unknown): ProbeAutoIntervals {
  const raw =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  return {
    route: clampNumber(raw.route, DEFAULT_PROBE_AUTO_INTERVAL_HOURS.route, 1, 168),
    outbound: clampNumber(raw.outbound, DEFAULT_PROBE_AUTO_INTERVAL_HOURS.outbound, 1, 168),
    unlock: clampNumber(raw.unlock, DEFAULT_PROBE_AUTO_INTERVAL_HOURS.unlock, 1, 168),
    ipPurity: clampNumber(raw.ipPurity, DEFAULT_PROBE_AUTO_INTERVAL_HOURS.ipPurity, 1, 168),
  };
}

export function normalizeProbeAutoMissingOnly(value: unknown): ProbeAutoMissingOnly {
  const raw =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  return {
    route: raw.route === true,
    outbound: raw.outbound === true,
    unlock: raw.unlock === true,
    ipPurity: raw.ipPurity === true,
  };
}

export function normalizeProbeAutoCooldownMinutes(value: unknown): number {
  return clampNumber(
    value,
    DEFAULT_PROBE_AUTO_COOLDOWN_MINUTES,
    1,
    1440,
  );
}
