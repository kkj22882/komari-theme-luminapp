import { memo, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQueries } from "@tanstack/react-query";
import UplotReact from "uplot-react";
import type uPlot from "uplot";
import {
  Check,
  ChevronLeft,
  Copy,
  GitCompareArrows,
  Search,
  Star,
} from "lucide-react";
import "uplot/dist/uPlot.min.css";
import { clsx } from "clsx";
import { Flag } from "@/components/ui/Flag";
import { Spinner } from "@/components/ui/Spinner";
import { InstancePanel } from "@/components/instance/InstancePanel";
import { ChartTooltip } from "@/components/instance/ChartParts";
import {
  buildChartTooltipHooks,
  colorForSeries,
  createTimeAxisFormatter,
  getAxisColors,
  useResponsiveChartSize,
  type ChartTooltipState,
} from "@/components/instance/chartShared";
import { useAuth } from "@/hooks/useAuth";
import { useAllNodeMeta, useNodeOnlineSummaries } from "@/hooks/useNode";
import { useHiddenNodeUuids } from "@/hooks/useVisibleNodes";
import { useNodeFavorites } from "@/hooks/useNodeFavorites";
import { usePreferences } from "@/hooks/usePreferences";
import { useThemeSettings } from "@/hooks/useThemeSettings";
import { getLoadRecords, getPingRecords } from "@/services/api";
import { matchesNodeSearchQuery } from "@/utils/nodeSearch";
import {
  alignComparisonSeries,
  COMPARISON_METRICS,
  COMPARISON_TIME_RANGES,
  extractLoadMetricPoints,
  extractPingMetricPoints,
  formatComparisonValue,
  getComparisonMetricSpec,
  summarizeComparisonPoints,
  type ComparisonMetricKey,
} from "@/utils/vpsCompare";

const MAX_COMPARE_NODES = 8;

function buildCompareSearchParams(
  nodes: readonly string[],
  metric: ComparisonMetricKey,
  rangeHours: number,
  taskId: number | null,
): URLSearchParams {
  const next = new URLSearchParams();
  if (nodes.length > 0) next.set("nodes", nodes.join(","));
  next.set("metric", metric);
  next.set("hours", String(rangeHours));
  if (taskId && taskId > 0) next.set("task", String(taskId));
  return next;
}

interface CompareSeriesChartMeta {
  uuid: string;
  name: string;
  color: string;
}

/**
 * 独立记忆化的图表画布：自持 tooltip 状态，鼠标在曲线上滑动时只更新浮层，
 * 父页面不重渲、uPlot options 不重建、数据不重新对齐。
 */
const CompareChartCanvas = memo(function CompareChartCanvas({
  aligned,
  series,
  chartKey,
  hours,
  isDark,
  metricKey,
  axisKind,
}: {
  aligned: uPlot.AlignedData;
  series: readonly CompareSeriesChartMeta[];
  chartKey: string;
  hours: number;
  isDark: boolean;
  metricKey: ComparisonMetricKey;
  axisKind: "percent" | "network" | "latency" | "count" | "load";
}) {
  const { w, h, ref: chartSizeRef } = useResponsiveChartSize("wide");
  const chartRef = useRef<uPlot.AlignedData>([[]]);
  chartRef.current = aligned;
  const [tooltip, setTooltip] = useState<ChartTooltipState>({
    show: false,
    left: 0,
    top: 0,
    rows: [],
    time: "",
  });

  const options = useMemo<uPlot.Options | null>(() => {
    if (w <= 0 || series.length === 0 || aligned[0].length === 0) return null;
    const axisColors = getAxisColors(isDark);
    const axisValues = createTimeAxisFormatter(hours);
    const tooltipHooks = buildChartTooltipHooks({
      dataRef: chartRef,
      rangeHours: hours,
      estimatedWidth: 210,
      setTooltip,
      buildRows: (idx) =>
        series.map((item, seriesIndex) => {
          const raw = chartRef.current[seriesIndex + 1]?.[idx];
          return {
            label: item.name,
            color: item.color,
            value:
              typeof raw === "number" && Number.isFinite(raw)
                ? formatComparisonValue(metricKey, raw)
                : "—",
          };
        }),
    });

    return {
      width: w,
      height: h,
      cursor: { drag: { x: false, y: false }, points: { size: 6 } },
      legend: { show: false },
      scales: {
        x: { time: true },
        y: {
          auto: true,
          range: (_, min, max) => {
            if (axisKind === "percent") {
              return [0, Math.max(10, Math.min(100, Math.ceil(max * 1.1)))];
            }
            return [Math.max(0, min * 0.9), Math.max(1, max * 1.1)];
          },
        },
      },
      axes: [
        {
          stroke: axisColors.text,
          grid: { stroke: axisColors.grid, width: 1 },
          ticks: { stroke: axisColors.grid, width: 1 },
          values: axisValues,
          font: "11px Inter, system-ui, sans-serif",
        },
        {
          stroke: axisColors.text,
          grid: { stroke: axisColors.grid, width: 1 },
          ticks: { show: false },
          size: axisKind === "network" ? 72 : 52,
          values: (_u, splits) =>
            splits.map((s) => (s == null ? "" : formatComparisonValue(metricKey, s))),
          font: "11px Inter, system-ui, sans-serif",
        },
      ],
      series: [
        {},
        ...series.map((item) => ({
          label: item.name,
          stroke: item.color,
          width: 2,
          spanGaps: true,
          points: { show: false },
        })),
      ],
      hooks: {
        init: [tooltipHooks.onInit],
        destroy: [tooltipHooks.onDestroy],
        setCursor: [tooltipHooks.onSetCursor],
      },
    };
  }, [aligned, axisKind, h, hours, isDark, metricKey, series, w]);

  const hasChartData = aligned[0].length > 0;

  return (
    <div ref={chartSizeRef} className="instance-uplot-wrap is-large">
      {options && hasChartData ? (
        <>
          <UplotReact key={chartKey} options={options} data={aligned} />
          <ChartTooltip tooltip={tooltip} />
        </>
      ) : (
        <div className="instance-empty">所选时间范围与指标暂无可绘制的历史样本</div>
      )}
    </div>
  );
});

