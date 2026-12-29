import { memo, useId, useMemo, useRef, type PointerEvent } from "react";
import { clsx } from "clsx";
import type { PingOverviewBucket } from "@/types/komari";
import { trimFixed } from "@/utils/format";
import { supportsFineHover } from "@/utils/mediaQuery";
import { formatHealthBucketTooltip } from "./pingBucketText";

export type SparklineKind = "latency" | "loss";

export interface SparklinePoint {
  index: number;
  value: number;
}

export interface SparklineSeries {
  /** 连续有值样本组成的线段；遇到无值桶就断开，不把空洞连成直线。 */
  segments: SparklinePoint[][];
  min: number | null;
  max: number | null;
  /** 某个桶是否有可画的值（延迟取值 >= 0；丢包要求 total > 0）。 */
  active: (index: number) => boolean;
}

export interface SparklineRange {
  min: number;
  max: number;
}

const VIEW_WIDTH = 100;
const VIEW_HEIGHT = 24;
const PAD_Y = 2.5;
/** 数据跨度太小时不把毫秒级噪声放大成满屏波动；低于该跨度时围绕中点补足。 */
const MIN_SPARKLINE_SPANS: Record<SparklineKind, number> = {
  latency: 10,
  loss: 2,
};

/** 与 LatencyBars / QualityBars 的取数口径保持一致。 */
function bucketValue(bucket: PingOverviewBucket, kind: SparklineKind): number | null {
  if (kind === "latency") {
    const value = bucket.value;
    return value != null && Number.isFinite(value) && value >= 0 ? value : null;
  }
  const loss = bucket.loss;
  return loss != null && Number.isFinite(loss) && bucket.total > 0 ? loss : null;
}

export function extractSparklineSeries(
  buckets: PingOverviewBucket[],
  kind: SparklineKind,
): SparklineSeries {
  const values: Array<number | null> = buckets.map((bucket) => bucketValue(bucket, kind));
  const segments: SparklinePoint[][] = [];
  let current: SparklinePoint[] = [];
  let min: number | null = null;
  let max: number | null = null;

  values.forEach((value, index) => {
    if (value == null) {
      if (current.length > 0) {
        segments.push(current);
        current = [];
      }
      return;
    }
    if (min == null || value < min) min = value;
    if (max == null || value > max) max = value;
    current.push({ index, value });
  });
  if (current.length > 0) segments.push(current);

  return {
    segments,
    min,
    max,
    active: (index) => index >= 0 && index < values.length && values[index] != null,
  };
}

/**
 * 求多条线路共同的 Y 轴跨度（延迟、丢包按 kind 使用不同最小跨度）。
 * 数据跨度小于最小跨度时以数据中点为轴对称补足，避免把 1–2 ms 的正常抖动放大。
 * 单行多线路布局不直接把这个绝对范围套给每一行，而是经 computeCenteredSparklineRanges
 * 让各行共享跨度、各自按本行中点居中，防止绝对值不同的线路在行内上下漂移。
 */
export function computeSparklineRange(
  seriesList: readonly SparklineSeries[],
  kind: SparklineKind,
): SparklineRange | null {
  let dataMin: number | null = null;
  let dataMax: number | null = null;
  for (const series of seriesList) {
    if (series.min == null || series.max == null) continue;
    if (dataMin == null || series.min < dataMin) dataMin = series.min;
    if (dataMax == null || series.max > dataMax) dataMax = series.max;
  }
  if (dataMin == null || dataMax == null) return null;

  const minSpan = MIN_SPARKLINE_SPANS[kind];
  if (dataMax - dataMin >= minSpan) return { min: dataMin, max: dataMax };
  const mid = (dataMin + dataMax) / 2;
  return { min: mid - minSpan / 2, max: mid + minSpan / 2 };
}

/**
 * 多线路单行折线布局的逐行范围：所有线路共用同一垂直跨度（相同的延迟/丢包变化对应
 * 相同像素高度），但每一行以本行数据的最小/最大中点为垂直中心。
 * 这样高延迟和低延迟线路都能与各自行的文字保持同一水平中线，不再因共享绝对最值而
 * 在行内贴顶或贴底。无有效样本的行返回 null，由折线组件显示居中空态基线。
 */
export function computeCenteredSparklineRanges(
  seriesList: readonly SparklineSeries[],
  kind: SparklineKind,
): Array<SparklineRange | null> {
  const shared = computeSparklineRange(seriesList, kind);
  if (shared == null) return seriesList.map(() => null);
  const span = shared.max - shared.min;
  return seriesList.map((series) => {
    if (series.min == null || series.max == null) return null;
    const mid = (series.min + series.max) / 2;
    return { min: mid - span / 2, max: mid + span / 2 };
  });
}

