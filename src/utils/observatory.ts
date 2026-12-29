import type { AlertEvent, AlertKind } from "@/services/alertCenter";
import type { PingRecord, PingTask } from "@/types/komari";
import { resolvePingSampleCounts } from "./pingMetrics";

/** 观测站可选的 Ping 时间窗（小时），与 getPingRecords 的 hours 参数一致。 */
export type ObservatoryHours = 1 | 6 | 24 | 168;

export const DEFAULT_OBSERVATORY_HOURS: ObservatoryHours = 6;

export const OBSERVATORY_TIME_RANGES: ReadonlyArray<{
  hours: ObservatoryHours;
  label: string;
}> = [
  { hours: 1, label: "1 小时" },
  { hours: 6, label: "6 小时" },
  { hours: 24, label: "24 小时" },
  { hours: 168, label: "7 天" },
];

export function isObservatoryHours(value: number): value is ObservatoryHours {
  return OBSERVATORY_TIME_RANGES.some((item) => item.hours === value);
}

/** 每个节点可用性条带的默认桶数。 */
export const OBSERVATORY_BAND_COUNT = 36;
/** 可用率分类阈值：正常 ≥ 95%，波动 80–95%，异常 < 80%。 */
export const OBSERVATORY_HEALTHY_AVAILABILITY = 95;
export const OBSERVATORY_WOBBLY_AVAILABILITY = 80;
/** 「高延迟」异常的判定线（毫秒）。 */
export const OBSERVATORY_HIGH_LATENCY_MS = 100;
/** 最近事件只保留持续至少 5 分钟的已恢复离线事件。 */
export const OBSERVATORY_EVENT_MIN_DURATION_MS = 5 * 60_000;
export const OBSERVATORY_EVENT_LIMIT = 8;

/**
 * Ping 记录时间统一解析为毫秒：后端可能给 ISO 字符串、秒级或毫秒级数字/数字字符串。
 * 与 trafficStats 的规则一致：大于 1e12 视为毫秒，否则按秒。
 */
