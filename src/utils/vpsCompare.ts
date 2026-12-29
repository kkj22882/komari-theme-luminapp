/**
 * 多 VPS 横向对比数据处理工具（纯函数，易于单测与复用）：
 * - 支持 9 类监控指标：CPU、内存、磁盘、负载、上行速率、下行速率、TCP 连接数、Ping 延迟、Ping 丢包
 * - 将多节点异步时间戳对齐为公共时间桶并做自适应降采样，直接输出 uPlot.AlignedData
 */
import type uPlot from "uplot";
import type { LoadRecord, PingRecord } from "@/types/komari";
import { toChartSeconds } from "@/components/instance/chartShared";
import { formatByteRate } from "@/utils/format";
import { resolvePingSampleCounts } from "@/utils/pingMetrics";

export type ComparisonMetricKey =
  | "cpu"
  | "ram"
  | "disk"
  | "load"
  | "net_in"
  | "net_out"
  | "connections"
  | "ping_latency"
  | "ping_loss";

export interface ComparisonMetricSpec {
  key: ComparisonMetricKey;
  label: string;
  shortLabel: string;
  source: "load" | "ping";
  unit: string;
  axisKind: "percent" | "network" | "latency" | "count" | "load";
}

export const COMPARISON_METRICS: readonly ComparisonMetricSpec[] = [
  { key: "cpu", label: "CPU 使用率", shortLabel: "CPU", source: "load", unit: "%", axisKind: "percent" },
  { key: "ram", label: "内存使用率", shortLabel: "内存", source: "load", unit: "%", axisKind: "percent" },
  { key: "disk", label: "磁盘使用率", shortLabel: "磁盘", source: "load", unit: "%", axisKind: "percent" },
  { key: "load", label: "系统负载 (1m)", shortLabel: "负载", source: "load", unit: "", axisKind: "load" },
  { key: "net_out", label: "上行速率", shortLabel: "上行", source: "load", unit: "B/s", axisKind: "network" },
  { key: "net_in", label: "下行速率", shortLabel: "下行", source: "load", unit: "B/s", axisKind: "network" },
  { key: "connections", label: "TCP 连接数", shortLabel: "连接数", source: "load", unit: "", axisKind: "count" },
  { key: "ping_latency", label: "Ping 延迟", shortLabel: "延迟", source: "ping", unit: "ms", axisKind: "latency" },
  { key: "ping_loss", label: "Ping 丢包率", shortLabel: "丢包", source: "ping", unit: "%", axisKind: "percent" },
];

export const COMPARISON_TIME_RANGES = [
  { label: "1 小时", hours: 1 },
  { label: "4 小时", hours: 4 },
  { label: "24 小时", hours: 24 },
  { label: "7 天", hours: 168 },
] as const;

export interface ComparisonPoint {
  timeSec: number;
  value: number;
}

export interface ComparisonSeriesInput {
  uuid: string;
  name: string;
  points: ComparisonPoint[];
}

export interface ComparisonSeriesStats {
  samples: number;
  latest: number | null;
  avg: number | null;
  min: number | null;
  p95: number | null;
  max: number | null;
}

export function getComparisonMetricSpec(key: string | null | undefined): ComparisonMetricSpec {
  return (
    COMPARISON_METRICS.find((item) => item.key === key) ?? COMPARISON_METRICS[0]
  );
}

export function extractLoadMetricPoints(
  records: readonly LoadRecord[],
  metric: ComparisonMetricKey,
): ComparisonPoint[] {
  const points: ComparisonPoint[] = [];
  for (const record of records) {
    const timeSec = toChartSeconds(record.time);
    if (!Number.isFinite(timeSec) || timeSec <= 0) continue;
    let value: number | null = null;
    if (metric === "cpu") {
      value = Number.isFinite(record.cpu) ? record.cpu : null;
    } else if (metric === "ram") {
      value =
        record.ram_total > 0
          ? Math.max(0, Math.min(100, (record.ram / record.ram_total) * 100))
          : null;
    } else if (metric === "disk") {
      value =
        record.disk_total > 0
          ? Math.max(0, Math.min(100, (record.disk / record.disk_total) * 100))
          : null;
    } else if (metric === "load") {
      value = Number.isFinite(record.load) ? record.load : null;
    } else if (metric === "net_out") {
      value = Number.isFinite(record.net_out) ? Math.max(0, record.net_out) : null;
    } else if (metric === "net_in") {
      value = Number.isFinite(record.net_in) ? Math.max(0, record.net_in) : null;
    } else if (metric === "connections") {
      value = Number.isFinite(record.connections) ? Math.max(0, record.connections) : null;
    }
    if (value != null && Number.isFinite(value)) {
      points.push({ timeSec, value });
    }
  }
  points.sort((a, b) => a.timeSec - b.timeSec);
  return points;
}