function yForValue(range: SparklineRange | null, value: number): number {
  if (
    range == null ||
    !Number.isFinite(range.min) ||
    !Number.isFinite(range.max) ||
    range.max <= range.min
  ) {
    return VIEW_HEIGHT / 2;
  }
  // 只有一个值或全部相等：画在中线，避免除零，也避免人为放大成锯齿。
  const ratio = Math.min(1, Math.max(0, (value - range.min) / (range.max - range.min)));
  return VIEW_HEIGHT - PAD_Y - ratio * (VIEW_HEIGHT - PAD_Y * 2);
}

function xForIndex(index: number, count: number): number {
  return ((index + 0.5) / count) * VIEW_WIDTH;
}

function formatPathNumber(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? "0" : String(rounded);
}

/**
 * 单调三次 Hermite（PCHIP）路径：经过每个真实采样点，切线取相邻斜率的加权调和平均，
 * 再用 Fritsch–Carlson 条件把控制点限制在相邻采样值之间，避免平滑产生虚假峰谷。
 * 只有两个点时退化为直线；单点只返回 M 命令。
 */
export function buildSmoothSparklinePath(
  points: readonly { x: number; y: number }[],
): string {
  if (points.length === 0) return "";
  const first = points[0];
  if (points.length === 1) {
    return `M ${formatPathNumber(first.x)} ${formatPathNumber(first.y)}`;
  }

  const count = points.length;
  const widths = new Array<number>(count - 1);
  const slopes = new Array<number>(count - 1);
  for (let i = 0; i < count - 1; i++) {
    widths[i] = points[i + 1].x - points[i].x;
    slopes[i] =
      widths[i] > 0 ? (points[i + 1].y - points[i].y) / widths[i] : 0;
  }

  const tangents = new Array<number>(count).fill(0);
  tangents[0] = slopes[0];
  tangents[count - 1] = slopes[count - 2];
  for (let i = 1; i < count - 1; i++) {
    const previous = slopes[i - 1];
    const next = slopes[i];
    if (previous === 0 || next === 0 || previous * next <= 0) {
      tangents[i] = 0;
      continue;
    }
    const widthBefore = widths[i - 1];
    const widthAfter = widths[i];
    const weightBefore = 2 * widthAfter + widthBefore;
    const weightAfter = widthAfter + 2 * widthBefore;
    tangents[i] =
      (weightBefore + weightAfter) /
      (weightBefore / previous + weightAfter / next);
  }

  // Fritsch–Carlson：每个区间的两个切线比例必须落在半径 3 的圆内。
  for (let i = 0; i < count - 1; i++) {
    const slope = slopes[i];
    const width = widths[i];
    if (width <= 0) continue;
    if (slope === 0) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
      continue;
    }
    const alpha = tangents[i] / slope;
    const beta = tangents[i + 1] / slope;
    const magnitudeSquared = alpha * alpha + beta * beta;
    if (magnitudeSquared > 9) {
      const scale = 3 / Math.sqrt(magnitudeSquared);
      tangents[i] = scale * alpha * slope;
      tangents[i + 1] = scale * beta * slope;
    }
  }

  let path = `M ${formatPathNumber(first.x)} ${formatPathNumber(first.y)}`;
  for (let i = 0; i < count - 1; i++) {
    const start = points[i];
    const end = points[i + 1];
    const width = widths[i];
    const controlX1 = start.x + width / 3;
    const controlY1 = start.y + (tangents[i] * width) / 3;
    const controlX2 = end.x - width / 3;
    const controlY2 = end.y - (tangents[i + 1] * width) / 3;
    path += ` C ${formatPathNumber(controlX1)} ${formatPathNumber(controlY1)}, ${formatPathNumber(
      controlX2,
    )} ${formatPathNumber(controlY2)}, ${formatPathNumber(end.x)} ${formatPathNumber(end.y)}`;
  }
  return path;
}

function formatSparklineValue(value: number, kind: SparklineKind): string {
  return kind === "latency" ? `${trimFixed(value, 1)} ms` : `${trimFixed(value, 1)}%`;
}

function summarizeSparkline(
  series: SparklineSeries,
  kind: SparklineKind,
  name: string,
): string {
  const latestSegment = series.segments[series.segments.length - 1];
  const latest = latestSegment?.[latestSegment.length - 1];
  if (series.min == null || series.max == null || !latest) {
    return `${name}：暂无有效样本`;
  }
  const sampleCount = series.segments.reduce(
    (count, segment) => count + segment.length,
    0,
  );
  return `${name}：最新 ${formatSparklineValue(latest.value, kind)}，最高 ${formatSparklineValue(
    series.max,
    kind,
  )}，最低 ${formatSparklineValue(series.min, kind)}，有效样本 ${sampleCount} 个`;
}

