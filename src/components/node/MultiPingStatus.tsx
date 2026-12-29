import { memo, useCallback, useMemo, useState } from "react";
import { clsx } from "clsx";
import { useMetricColorsVersion } from "@/hooks/useMetricColors";
import { usePreferences } from "@/hooks/usePreferences";
import type { HomepagePingDisplayLine } from "@/types/komari";
import { latencyHeatColor, lossHeatColor } from "@/utils/metricTone";
import type { MultiPingChartStyle } from "@/utils/surfacePresets";
import { HealthBucketTooltip } from "./HealthBucketTooltip";
import { LatencyBars } from "./LatencyBars";
import {
  computeCenteredSparklineRanges,
  extractSparklineSeries,
  MultiPingSparkline,
  type SparklineRange,
} from "./MultiPingSparkline";
import { QualityBars } from "./QualityBars";
import { formatHealthBucketTooltip } from "./pingBucketText";

type MultiPingStatusDensity = "large" | "compact";

function formatShortEmpty(line: HomepagePingDisplayLine): string {
  if (line.isAssigned === false) return "未绑";
  if (line.loadState === "pending") return "...";
  if (line.loadState === "error") return "!";
  return "—";
}

function describeLatency(line: HomepagePingDisplayLine): string {
  if (line.isAssigned === false) return "后台未绑定";
  if (line.loadState === "pending" && line.lastValue == null) return "加载中";
  if (line.loadState === "error" && line.lastValue == null) return "加载失败";
  if (line.lastValue == null) return "无样本";
  return `${Math.round(line.lastValue)}ms`;
}

function describeLoss(line: HomepagePingDisplayLine): string {
  if (line.isAssigned === false) return "后台未绑定";
  if (line.loadState === "pending" && line.loss == null) return "加载中";
  if (line.loadState === "error" && line.loss == null) return "加载失败";
  if (line.loss == null) return "—";
  return `${line.loss.toFixed(1)}%`;
}