export function extractPingMetricPoints(
  records: readonly PingRecord[],
  metric: "ping_latency" | "ping_loss",
  taskId: number | null,
): ComparisonPoint[] {
  const filtered =
    taskId != null && taskId > 0
      ? records.filter((r) => r.task_id === taskId)
      : records;
  const byMinute = new Map<number, { sum: number; count: number; total: number; lost: number }>();

  for (const record of filtered) {
    const timeSec = toChartSeconds(record.time);
    if (!Number.isFinite(timeSec) || timeSec <= 0) continue;
    const counts = resolvePingSampleCounts(record);
    // 单线路保留原始时间点，全线路合并时按 60 秒聚合均值
    const bucketKey = taskId != null && taskId > 0 ? Math.round(timeSec) : Math.floor(timeSec / 60) * 60;
    const acc = byMinute.get(bucketKey) ?? { sum: 0, count: 0, total: 0, lost: 0 };
    acc.total += counts.total;
    acc.lost += counts.lost;
    if (record.value >= 0 && counts.valid > 0) {
      acc.sum += record.value * counts.valid;
      acc.count += counts.valid;
    }
    byMinute.set(bucketKey, acc);
  }

  const points: ComparisonPoint[] = [];
  for (const [timeSec, acc] of byMinute.entries()) {
    if (metric === "ping_latency") {
      if (acc.count > 0) {
        points.push({ timeSec, value: acc.sum / acc.count });
      }
    } else if (acc.total > 0) {
      points.push({ timeSec, value: (acc.lost / acc.total) * 100 });
    }
  }
  points.sort((a, b) => a.timeSec - b.timeSec);
  return points;
}

export function summarizeComparisonPoints(
  points: readonly ComparisonPoint[],
): ComparisonSeriesStats {
  if (points.length === 0) {
    return { samples: 0, latest: null, avg: null, min: null, p95: null, max: null };
  }
  const sorted = points.map((p) => p.value).sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const p95Index = Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * 0.95));
  return {
    samples: sorted.length,
    latest: points[points.length - 1].value,
    avg: sum / sorted.length,
    min: sorted[0],
    p95: sorted[p95Index],
    max: sorted[sorted.length - 1],
  };
}

export function alignComparisonSeries(
  seriesList: readonly ComparisonSeriesInput[],
  maxBuckets = 160,
): { aligned: uPlot.AlignedData; bucketSeconds: number } {
  let minSec = Number.POSITIVE_INFINITY;
  let maxSec = Number.NEGATIVE_INFINITY;
  for (const series of seriesList) {
    for (const point of series.points) {
      if (point.timeSec < minSec) minSec = point.timeSec;
      if (point.timeSec > maxSec) maxSec = point.timeSec;
    }
  }

  if (!Number.isFinite(minSec) || !Number.isFinite(maxSec) || seriesList.length === 0) {
    return {
      aligned: [[], ...seriesList.map(() => [])] as uPlot.AlignedData,
      bucketSeconds: 60,
    };
  }

  const span = Math.max(60, maxSec - minSec);
  const rawBucket = Math.ceil(span / Math.max(20, maxBuckets));
  const bucketSeconds = Math.max(15, Math.ceil(rawBucket / 15) * 15);
  const startBucket = Math.floor(minSec / bucketSeconds) * bucketSeconds;
  const endBucket = Math.ceil(maxSec / bucketSeconds) * bucketSeconds;

  const times: number[] = [];
  for (let t = startBucket; t <= endBucket; t += bucketSeconds) {
    times.push(t);
  }
  const timeIndex = new Map<number, number>(times.map((t, idx) => [t, idx]));

  const columns: Array<Array<number | null>> = seriesList.map((series) => {
    const sums = new Float64Array(times.length);
    const counts = new Uint32Array(times.length);
    for (const point of series.points) {
      const bucket = Math.floor(point.timeSec / bucketSeconds) * bucketSeconds;
      const idx = timeIndex.get(bucket);
      if (idx === undefined) continue;
      sums[idx] += point.value;
      counts[idx] += 1;
    }
    return times.map((_, idx) => (counts[idx] > 0 ? sums[idx] / counts[idx] : null));
  });

  return {
    aligned: [times, ...columns] as uPlot.AlignedData,
    bucketSeconds,
  };
}

export function formatComparisonValue(
  metric: ComparisonMetricKey,
  value: number | null | undefined,
): string {
  if (value == null || !Number.isFinite(value)) return "—";
  if (metric === "net_in" || metric === "net_out") {
    const formatted = formatByteRate(value);
    return `${formatted.value} ${formatted.unit}`;
  }
  if (metric === "ping_latency") {
    return `${value.toFixed(1)} ms`;
  }
  if (metric === "cpu" || metric === "ram" || metric === "disk" || metric === "ping_loss") {
    return `${value.toFixed(1)}%`;
  }
  if (metric === "load") {
    return value.toFixed(2);
  }
  return Math.round(value).toLocaleString();
}