interface MultiPingSparklineProps {
  buckets: PingOverviewBucket[];
  kind: SparklineKind;
  height: number;
  /** 线条颜色（由调用方按最新延迟 / 丢包用热力色给出）。 */
  color: string;
  hoveredIndex?: number | null;
  onHoverIndex?: (index: number | null) => void;
  className?: string;
  /** 无障碍名称前缀（如「北京电信延迟趋势」）；省略时按图表类型命名。 */
  label?: string;
  /** 可选强制 Y 轴范围；多线路单行布局传入共用跨度、按本行中点居中的范围。省略时只按本线路数据取范围。 */
  range?: SparklineRange | null;
}

/**
 * 多线路每线路一行的平滑折线字图。
 * 纯 SVG，使用保形单调三次曲线（不越过真实采样值）；无值桶断开（断点 = 无样本），悬停仍由外层显示与原柱条一致的
 * `formatHealthBucketTooltip` 文案。样式见 node-card.css 的 `.multi-ping-sparkline*`。
 */
export const MultiPingSparkline = memo(function MultiPingSparkline({
  buckets,
  kind,
  height,
  color,
  hoveredIndex = null,
  onHoverIndex,
  className,
  label,
  range = null,
}: MultiPingSparklineProps) {
  const series = useMemo(() => extractSparklineSeries(buckets, kind), [buckets, kind]);
  const effectiveRange = useMemo(
    () => range ?? computeSparklineRange([series], kind),
    [range, series, kind],
  );
  const samplesId = useId();
  const lastHoverRef = useRef<number | null>(null);
  const count = buckets.length;
  const chartName = label ?? (kind === "latency" ? "延迟折线图" : "丢包折线图");
  const summary = summarizeSparkline(series, kind, chartName);

  const handlePointerMove = (event: PointerEvent<HTMLSpanElement>) => {
    if (!supportsFineHover(event.pointerType)) {
      if (lastHoverRef.current !== null) {
        lastHoverRef.current = null;
        onHoverIndex?.(null);
      }
      return;
    }
    if (count <= 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = (event.clientX - rect.left) / rect.width;
    const next = Math.min(count - 1, Math.max(0, Math.floor(ratio * count)));
    if (next === lastHoverRef.current) return;
    lastHoverRef.current = next;
    onHoverIndex?.(next);
  };

  const handlePointerLeave = () => {
    if (lastHoverRef.current === null) return;
    lastHoverRef.current = null;
    onHoverIndex?.(null);
  };

  const hoveredBucket = hoveredIndex == null ? null : buckets[hoveredIndex];
  const dotY =
    hoveredIndex != null &&
    hoveredBucket &&
    series.active(hoveredIndex)
      ? yForValue(effectiveRange, bucketValue(hoveredBucket, kind) ?? 0)
      : null;
  const empty = series.segments.length === 0;

  return (
    <>
      <span
        className={clsx("multi-ping-sparkline", empty && "is-empty", className)}
        style={{ height, color }}
        role="img"
        aria-label={summary}
        aria-describedby={count > 0 ? samplesId : undefined}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
      >
        {empty ? (
          <span className="multi-ping-sparkline-baseline" />
        ) : (
          <svg
            className="multi-ping-sparkline-svg"
            viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
            preserveAspectRatio="none"
            focusable="false"
          >
            {series.segments.map((segment) => {
              const first = segment[0];
              if (segment.length === 1) {
                // 单点：画一小段水平短线（交给 non-scaling-stroke 保持可见的最小长度）。
                const x = xForIndex(first.index, count);
                const y = yForValue(effectiveRange, first.value);
                return (
                  <line
                    key={`dot-${first.index}`}
                    x1={x - 0.6}
                    x2={x + 0.6}
                    y1={y}
                    y2={y}
                    stroke="currentColor"
                    strokeWidth={1.6}
                    strokeLinecap="round"
                    vectorEffect="non-scaling-stroke"
                  />
                );
              }
              const path = buildSmoothSparklinePath(
                segment.map((point) => ({
                  x: xForIndex(point.index, count),
                  y: yForValue(effectiveRange, point.value),
                })),
              );
              return (
                <path
                  key={`seg-${first.index}`}
                  d={path}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.4}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />
              );
            })}
          </svg>
        )}
        {hoveredIndex != null && dotY != null && (
          <span
            className="multi-ping-sparkline-dot"
            style={{
              left: `${((hoveredIndex + 0.5) / count) * 100}%`,
              top: `${(dotY / VIEW_HEIGHT) * 100}%`,
            }}
          />
        )}
      </span>
      {count > 0 && (
        <span id={samplesId} className="sr-only multi-ping-sparkline-samples">
          {kind === "latency" ? "延迟逐桶样本：" : "丢包逐桶样本："}
          {buckets.map((bucket, index) => (
            <span key={`${bucket.index}-${index}`}>
              {formatHealthBucketTooltip(bucket, kind)}；
            </span>
          ))}
        </span>
      )}
    </>
  );
});