export function parsePingTimeMs(time: string | number): number | null {
  if (typeof time === "number") {
    if (!Number.isFinite(time)) return null;
    return time > 1_000_000_000_000 ? time : time * 1000;
  }
  const trimmed = time.trim();
  if (trimmed === "") return null;
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return parsePingTimeMs(Number(trimmed));
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

export type ObservatoryCellStatus = "ok" | "loss" | "down" | "nodata";

export interface ObservatoryCell {
  taskId: number;
  /** 最新一条样本的延迟（同刻多客户端按有效样本加权）；<0/无有效样本时为 null。 */
  latestMs: number | null;
  latestTimeMs: number | null;
  /** 平均延迟：按有效样本数加权的成功样本均值。 */
  averageMs: number | null;
  /** 窗口内丢包百分比（0–100），无样本时为 null。 */
  lossPercent: number | null;
  samples: number;
  validSamples: number;
  status: ObservatoryCellStatus;
  firstTimeMs: number | null;
}

export interface ObservatoryNodeInput {
  uuid: string;
  name: string;
  group?: string;
  region?: string;
  online?: boolean | null;
  /** 该节点的请求是否失败；失败只标记当前行，不影响其余节点。 */
  error?: boolean;
  records: readonly PingRecord[];
  /** 该节点响应里的任务清单；任务列取所有节点响应 tasks 的并集。 */
  tasks: readonly PingTask[];
}

export interface ObservatoryRow {
  uuid: string;
  name: string;
  group: string;
  region: string;
  online: boolean | null;
  error: boolean;
  cells: Record<number, ObservatoryCell>;
  averageMs: number | null;
  latestMs: number | null;
  latestTimeMs: number | null;
  firstTimeMs: number | null;
  samples: number;
  validSamples: number;
  lossPercent: number | null;
  hasLoss: boolean;
}

export interface ObservatoryMatrix {
  rows: ObservatoryRow[];
  taskIds: number[];
  taskNames: Record<number, string>;
}

interface SamplesAccumulator {
  samples: number;
  validSamples: number;
  latencySum: number;
  latestTimeMs: number | null;
  latestValidSum: number;
  latestValidWeight: number;
  firstTimeMs: number | null;
}

function createAccumulator(): SamplesAccumulator {
  return {
    samples: 0,
    validSamples: 0,
    latencySum: 0,
    latestTimeMs: null,
    latestValidSum: 0,
    latestValidWeight: 0,
    firstTimeMs: null,
  };
}

function accumulateSample(
  accumulator: SamplesAccumulator,
  record: PingRecord,
  timeMs: number | null,
) {
  const { total, valid } = resolvePingSampleCounts(record);
  accumulator.samples += total;
  accumulator.validSamples += valid;
  const isPositiveSuccess =
    Number.isFinite(record.value) && record.value >= 0 && valid > 0;
  if (isPositiveSuccess) accumulator.latencySum += record.value * valid;
  if (timeMs == null) return;
  if (accumulator.firstTimeMs == null || timeMs < accumulator.firstTimeMs) {
    accumulator.firstTimeMs = timeMs;
  }
  if (accumulator.latestTimeMs == null || timeMs > accumulator.latestTimeMs) {
    accumulator.latestTimeMs = timeMs;
    accumulator.latestValidSum = isPositiveSuccess ? record.value * valid : 0;
    accumulator.latestValidWeight = isPositiveSuccess ? valid : 0;
  } else if (timeMs === accumulator.latestTimeMs && isPositiveSuccess) {
    accumulator.latestValidSum += record.value * valid;
    accumulator.latestValidWeight += valid;
  }
}

function summarizeAccumulator(accumulator: SamplesAccumulator) {
  const { samples, validSamples } = accumulator;
  const lossPercent =
    samples > 0 ? Math.max(0, Math.min(100, ((samples - validSamples) / samples) * 100)) : null;
  const averageMs = validSamples > 0 ? accumulator.latencySum / validSamples : null;
  const latestMs =
    accumulator.latestValidWeight > 0
      ? accumulator.latestValidSum / accumulator.latestValidWeight
      : null;
  return {
    lossPercent,
    averageMs,
    latestMs,
    latestTimeMs: accumulator.latestTimeMs,
    firstTimeMs: accumulator.firstTimeMs,
  };
}

function createEmptyCell(taskId: number): ObservatoryCell {
  return {
    taskId,
    latestMs: null,
    latestTimeMs: null,
    averageMs: null,
    lossPercent: null,
    samples: 0,
    validSamples: 0,
    status: "nodata",
    firstTimeMs: null,
  };
}

/**
 * 把每节点的 Ping 记录聚合成「节点 × 任务」矩阵。
 * 丢包口径复用 pingMetrics.resolvePingSampleCounts：loss 是 0–100 百分比，
 * count 是该聚合桶的样本总数；没有 loss 的旧记录由负延迟推导。
 * 0 ms 是亚毫秒成功探测，不当作丢失；负值或无有效样本才显示为「丢失」。
 */
export function buildObservatoryMatrix(
  nodes: readonly ObservatoryNodeInput[],
): ObservatoryMatrix {
  const nameById = new Map<number, string>();
  const idSet = new Set<number>();
  const addTaskId = (taskId: number) => {
    if (Number.isFinite(taskId)) idSet.add(taskId);
  };
  for (const node of nodes) {
    for (const task of node.tasks) {
      addTaskId(task.id);
      if (task.name && task.name.trim() && !nameById.has(task.id)) {
        nameById.set(task.id, task.name.trim());
      }
    }
    for (const record of node.records) addTaskId(record.task_id);
  }
  const taskIds = [...idSet].sort((left, right) => left - right);
  const taskNames: Record<number, string> = {};
  for (const taskId of taskIds) {
    taskNames[taskId] = nameById.get(taskId) ?? `任务 #${taskId}`;
  }

  const rows: ObservatoryRow[] = nodes.map((node) => {
    const cellAccumulators = new Map<number, SamplesAccumulator>();
    const rowAccumulator = createAccumulator();
    for (const record of node.records) {
      const timeMs = parsePingTimeMs(record.time);
      // 时间不可解析的记录无法落入任何时间窗，整条跳过：既不冒充「丢失」，
      // 也不污染样本数与平均值。
      if (timeMs == null) continue;
      let cellAccumulator = cellAccumulators.get(record.task_id);
      if (!cellAccumulator) {
        cellAccumulator = createAccumulator();
        cellAccumulators.set(record.task_id, cellAccumulator);
      }
      accumulateSample(cellAccumulator, record, timeMs);
      accumulateSample(rowAccumulator, record, timeMs);
    }

    const cells: Record<number, ObservatoryCell> = {};
    for (const taskId of taskIds) {
      const accumulator = cellAccumulators.get(taskId);
      if (!accumulator || accumulator.samples <= 0) {
        cells[taskId] = createEmptyCell(taskId);
        continue;
      }
      const summary = summarizeAccumulator(accumulator);
      const status: ObservatoryCellStatus =
        summary.latestMs == null ? "down" : accumulator.validSamples < accumulator.samples ? "loss" : "ok";
      cells[taskId] = {
        taskId,
        ...summary,
        samples: accumulator.samples,
        validSamples: accumulator.validSamples,
        status,
      };
    }

    const rowSummary = summarizeAccumulator(rowAccumulator);
    return {
      uuid: node.uuid,
      name: node.name || node.uuid,
      group: node.group ?? "",
      region: node.region ?? "",
      online: node.online ?? null,
      error: node.error === true,
      cells,
      averageMs: rowSummary.averageMs,
      latestMs: rowSummary.latestMs,
      latestTimeMs: rowSummary.latestTimeMs,
      firstTimeMs: rowSummary.firstTimeMs,
      samples: rowAccumulator.samples,
      validSamples: rowAccumulator.validSamples,
      lossPercent: rowSummary.lossPercent,
      hasLoss: rowAccumulator.samples > rowAccumulator.validSamples,
    };
  });

  return { rows, taskIds, taskNames };
}

export type AvailabilityBandLevel = "healthy" | "wobbly" | "down" | "nodata";

export interface AvailabilityBand {
  key: string;
  start: number;
  end: number;
  /** 可用率 = 100 − 丢包百分比（按样本加权）；桶内无样本为 null。 */
  availability: number | null;
  level: AvailabilityBandLevel;
  samples: number;
}

export function classifyAvailability(availability: number | null): AvailabilityBandLevel {
  if (availability == null || !Number.isFinite(availability)) return "nodata";
  if (availability >= OBSERVATORY_HEALTHY_AVAILABILITY) return "healthy";
  if (availability >= OBSERVATORY_WOBBLY_AVAILABILITY) return "wobbly";
  return "down";
}

/**
 * 把时间窗均分为 bucketCount 个桶，按样本数加权计算每桶可用率。
 * 无样本的桶 availability=null / level="nodata"。记录时间不在窗内则忽略。
 */
export function buildAvailabilityBands(
  records: readonly PingRecord[],
  rangeStartMs: number,
  rangeEndMs: number,
  bucketCount: number = OBSERVATORY_BAND_COUNT,
): AvailabilityBand[] {
  const count = Math.max(1, Math.floor(bucketCount));
  const span = rangeEndMs - rangeStartMs;
  if (!Number.isFinite(span) || span <= 0) return [];
  const buckets = Array.from({ length: count }, () => ({
    samples: 0,
    validSamples: 0,
  }));
  for (const record of records) {
    const timeMs = parsePingTimeMs(record.time);
    if (timeMs == null || timeMs < rangeStartMs || timeMs > rangeEndMs) continue;
    const rawIndex = Math.floor(((timeMs - rangeStartMs) / span) * count);
    const index = Math.min(count - 1, Math.max(0, rawIndex));
    const { total, valid } = resolvePingSampleCounts(record);
    buckets[index].samples += total;
    buckets[index].validSamples += valid;
  }
  return buckets.map((bucket, index) => {
    const start = rangeStartMs + (span * index) / count;
    const end = rangeStartMs + (span * (index + 1)) / count;
    const availability =
      bucket.samples > 0
        ? Math.max(0, Math.min(100, (bucket.validSamples / bucket.samples) * 100))
        : null;
    return {
      key: `band-${start}`,
      start,
      end,
      availability,
      level: classifyAvailability(availability),
      samples: bucket.samples,
    };
  });
}

export interface ObservatorySummary {
  onlineNodes: number;
  /** 已有样本的「节点 × 任务」单元格数量。 */
  observableTasks: number;
  averageMs: number | null;
  availabilityPercent: number | null;
  latestUpdateMs: number | null;
}

export function summarizeObservatory(matrix: ObservatoryMatrix): ObservatorySummary {
  let onlineNodes = 0;
  let observableTasks = 0;
  let samples = 0;
  let validSamples = 0;
  let latencySum = 0;
  let latestUpdateMs: number | null = null;
  for (const row of matrix.rows) {
    if (row.online === true) onlineNodes += 1;
    for (const cell of Object.values(row.cells)) {
      if (cell.samples <= 0) continue;
      observableTasks += 1;
      samples += cell.samples;
      validSamples += cell.validSamples;
      if (cell.averageMs != null && cell.validSamples > 0) {
        latencySum += cell.averageMs * cell.validSamples;
      }
    }
    if (
      row.latestTimeMs != null &&
      (latestUpdateMs == null || row.latestTimeMs > latestUpdateMs)
    ) {
      latestUpdateMs = row.latestTimeMs;
    }
  }
  return {
    onlineNodes,
    observableTasks,
    averageMs: validSamples > 0 ? latencySum / validSamples : null,
    availabilityPercent: samples > 0 ? (validSamples / samples) * 100 : null,
    latestUpdateMs,
  };
}

/**
 * 「仅看异常」的口径：离线、窗口内有丢包、或任一任务的最新延迟或平均延迟高于阈值。
 * 无数据既不算异常也不算健康；离线节点即使没有 Ping 样本也会被保留。
 */
export function isObservatoryRowAnomalous(
  row: ObservatoryRow,
  highLatencyMs: number = OBSERVATORY_HIGH_LATENCY_MS,
): boolean {
  if (row.online === false) return true;
  if (row.hasLoss) return true;
  return Object.values(row.cells).some(
    (cell) =>
      (cell.latestMs != null &&
        Number.isFinite(cell.latestMs) &&
        cell.latestMs > highLatencyMs) ||
      (cell.averageMs != null &&
        Number.isFinite(cell.averageMs) &&
        cell.averageMs > highLatencyMs),
  );
}

export type ObservatorySort = "latency" | "name";

export interface ObservatoryRowFilter {
  query?: string;
  /** "all"（默认）或具体分组名。 */
  group?: string;
  onlyAnomalies?: boolean;
  sort?: ObservatorySort;
  highLatencyMs?: number;
}

export function matchesObservatoryQuery(row: ObservatoryRow, query: string): boolean {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return true;
  return [row.name, row.group, row.region].some((value) =>
    value.toLowerCase().includes(normalized),
  );
}

export function filterObservatoryRows(
  rows: readonly ObservatoryRow[],
  filter: ObservatoryRowFilter = {},
): ObservatoryRow[] {
  const group = filter.group ?? "all";
  const filtered = rows.filter(
    (row) =>
      matchesObservatoryQuery(row, filter.query ?? "") &&
      (group === "all" || row.group === group) &&
      (!filter.onlyAnomalies ||
        isObservatoryRowAnomalous(row, filter.highLatencyMs ?? OBSERVATORY_HIGH_LATENCY_MS)),
  );
  const sort = filter.sort ?? "latency";
  const byName = (left: ObservatoryRow, right: ObservatoryRow) =>
    left.name.localeCompare(right.name, "zh-CN") || left.uuid.localeCompare(right.uuid);
  return [...filtered].sort((left, right) => {
    if (sort === "name") return byName(left, right);
    const leftValue = left.averageMs;
    const rightValue = right.averageMs;
    if (leftValue == null && rightValue == null) return byName(left, right);
    if (leftValue == null) return 1;
    if (rightValue == null) return -1;
    if (leftValue !== rightValue) return leftValue - rightValue;
    return byName(left, right);
  });
}

export interface ObservatoryEventRow {
  id: string;
  uuid: string;
  nodeName: string;
  kind: AlertKind;
  message: string;
  startedAt: number;
  resolvedAt: number | null;
  acknowledgedAt: number | null;
  durationMs: number;
  ongoing: boolean;
}

/**
 * 最近可用性事件：仅 offline 类型；已恢复的必须持续 ≥ minDurationMs，
 * 未恢复的无论持续多久都保留；按开始时间倒序取前 limit 条。
 */
export function selectRecentEvents(
  events: readonly AlertEvent[],
  minDurationMs: number = OBSERVATORY_EVENT_MIN_DURATION_MS,
  now: number = Date.now(),
  limit: number = OBSERVATORY_EVENT_LIMIT,
): ObservatoryEventRow[] {
  const selected: ObservatoryEventRow[] = [];
  for (const event of events) {
    if (event.kind !== "offline") continue;
    const ongoing = event.resolvedAt == null;
    const end = event.resolvedAt ?? now;
    const durationMs = Math.max(0, end - event.startedAt);
    if (!ongoing && durationMs < minDurationMs) continue;
    selected.push({
      id: event.id,
      uuid: event.uuid,
      nodeName: event.nodeName,
      kind: event.kind,
      message: event.message,
      startedAt: event.startedAt,
      resolvedAt: event.resolvedAt ?? null,
      acknowledgedAt: event.acknowledgedAt ?? null,
      durationMs,
      ongoing,
    });
  }
  selected.sort(
    (left, right) => right.startedAt - left.startedAt || right.id.localeCompare(left.id),
  );
  return selected.slice(0, Math.max(0, limit));
}