const MultiPingLineRow = memo(function MultiPingLineRow({
  line,
  density,
  redrawKey,
  chartStyle,
  latencyRange,
}: {
  line: HomepagePingDisplayLine;
  density: MultiPingStatusDensity;
  redrawKey: string;
  chartStyle: MultiPingChartStyle;
  latencyRange: SparklineRange | null;
}) {
  const [hoveredLatencyIndex, setHoveredLatencyIndex] = useState<number | null>(null);
  const [hoveredLossIndex, setHoveredLossIndex] = useState<number | null>(null);

  const onLatencyHover = useCallback((index: number | null) => {
    setHoveredLatencyIndex(index);
    if (index != null) setHoveredLossIndex(null);
  }, []);

  const onLossHover = useCallback((index: number | null) => {
    setHoveredLossIndex(index);
    if (index != null) setHoveredLatencyIndex(null);
  }, []);

  const isUnassigned = line.isAssigned === false;
  const chartHeight = density === "compact" ? 10 : 11;
  const sparklineHeight = density === "compact" ? 18 : 22;
  const useSparkline = chartStyle === "sparkline";
  const emptyShort = formatShortEmpty(line);
  const latencyColor =
    line.lastValue != null
      ? latencyHeatColor(line.lastValue)
      : "var(--text-tertiary)";
  const lossColor =
    line.loss != null ? lossHeatColor(line.loss) : "var(--text-tertiary)";

  const hoveredLatencyBucket =
    hoveredLatencyIndex == null ? null : (line.buckets[hoveredLatencyIndex] ?? null);
  const hoveredLossBucket =
    hoveredLossIndex == null ? null : (line.buckets[hoveredLossIndex] ?? null);
  const latencyTooltip = hoveredLatencyBucket
    ? formatHealthBucketTooltip(hoveredLatencyBucket, "latency")
    : null;
  const lossTooltip = hoveredLossBucket
    ? formatHealthBucketTooltip(hoveredLossBucket, "loss")
    : null;
  const staleError =
    line.loadState === "error" && (line.lastValue != null || line.loss != null);
  const rowTitle = isUnassigned
    ? `${line.taskName} · 后台未绑定该服务器`
    : `${line.taskName} · 延迟 ${describeLatency(line)} · 丢包 ${describeLoss(line)}${
        staleError ? " · 刷新失败，显示上次数据" : ""
      }`;
  const latencyValue =
    line.lastValue != null ? (
      <>
        {Math.round(line.lastValue)}
        <small>ms</small>
      </>
    ) : (
      <span className="multi-ping-empty">{emptyShort}</span>
    );
  const lossValue =
    line.loss != null ? (
      <>
        {line.loss >= 10 ? Math.round(line.loss) : line.loss.toFixed(1)}
        <small>%</small>
      </>
    ) : (
      <span className="multi-ping-empty">{emptyShort}</span>
    );

  return (
    <div
      className={clsx(
        "multi-ping-row",
        useSparkline && "is-sparkline",
        isUnassigned && "is-unassigned",
      )}
      data-load-state={line.loadState ?? "ready"}
      data-assigned={isUnassigned ? "false" : "true"}
      title={rowTitle}
    >
      {useSparkline ? (
        <>
          <span className="multi-ping-line">
            <span
              className="multi-ping-dot"
              aria-hidden="true"
              style={{ backgroundColor: latencyColor }}
            />
            <span className="multi-ping-name">{line.taskName}</span>
            <strong
              className="multi-ping-value is-latency tabular"
              style={{ color: latencyColor }}
            >
              {latencyValue}
            </strong>
          </span>
          <span className="multi-ping-buckets is-latency">
            <MultiPingSparkline
              buckets={line.buckets}
              kind="latency"
              label={`${line.taskName}延迟趋势`}
              height={sparklineHeight}
              color={latencyColor}
              range={latencyRange}
              hoveredIndex={hoveredLatencyIndex}
              onHoverIndex={onLatencyHover}
            />
            <HealthBucketTooltip
              text={latencyTooltip}
              index={hoveredLatencyIndex}
              count={line.buckets.length}
            />
          </span>
          <span className="multi-ping-loss">
            <span className="multi-ping-loss-label">丢包</span>
            <strong
              className="multi-ping-value is-loss tabular"
              style={{ color: lossColor }}
            >
              {lossValue}
            </strong>
          </span>
        </>
      ) : (
        <>
          <div className="multi-ping-col is-latency">
            <div className="multi-ping-col-head">
              <span className="multi-ping-name">{line.taskName}</span>
              <strong
                className="multi-ping-value is-latency tabular"
                style={{ color: latencyColor }}
              >
                {latencyValue}
              </strong>
            </div>
            <span className="multi-ping-buckets">
              <LatencyBars
                buckets={line.buckets}
                redrawKey={redrawKey}
                height={chartHeight}
                onHoverIndex={onLatencyHover}
              />
              <HealthBucketTooltip
                text={latencyTooltip}
                index={hoveredLatencyIndex}
                count={line.buckets.length}
              />
            </span>
          </div>

          <div className="multi-ping-col is-loss">
            <div className="multi-ping-col-head is-loss">
              <strong
                className="multi-ping-value is-loss tabular"
                style={{ color: lossColor }}
              >
                {lossValue}
              </strong>
            </div>
            <span className="multi-ping-buckets">
              <QualityBars
                buckets={line.buckets}
                redrawKey={redrawKey}
                height={chartHeight}
                onHoverIndex={onLossHover}
              />
              <HealthBucketTooltip
                text={lossTooltip}
                index={hoveredLossIndex}
                count={line.buckets.length}
              />
            </span>
          </div>
        </>
      )}
    </div>
  );
});

/**
 * 多线路延迟与丢包：柱条样式保留「上字下条、左右等分」双柱条布局；
 * 折线样式采用参考图的单行内联布局（圆点 + 线路名 + 延迟值 + 延迟折线 + 丢包标签与数值）。
 */
export const MultiPingStatus = memo(function MultiPingStatus({
  lines,
  density,
  className,
  chartStyle = "bars",
}: {
  lines: HomepagePingDisplayLine[];
  density: MultiPingStatusDensity;
  className?: string;
  chartStyle?: MultiPingChartStyle;
}) {
  const { resolvedAppearance } = usePreferences();
  const colorsVersion = useMetricColorsVersion();
  const redrawKey = `${resolvedAppearance}:${colorsVersion}`;
  // 同一张卡片内各线路共用延迟的垂直跨度（相同毫秒差对应相同像素高度），但每行以自身
  // 数据中点为垂直中心；不能直接套用全局绝对范围，否则高/低延迟线路会在各自行内上下漂移。
  const latencyRanges = useMemo(
    () =>
      computeCenteredSparklineRanges(
        lines.map((line) => extractSparklineSeries(line.buckets, "latency")),
        "latency",
      ),
    [lines],
  );
  if (lines.length === 0) return null;

  return (
    <div
      className={clsx(
        "multi-ping-status",
        `is-${density}`,
        chartStyle === "sparkline" && "is-sparkline",
        className,
      )}
      role="group"
      aria-label="多线路延迟与丢包"
    >
      <div className="multi-ping-rows">
        {lines.map((line, index) => (
          <MultiPingLineRow
            key={line.taskId}
            line={line}
            density={density}
            redrawKey={redrawKey}
            chartStyle={chartStyle}
            latencyRange={latencyRanges[index] ?? null}
          />
        ))}
      </div>
    </div>
  );
});
