/**
 * 节点「需要关注」的实时判定与滞回防抖。
 *
 * 仅消费首页已有的实时指标与节点元信息，不发额外请求：
 * - CPU / 内存 / 磁盘 ≥ 90%（滞回解除 < 87%）
 * - 剩余流量 ≤ 10%（即已用 ≥ 90%，不限量不触发；滞回解除 < 87%）
 * - 距到期 ≤ 7 天（含已过期，无到期日不触发）
 *
 * 多网测试场景下部分线路丢包属于线路特性而非机器故障，因此丢包不触发卡片告警。
 * 离线节点不再触发 CPU/内存/磁盘实时判据（离线指标是最后一次残影），
 * 仅保留与存活无关的流量与到期提醒。
 */

export type AttentionLevel = "warning" | "none";

export type AttentionKey = "cpu" | "memory" | "disk" | "traffic" | "expire" | "stale";

/** 在线节点超过 3 分钟未收到上报，视为上报停滞（假在线预警）。 */
export const STALE_REPORT_MS = 3 * 60 * 1000;

export interface AttentionThresholds {
  cpuPct: number;
  memoryPct: number;
  diskPct: number;
  trafficRemainPct: number;
  expireDays: number;
  staleMs?: number;
  /** 百分比类指标的滞回宽度（进入阈值 − 解除阈值）；默认 3。 */
  hysteresisPct?: number;
}

export const DEFAULT_ATTENTION_THRESHOLDS: AttentionThresholds = {
  cpuPct: 90,
  memoryPct: 90,
  diskPct: 90,
  trafficRemainPct: 10,
  expireDays: 7,
  staleMs: STALE_REPORT_MS,
};

export interface AttentionInput {
  online: boolean | null;
  cpuPct: number;
  ramPct: number;
  diskPct: number;
  /** 已用流量占限额的比例（0..1）；不限量时为 null。 */
  trafficFraction: number | null;
  /** 距到期天数（可为负表示已过期）；无到期日时为 null。 */
  expireDays: number | null;
  /** 最近一次上报时间戳（毫秒）；缺省时不做停滞判定。 */
  updatedAtMs?: number | null;
  /** 当前参考时间戳（毫秒），与 updatedAtMs 配合做停滞判定。 */
  nowMs?: number;
}

export interface AttentionResult {
  level: AttentionLevel;
  hits: AttentionKey[];
  reasons: string[];
}

export const NO_ATTENTION: AttentionResult = {
  level: "none",
  hits: [],
  reasons: [],
};

export const DEFAULT_PERCENT_HYSTERESIS = 3;

function hitHigh(value: number, enter: number, exit: number, wasHit: boolean): boolean {
  if (!Number.isFinite(value)) return false;
  return wasHit ? value >= exit : value >= enter;
}