function parseNodesParam(raw: string | null): string[] {
  if (!raw) return [];
  return [...new Set(raw.split(",").map((s) => s.trim()).filter(Boolean))].slice(
    0,
    MAX_COMPARE_NODES,
  );
}

export function Compare() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { data: me } = useAuth();
  const allMeta = useAllNodeMeta();
  const onlineSummaries = useNodeOnlineSummaries();
  const hiddenUuids = useHiddenNodeUuids();
  const { favorites } = useNodeFavorites();
  const { resolvedAppearance } = usePreferences();
  const { displayTimeZone } = useThemeSettings();
  const isDark = resolvedAppearance === "dark";

  const onlineMap = useMemo(
    () => new Map(onlineSummaries.map((item) => [item.uuid, item.online])),
    [onlineSummaries],
  );

  const visibleNodes = useMemo(
    () =>
      allMeta.filter(
        (node) =>
          (me?.logged_in === true || !node.hidden) && !hiddenUuids.has(node.uuid),
      ),
    [allMeta, hiddenUuids, me?.logged_in],
  );

  const visibleUuidSet = useMemo(
    () => new Set(visibleNodes.map((n) => n.uuid)),
    [visibleNodes],
  );

  const [selectedUuids, setSelectedUuids] = useState<string[]>(() =>
    parseNodesParam(searchParams.get("nodes")),
  );
  const [metricKey, setMetricKey] = useState<ComparisonMetricKey>(
    () => getComparisonMetricSpec(searchParams.get("metric")).key,
  );
  const [hours, setHours] = useState<number>(() => {
    const raw = Number(searchParams.get("hours"));
    return COMPARISON_TIME_RANGES.some((item) => item.hours === raw) ? raw : 4;
  });
  const [selectedPingTaskId, setSelectedPingTaskId] = useState<number | null>(() => {
    const raw = Number(searchParams.get("task"));
    return Number.isInteger(raw) && raw > 0 ? raw : null;
  });
  const [nodeFilter, setNodeFilter] = useState("");
  const [copiedLink, setCopiedLink] = useState(false);

  const activeUuids = useMemo(() => {
    const valid = selectedUuids.filter((uuid) => visibleUuidSet.has(uuid));
    if (valid.length > 0) return valid;
    // 默认自动勾选前 2 台在线节点，打开页面立刻有图可看
    const onlineDefaults = visibleNodes
      .filter((node) => onlineMap.get(node.uuid) === true)
      .slice(0, 2)
      .map((node) => node.uuid);
    return onlineDefaults.length >= 2
      ? onlineDefaults
      : visibleNodes.slice(0, 2).map((node) => node.uuid);
  }, [onlineMap, selectedUuids, visibleNodes, visibleUuidSet]);

  const metricSpec = getComparisonMetricSpec(metricKey);

  const syncUrl = (
    nextNodes: string[],
    nextMetric: ComparisonMetricKey,
    nextHours: number,
    nextTaskId: number | null,
  ) => {
    setSearchParams(
      buildCompareSearchParams(nextNodes, nextMetric, nextHours, nextTaskId),
      { replace: true },
    );
  };

  const toggleNode = (uuid: string) => {
    const base = activeUuids;
    const exists = base.includes(uuid);
    if (!exists && base.length >= MAX_COMPARE_NODES) return;
    const next = exists ? base.filter((id) => id !== uuid) : [...base, uuid];
    setSelectedUuids(next);
    syncUrl(next, metricKey, hours, selectedPingTaskId);
  };

  const selectFavorites = () => {
    const next = favorites
      .filter((uuid) => visibleUuidSet.has(uuid))
      .slice(0, MAX_COMPARE_NODES);
    if (next.length === 0) return;
    setSelectedUuids(next);
    syncUrl(next, metricKey, hours, selectedPingTaskId);
  };

  const selectTopOnline = () => {
    const next = visibleNodes
      .filter((node) => onlineMap.get(node.uuid) === true)
      .slice(0, 4)
      .map((node) => node.uuid);
    if (next.length === 0) return;
    setSelectedUuids(next);
    syncUrl(next, metricKey, hours, selectedPingTaskId);
  };

  const handleCopyShareUrl = async () => {
    try {
      // 首次进入时节点是自动选出的，不一定写回了地址栏；分享必须显式带上当前选择。
      const shareUrl = new URL(window.location.href);
      shareUrl.search = buildCompareSearchParams(
        activeUuids,
        metricKey,
        hours,
        effectivePingTaskId,
      ).toString();
      await navigator.clipboard.writeText(shareUrl.toString());
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // 忽略剪贴板受限
    }
  };

  const loadQueries = useQueries({
    queries:
      metricSpec.source === "load"
        ? activeUuids.map((uuid) => ({
            queryKey: ["records", "load", uuid, hours],
            queryFn: ({ signal }: { signal: AbortSignal }) =>
              getLoadRecords(uuid, hours, { signal }),
            staleTime: 300_000,
            refetchOnWindowFocus: false,
            enabled: activeUuids.length >= 2,
          }))
        : [],
  });

  const pingQueries = useQueries({
    queries:
      metricSpec.source === "ping"
        ? activeUuids.map((uuid) => ({
            queryKey: ["records", "ping", uuid, hours],
            queryFn: ({ signal }: { signal: AbortSignal }) =>
              getPingRecords(uuid, hours, { signal }),
            staleTime: 300_000,
            refetchOnWindowFocus: false,
            enabled: activeUuids.length >= 2,
          }))
        : [],
  });

  const anyLoading =
    metricSpec.source === "load"
      ? loadQueries.some((q) => q.isLoading)
      : pingQueries.some((q) => q.isLoading);

  // 用 dataUpdatedAt 签名代替 useQueries 每次返回的新数组引用，避免搜索/UI 状态变动时重复对齐整张图表
  const activeQueries = metricSpec.source === "load" ? loadQueries : pingQueries;
  const failedQueries = activeQueries.filter((query) => query.isError);
  const hasQueryError = failedQueries.length > 0;
  const allQueriesFailed =
    activeQueries.length > 0 && failedQueries.length === activeQueries.length;
  const queryByUuid = new Map(
    activeUuids.map((uuid, index) => [uuid, activeQueries[index]] as const),
  );
  const queriesSignature = activeQueries
    .map((q) => `${q.status}:${q.dataUpdatedAt}`)
    .join("|");
  const loadQueriesRef = useRef(loadQueries);
  loadQueriesRef.current = loadQueries;
  const pingQueriesRef = useRef(pingQueries);
  pingQueriesRef.current = pingQueries;

  const availablePingTasks = useMemo(() => {
    if (metricSpec.source !== "ping") return [];
    const byId = new Map<number, { id: number; name: string; count: number }>();
    for (const query of pingQueriesRef.current) {
      for (const task of query.data?.tasks ?? []) {
        const current = byId.get(task.id);
        if (current) {
          current.count += 1;
        } else {
          byId.set(task.id, {
            id: task.id,
            name: task.name || `线路 #${task.id}`,
            count: 1,
          });
        }
      }
    }
    return [...byId.values()].sort((a, b) => b.count - a.count || a.id - b.id);
    // queriesSignature 精确覆盖了 pingQueries 全部有效数据更新
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [metricSpec.source, queriesSignature]);

  const effectivePingTaskId = useMemo(() => {
    if (metricSpec.source !== "ping") return null;
    if (
      selectedPingTaskId != null &&
      availablePingTasks.some((t) => t.id === selectedPingTaskId)
    ) {
      return selectedPingTaskId;
    }
    return null;
  }, [availablePingTasks, metricSpec.source, selectedPingTaskId]);

  const metaByUuid = useMemo(
    () => new Map(visibleNodes.map((n) => [n.uuid, n])),
    [visibleNodes],
  );

  const seriesModels = useMemo(() => {
    return activeUuids.map((uuid, index) => {
      const node = metaByUuid.get(uuid);
      const name = node?.name || uuid;
      const color = colorForSeries(index, activeUuids.length);
      const points =
        metricSpec.source === "load"
          ? extractLoadMetricPoints(loadQueriesRef.current[index]?.data?.records ?? [], metricKey)
          : extractPingMetricPoints(
              pingQueriesRef.current[index]?.data?.records ?? [],
              metricKey === "ping_loss" ? "ping_loss" : "ping_latency",
              effectivePingTaskId,
            );
      const stats = summarizeComparisonPoints(points);
      return {
        uuid,
        name,
        region: node?.region ?? "",
        color,
        points,
        stats,
      };
    });
    // queriesSignature 精确覆盖了 query 数据的真实变更
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeUuids, effectivePingTaskId, metaByUuid, metricKey, metricSpec.source, queriesSignature]);

  const { aligned } = useMemo(
    () => alignComparisonSeries(seriesModels, 160),
    [seriesModels],
  );

  const chartSeriesMeta = useMemo<CompareSeriesChartMeta[]>(
    () => seriesModels.map(({ uuid, name, color }) => ({ uuid, name, color })),
    [seriesModels],
  );

  const filteredSelectorNodes = useMemo(
    () =>
      visibleNodes.filter((node) => matchesNodeSearchQuery(node, nodeFilter)),
    [nodeFilter, visibleNodes],
  );

  const hasChartData = aligned[0].length > 0;

  return (
    <div className="flex flex-col gap-5 py-2">
      <div className="instance-page-topbar">
        <Link to="/" className="instance-page-back">
          <ChevronLeft size={14} />
          返回首页
        </Link>
        <div className="instance-page-actions">
          <button
            type="button"
            onClick={() => void handleCopyShareUrl()}
            className="instance-page-action"
            title="复制当前多机对比链接"
          >
            {copiedLink ? <Check size={14} /> : <Copy size={14} />}
            <span>{copiedLink ? "已复制链接" : "分享对比"}</span>
          </button>
        </div>
      </div>

      <InstancePanel
        title="多 VPS 横向对比"
        description={`已选 ${activeUuids.length} / ${MAX_COMPARE_NODES} 台节点 · 时区：${displayTimeZone === "system" ? "跟随浏览器" : displayTimeZone}`}
        aside={<GitCompareArrows size={16} />}
      >
        <div className="flex flex-col gap-4">
          {/* 节点选择器 */}
          <div className="compare-selector-toolbar">
            <div className="home-search-input-wrap max-w-xs">
              <Search size={13} className="home-search-icon" aria-hidden />
              <input
                type="search"
                value={nodeFilter}
                onChange={(event) => setNodeFilter(event.target.value)}
                placeholder="筛选要对比的节点…"
                className="home-search-input"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {favorites.length > 0 && (
                <button
                  type="button"
                  onClick={selectFavorites}
                  className="home-search-pill"
                >
                  <Star size={12} />
                  <span>导入收藏 ({favorites.length})</span>
                </button>
              )}
              <button
                type="button"
                onClick={selectTopOnline}
                className="home-search-pill"
              >
                前 4 台在线
              </button>
            </div>
          </div>

          <div className="compare-node-chips">
            {filteredSelectorNodes.map((node) => {
              const selectedIndex = activeUuids.indexOf(node.uuid);
              const selected = selectedIndex >= 0;
              const disabled = !selected && activeUuids.length >= MAX_COMPARE_NODES;
              const color = selected
                ? colorForSeries(selectedIndex, activeUuids.length)
                : undefined;
              return (
                <button
                  key={node.uuid}
                  type="button"
                  disabled={disabled}
                  aria-pressed={selected}
                  onClick={() => toggleNode(node.uuid)}
                  className={clsx("compare-node-chip", selected && "is-selected")}
                  style={selected ? { borderColor: color } : undefined}
                >
                  {selected && (
                    <span
                      className="compare-node-dot"
                      style={{ background: color }}
                      aria-hidden
                    />
                  )}
                  <Flag region={node.region} size={13} />
                  <span className="truncate max-w-[140px]">{node.name || node.uuid}</span>
                </button>
              );
            })}
          </div>

          {/* 指标、时间范围与线路选择 */}
          <div className="compare-controls-row">
            <div className="instance-segmented is-scrollable" role="group" aria-label="对比指标">
              {COMPARISON_METRICS.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  data-active={metricKey === item.key ? "true" : "false"}
                  aria-pressed={metricKey === item.key}
                  onClick={() => {
                    setMetricKey(item.key);
                    syncUrl(activeUuids, item.key, hours, selectedPingTaskId);
                  }}
                >
                  {item.shortLabel}
                </button>
              ))}
            </div>

            <div className="instance-segmented" role="group" aria-label="对比时间范围">
              {COMPARISON_TIME_RANGES.map((item) => (
                <button
                  key={item.hours}
                  type="button"
                  data-active={hours === item.hours ? "true" : "false"}
                  aria-pressed={hours === item.hours}
                  onClick={() => {
                    setHours(item.hours);
                    syncUrl(activeUuids, metricKey, item.hours, selectedPingTaskId);
                  }}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {metricSpec.source === "ping" && availablePingTasks.length > 0 && (
              <select
                aria-label="选择对比的 Ping 线路"
                value={effectivePingTaskId ?? ""}
                onChange={(event) => {
                  const val = event.target.value ? Number(event.target.value) : null;
                  setSelectedPingTaskId(val);
                  syncUrl(activeUuids, metricKey, hours, val);
                }}
                className="compare-ping-select"
              >
                <option value="">全部线路均值</option>
                {availablePingTasks.map((task) => (
                  <option key={task.id} value={task.id}>
                    {task.name}（{task.count} 台共有）
                  </option>
                ))}
              </select>
            )}
          </div>

          {activeUuids.length >= 2 && hasQueryError && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] px-3 py-2 text-[12px] text-[var(--status-error)]"
            >
              <span>
                {allQueriesFailed
                  ? "对比数据加载失败，请检查网络或登录状态后重试。"
                  : `${failedQueries.length} 台节点的数据加载失败，其余节点仍可对比。`}
              </span>
              <button
                type="button"
                className="home-search-pill"
                onClick={() => {
                  void Promise.all(failedQueries.map((query) => query.refetch()));
                }}
              >
                重试
              </button>
            </div>
          )}

          {/* 对比曲线图 */}
          {activeUuids.length < 2 ? (
            <div className="instance-empty">请至少选择 2 台 VPS 开始横向对比</div>
          ) : allQueriesFailed && !hasChartData ? (
            <div className="instance-empty" role="status">
              对比数据加载失败，请点击上方“重试”。
            </div>
          ) : anyLoading && !hasChartData ? (
            <div className="flex h-[280px] items-center justify-center">
              <Spinner size={24} label="正在加载对比数据" />
            </div>
          ) : (
            <CompareChartCanvas
              aligned={aligned}
              series={chartSeriesMeta}
              chartKey={`${activeUuids.join(",")}-${metricKey}-${hours}-${effectivePingTaskId ?? "all"}`}
              hours={hours}
              isDark={isDark}
              metricKey={metricKey}
              axisKind={metricSpec.axisKind}
            />
          )}

          {/* 统计对比汇总表 */}
          {activeUuids.length >= 2 && (
            <div className="compare-table-wrap">
              <table className="compare-table tabular">
                <thead>
                  <tr>
                    <th>节点</th>
                    <th>最新</th>
                    <th>均值</th>
                    <th>P95</th>
                    <th>最小 / 最大</th>
                    <th>样本数</th>
                  </tr>
                </thead>
                <tbody>
                  {seriesModels.map((item) => {
                    const queryFailed = queryByUuid.get(item.uuid)?.isError === true;
                    return (
                    <tr key={item.uuid}>
                      <td>
                        <Link
                          to={`/instance/${encodeURIComponent(item.uuid)}`}
                          className="compare-table-node"
                        >
                          <span
                            className="compare-node-dot"
                            style={{ background: item.color }}
                            aria-hidden
                          />
                          <Flag region={item.region} size={13} />
                          <span>{item.name}</span>
                          {queryFailed && (
                            <span
                              className="text-[10px] text-[var(--status-error)]"
                              title="该节点的历史数据加载失败"
                            >
                              加载失败
                            </span>
                          )}
                        </Link>
                      </td>
                      <td>{formatComparisonValue(metricKey, item.stats.latest)}</td>
                      <td>{formatComparisonValue(metricKey, item.stats.avg)}</td>
                      <td>{formatComparisonValue(metricKey, item.stats.p95)}</td>
                      <td>
                        {formatComparisonValue(metricKey, item.stats.min)} /{" "}
                        {formatComparisonValue(metricKey, item.stats.max)}
                      </td>
                      <td>{item.stats.samples}</td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </InstancePanel>
    </div>
  );
}
