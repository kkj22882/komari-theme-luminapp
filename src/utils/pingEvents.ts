/**
 * 实例页 Ping 异常时段自动检测与归并算法。
 *
 * 识别两类异常采样：
 * 1. 丢包异常：单桶丢包率 >= 5%（或原始样本 value < 0）
 * 2. 延迟突增：RTT >= max(线路中位基线 * 2.2, 线路中位基线 + 40ms)
 *
 * 将时间间隔在合并容忍窗（默认 5 分钟）内的异常采样归并为连续区间，
 * 输出起止时间戳（秒）、区间丢包率、RTT 峰值、受影响线路列表与严重度。
 */
import type { PingRecord } from "@/types/komari";
import { toChartSeconds } from "@/components/instance/chartShared";
import { resolvePingSampleCounts } from "@/utils/pingMetrics";

export type PingAnomalySeverity = "critical" | "warning";

export interface PingAnomalyEvent {
  startSec: number;
  endSec: number;
  durationSec: number;
  lossPct: number;
  peakMs: number | null;
  kind: "loss" | "latency";
  severity: PingAnomalySeverity;
  affectedTaskIds: number[];
  affectedTaskNames: string[];
  sampleCount: number;
}

const DEFAULT_MERGE_GAP_SEC = 5 * 60;
const LOSS_WARNING_PCT = 5;
const LOSS_CRITICAL_PCT = 20;

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function detectPingAnomalyEvents(
  records: readonly PingRecord[],
  taskLabels?: ReadonlyMap<number, string>,
  options?: {
    mergeGapSec?: number;
    visibleTaskIds?: ReadonlySet<number>;
  },
): PingAnomalyEvent[] {
  if (records.length === 0) return [];
  const mergeGapSec = options?.mergeGapSec ?? DEFAULT_MERGE_GAP_SEC;
  const visibleTaskIds = options?.visibleTaskIds;

  // 第一遍：按线路建立正常 RTT 基线（中位数），避免跨洲高基线线路误报。
  const latenciesByTask = new Map<number, number[]>();
  const normalized: Array<{
    timeSec: number;
    taskId: number;
    value: number;
    total: number;
    lost: number;
    lossPct: number;
  }> = [];

  for (const record of records) {
    if (visibleTaskIds && !visibleTaskIds.has(record.task_id)) continue;
    const timeSec = toChartSeconds(record.time);
    if (!Number.isFinite(timeSec) || timeSec <= 0) continue;
    const counts = resolvePingSampleCounts(record);
    const lossPct = counts.total > 0 ? (counts.lost / counts.total) * 100 : 0;
    normalized.push({
      timeSec,
      taskId: record.task_id,
      value: record.value,
      total: counts.total,
      lost: counts.lost,
      lossPct,
    });
    if (record.value >= 0 && counts.valid > 0) {
      const bucket = latenciesByTask.get(record.task_id) ?? [];
      bucket.push(record.value);
      latenciesByTask.set(record.task_id, bucket);
    }
  }

  if (normalized.length === 0) return [];

  const baselineByTask = new Map<number, number>();
  for (const [taskId, values] of latenciesByTask.entries()) {
    const base = median(values);
    if (base != null && Number.isFinite(base)) {
      baselineByTask.set(taskId, base);
    }
  }

  // 第二遍：筛出所有异常采样点并按时间升序归并区间。
  const anomalies = normalized
    .filter((item) => {
      if (item.lossPct >= LOSS_WARNING_PCT) return true;
      if (item.value < 0) return true;
      const base = baselineByTask.get(item.taskId);
      if (base == null) return false;
      const spikeThreshold = Math.max(base * 2.2, base + 40);
      return item.value >= spikeThreshold;
    })
    .sort((a, b) => a.timeSec - b.timeSec);

  if (anomalies.length === 0) return [];

  const intervals: Array<{ startSec: number; endSec: number }> = [];
  let currentStart = anomalies[0].timeSec;
  let currentEnd = anomalies[0].timeSec;

  for (let i = 1; i < anomalies.length; i += 1) {
    const t = anomalies[i].timeSec;
    if (t - currentEnd <= mergeGapSec) {
      currentEnd = Math.max(currentEnd, t);
    } else {
      intervals.push({ startSec: currentStart, endSec: currentEnd });
      currentStart = t;
      currentEnd = t;
    }
  }
  intervals.push({ startSec: currentStart, endSec: currentEnd });

  // 第三遍：在每个异常区间内汇总真实丢包率、RTT 峰值与受影响线路。
  return intervals.map(({ startSec, endSec }) => {
    let totalSamples = 0;
    let lostSamples = 0;
    let peakMs: number | null = null;
    const taskIdSet = new Set<number>();
    let sampleCount = 0;

    for (const item of normalized) {
      if (item.timeSec < startSec || item.timeSec > endSec) continue;
      sampleCount += 1;
      totalSamples += item.total;
      lostSamples += item.lost;
      if (item.value >= 0) {
        peakMs = peakMs == null ? item.value : Math.max(peakMs, item.value);
      }
      const base = baselineByTask.get(item.taskId);
      const isItemAnomaly =
        item.lossPct >= LOSS_WARNING_PCT ||
        item.value < 0 ||
        (base != null && item.value >= Math.max(base * 2.2, base + 40));
      if (isItemAnomaly) {
        taskIdSet.add(item.taskId);
      }
    }

    const lossPct = totalSamples > 0 ? (lostSamples / totalSamples) * 100 : 0;
    const kind: "loss" | "latency" = lossPct >= LOSS_WARNING_PCT ? "loss" : "latency";
    const severity: PingAnomalySeverity =
      lossPct >= LOSS_CRITICAL_PCT ? "critical" : "warning";
    const affectedTaskIds = [...taskIdSet].sort((a, b) => a - b);
    const affectedTaskNames = affectedTaskIds.map(
      (id) => taskLabels?.get(id) ?? `线路 #${id}`,
    );

    return {
      startSec,
      endSec,
      durationSec: Math.max(0, endSec - startSec),
      lossPct,
      peakMs,
      kind,
      severity,
      affectedTaskIds,
      affectedTaskNames,
      sampleCount,
    };
  });
}

export function pickTopPingAnomalyEvents(
  events: readonly PingAnomalyEvent[],
  limit = 3,
): PingAnomalyEvent[] {
  return [...events]
    .sort((a, b) => {
      if (a.severity !== b.severity) return a.severity === "critical" ? -1 : 1;
      if (b.lossPct !== a.lossPct) return b.lossPct - a.lossPct;
      return b.durationSec - a.durationSec;
    })
    .slice(0, limit)
    .sort((a, b) => a.startSec - b.startSec);
}