export function evaluateNodeAttention(
  input: AttentionInput,
  previousHits: readonly AttentionKey[] = [],
  thresholds: AttentionThresholds = DEFAULT_ATTENTION_THRESHOLDS,
): AttentionResult {
  const prev = new Set(previousHits);
  const isLive = input.online === true;
  const hits: AttentionKey[] = [];
  const reasons: string[] = [];
  const rawHysteresis = thresholds.hysteresisPct;
  const hysteresisPct =
    typeof rawHysteresis === "number" && Number.isFinite(rawHysteresis)
      ? Math.max(0, Math.min(50, rawHysteresis))
      : DEFAULT_PERCENT_HYSTERESIS;
  const release = (enter: number) => Math.max(0, enter - hysteresisPct);

  if (isLive) {
    if (hitHigh(input.cpuPct, thresholds.cpuPct, release(thresholds.cpuPct), prev.has("cpu"))) {
      hits.push("cpu");
      reasons.push(`CPU ${Math.round(input.cpuPct)}%`);
    }
    if (hitHigh(input.ramPct, thresholds.memoryPct, release(thresholds.memoryPct), prev.has("memory"))) {
      hits.push("memory");
      reasons.push(`内存 ${Math.round(input.ramPct)}%`);
    }
    if (hitHigh(input.diskPct, thresholds.diskPct, release(thresholds.diskPct), prev.has("disk"))) {
      hits.push("disk");
      reasons.push(`磁盘 ${Math.round(input.diskPct)}%`);
    }
    const staleLimit = thresholds.staleMs ?? STALE_REPORT_MS;
    if (
      staleLimit > 0 &&
      input.updatedAtMs != null &&
      Number.isFinite(input.updatedAtMs) &&
      input.updatedAtMs > 0 &&
      input.nowMs != null &&
      Number.isFinite(input.nowMs)
    ) {
      const ageMs = input.nowMs - input.updatedAtMs;
      if (ageMs >= staleLimit) {
        hits.push("stale");
        const mins = Math.max(1, Math.floor(ageMs / 60_000));
        reasons.push(`上报停滞 ${mins} 分钟`);
      }
    }
  }

  if (input.trafficFraction != null && Number.isFinite(input.trafficFraction)) {
    const usedPct = input.trafficFraction * 100;
    const enterUsed = 100 - thresholds.trafficRemainPct;
    if (hitHigh(usedPct, enterUsed, release(enterUsed), prev.has("traffic"))) {
      hits.push("traffic");
      const remainPct = Math.max(0, Math.round(100 - usedPct));
      reasons.push(remainPct <= 0 ? "流量已用尽" : `剩余流量 ${remainPct}%`);
    }
  }

  if (input.expireDays != null && Number.isFinite(input.expireDays) && input.expireDays <= thresholds.expireDays) {
    hits.push("expire");
    if (input.expireDays < 0) {
      reasons.push("已过期");
    } else if (input.expireDays === 0) {
      reasons.push("今日到期");
    } else {
      reasons.push(`${Math.ceil(input.expireDays)} 天后到期`);
    }
  }

  if (hits.length === 0) return NO_ATTENTION;
  return { level: "warning", hits, reasons };
}

export function equalAttention(a: AttentionResult, b: AttentionResult): boolean {
  if (a === b) return true;
  if (a.level !== b.level || a.reasons.length !== b.reasons.length) return false;
  return a.reasons.every((reason, index) => reason === b.reasons[index]);
}

/** 根据到期 ISO 字符串计算距离当前的天数（无到期日或超长 50 年以上视为长期不提醒）。 */
export function resolveExpireDays(
  expiredAt: string | null | undefined,
  nowMs: number,
): number | null {
  if (!expiredAt) return null;
  const trimmed = expiredAt.trim();
  if (!trimmed || trimmed.startsWith("0001-")) return null;
  const target = Date.parse(trimmed);
  if (!Number.isFinite(target)) return null;
  const days = (target - nowMs) / 86_400_000;
  // 超过 50 年通常表示永久/一次性买断机
  if (days > 365 * 50) return null;
  return days < 0 ? Math.floor(days) : Math.ceil(days);
}

const LAST_SEEN_FORMATTER = new Intl.DateTimeFormat("zh-CN", {
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/** 格式化离线节点的「最后在线」相对时间与精确悬浮文案。 */
export function formatLastSeen(
  updatedAtMs: number | null | undefined,
  nowMs: number,
): { label: string; title: string } | null {
  if (!updatedAtMs || !Number.isFinite(updatedAtMs) || updatedAtMs <= 0) return null;
  const diffSec = Math.max(0, Math.floor((nowMs - updatedAtMs) / 1000));
  const exact = LAST_SEEN_FORMATTER.format(updatedAtMs);

  let relative: string;
  if (diffSec < 90) relative = "刚刚";
  else if (diffSec < 3600) relative = `${Math.floor(diffSec / 60)} 分钟前`;
  else if (diffSec < 86_400) relative = `${Math.floor(diffSec / 3600)} 小时前`;
  else relative = `${Math.floor(diffSec / 86_400)} 天前`;

  return {
    label: `最后在线 ${relative}`,
    title: `最后上报时间：${exact}`,
  };
}
