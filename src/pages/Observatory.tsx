import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQueries } from "@tanstack/react-query";
import { Activity, Bell, ChevronLeft, Clock3, Search } from "lucide-react";
import { clsx } from "clsx";
import { Flag } from "@/components/ui/Flag";
import { Spinner } from "@/components/ui/Spinner";
import { InstancePanel } from "@/components/instance/InstancePanel";
import { useMinuteClock } from "@/hooks/useClock";
import { useAlertEvents } from "@/hooks/useAlertEvents";
import { useNodeOnlineSummaries, useNodeStoreStatus } from "@/hooks/useNode";
import { useVisibleNodes } from "@/hooks/useVisibleNodes";
import { getPingRecords } from "@/services/api";
import { latencyHeatColor } from "@/utils/metricTone";
import {
  buildAvailabilityBands,
  buildObservatoryMatrix,
  DEFAULT_OBSERVATORY_HOURS,
  filterObservatoryRows,
  OBSERVATORY_BAND_COUNT,
  OBSERVATORY_EVENT_LIMIT,
  OBSERVATORY_EVENT_MIN_DURATION_MS,
  OBSERVATORY_HIGH_LATENCY_MS,
  OBSERVATORY_TIME_RANGES,
  selectRecentEvents,
  summarizeObservatory,
  type AvailabilityBand,
  type ObservatoryCell,
  type ObservatoryHours,
  type ObservatoryRow,
  type ObservatorySort,
} from "@/utils/observatory";

const UPDATED_TIME_FORMATTER = new Intl.DateTimeFormat("zh-CN", {
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const BAND_TIME_FORMATTER = new Intl.DateTimeFormat("zh-CN", {
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const BAND_LEVEL_LABELS: Record<AvailabilityBand["level"], string> = {
  healthy: "正常",
  wobbly: "波动",
  down: "异常",
  nodata: "无数据",
};

const BAND_LEVEL_ORDER: AvailabilityBand["level"][] = [
  "healthy",
  "wobbly",
  "down",
  "nodata",
];

function formatLatencyMs(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return "—";
  if (value < 10) return `${value.toFixed(1)} ms`;
  return `${Math.round(value).toLocaleString("zh-CN")} ms`;
}

function formatPercentValue(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${value.toFixed(1).replace(/\.0$/, "")}%`;
}

function formatLossPercent(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0%";
  if (value < 0.1) return "<0.1%";
  return `${value.toFixed(1).replace(/\.0$/, "")}%`;
}

function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  if (totalSeconds < 60) return `${totalSeconds} 秒`;
  const totalMinutes = Math.floor(totalSeconds / 60);
  if (totalMinutes < 60) return `${totalMinutes} 分钟`;
  const totalHours = Math.floor(totalMinutes / 60);
  if (totalHours < 24) {
    const minutes = totalMinutes % 60;
    return minutes > 0 ? `${totalHours} 小时 ${minutes} 分` : `${totalHours} 小时`;
  }
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  return hours > 0 ? `${days} 天 ${hours} 小时` : `${days} 天`;
}

function formatBandWidth(hours: number): string {
  const totalMinutes = Math.max(1, Math.round((hours * 60) / OBSERVATORY_BAND_COUNT));
  if (totalMinutes < 60) return `${totalMinutes} 分钟`;
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return m > 0 ? `${h} 小时 ${m} 分` : `${h} 小时`;
}

function formatUpdatedTime(timeMs: number | null): string {
  if (timeMs == null || !Number.isFinite(timeMs)) return "暂无样本";
  return UPDATED_TIME_FORMATTER.format(timeMs);
}

function formatEventTime(timeMs: number): string {
  if (!Number.isFinite(timeMs)) return "—";
  return UPDATED_TIME_FORMATTER.format(timeMs);
}

function describeBand(band: AvailabilityBand): string {
  const range = `${BAND_TIME_FORMATTER.format(band.start)}–${BAND_TIME_FORMATTER.format(band.end)}`;
  if (band.availability == null) return `${range} · 无数据`;
  return `${range} · ${BAND_LEVEL_LABELS[band.level]} · 可用率 ${formatPercentValue(band.availability)} · ${band.samples} 个样本`;
}

function describeAvailability(bands: readonly AvailabilityBand[]): string {
  const counts: Record<AvailabilityBand["level"], number> = {
    healthy: 0,
    wobbly: 0,
    down: 0,
    nodata: 0,
  };
  for (const band of bands) counts[band.level] += 1;
  return BAND_LEVEL_ORDER.map(
    (level) => `${BAND_LEVEL_LABELS[level]} ${counts[level]} 格`,
  ).join("，");
}

function onlineStateLabel(online: boolean | null): string {
  if (online === true) return "在线";
  if (online === false) return "离线";
  return "状态未知";
}

function onlineDotClass(online: boolean | null): string {
  if (online === true) return "is-online";
  if (online === false) return "is-offline";
  return "is-unknown";
}

function ObservatoryCellView({
  cell,
  taskName,
  pending,
  failed,
}: {
  cell: ObservatoryCell | undefined;
  taskName: string;
  pending: boolean;
  failed: boolean;
}) {
  if (pending) {
    return (
      <td className="observatory-cell">
        <span
          className="observatory-cell-value observatory-cell-loading"
          role="status"
          aria-label={`${taskName}：加载中`}
        >
          <span className="observatory-skeleton-line" aria-hidden />
        </span>
      </td>
    );
  }
  if (failed) {
    return (
      <td className="observatory-cell">
        <span
          className="observatory-cell-value is-empty"
          title={`${taskName}：Ping 数据加载失败`}
          aria-label={`${taskName}：加载失败`}
        >
          —
        </span>
      </td>
    );
  }
  if (!cell || cell.samples <= 0) {
    return (
      <td className="observatory-cell">
        <span
          className="observatory-cell-value is-empty"
          title={`${taskName}：该时间范围内没有样本`}
          aria-label={`${taskName}：无样本`}
        >
          —
        </span>
      </td>
    );
  }
  const isDown = cell.latestMs == null;
  const hasLoss = cell.lossPercent != null && cell.lossPercent > 0;
  const averageText =
    cell.averageMs == null ? "无有效样本" : `平均 ${formatLatencyMs(cell.averageMs)}`;
  const lossText = ` · 丢包 ${formatLossPercent(cell.lossPercent ?? 0)}`;
  const label = `${taskName}：${isDown ? "最新样本丢失" : `最新延迟 ${formatLatencyMs(cell.latestMs)}`} · ${averageText}${lossText}`;
  return (
    <td className="observatory-cell" title={label} aria-label={label}>
      <span className="observatory-cell-value">
        <span
          className={clsx("observatory-cell-main", isDown && "is-down")}
          style={isDown ? undefined : { color: latencyHeatColor(cell.latestMs) }}
        >
          {isDown ? "丢失" : formatLatencyMs(cell.latestMs)}
        </span>
        {hasLoss && (
          <span className="observatory-cell-sub">丢 {formatLossPercent(cell.lossPercent ?? 0)}</span>
        )}
      </span>
    </td>
  );
}

function MatrixSkeleton() {
  return (
    <div
      className="observatory-matrix-skeleton"
      role="status"
      aria-busy="true"
      aria-label="正在加载延迟矩阵"
    >
      {Array.from({ length: 4 }, (_, rowIndex) => (
        <div key={rowIndex} className="observatory-matrix-skeleton-row">
          <span className="observatory-skeleton-line is-node" aria-hidden />
          {Array.from({ length: 5 }, (__, cellIndex) => (
            <span key={cellIndex} className="observatory-skeleton-line is-cell" aria-hidden />
          ))}
        </div>
      ))}
    </div>
  );
}

export function Observatory() {
  const visibleNodes = useVisibleNodes();
  const onlineSummaries = useNodeOnlineSummaries();
  const { hydrated: storeHydrated, nodeInfoError } = useNodeStoreStatus();
  const alertEvents = useAlertEvents();
  const nowMs = useMinuteClock();

  const [hours, setHours] = useState<ObservatoryHours>(DEFAULT_OBSERVATORY_HOURS);
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("all");
  const [onlyAnomalies, setOnlyAnomalies] = useState(false);
  const [sort, setSort] = useState<ObservatorySort>("latency");

  const onlineMap = useMemo(
    () => new Map(onlineSummaries.map((item) => [item.uuid, item.online] as const)),
    [onlineSummaries],
  );

  // 只对当前可见节点发起查询；每个节点一条只读查询，staleTime 60s，不设轮询。
  const pingQueries = useQueries({
    queries: visibleNodes.map((node) => ({
      queryKey: ["records", "ping", node.uuid, hours] as const,
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        getPingRecords(node.uuid, hours, { signal }),
      staleTime: 60_000,
      refetchOnWindowFocus: false,
    })),
  });

  const matrix = useMemo(
    () =>
      buildObservatoryMatrix(
        visibleNodes.map((node, index) => {
          const result = pingQueries[index];
          return {
            uuid: node.uuid,
            name: node.name,
            group: node.group,
            region: node.region,
            online: onlineMap.get(node.uuid) ?? null,
            error: result?.isError === true,
            records: result?.data?.records ?? [],
            tasks: result?.data?.tasks ?? [],
          };
        }),
      ),
    [visibleNodes, pingQueries, onlineMap],
  );

  const pendingUuids = useMemo(() => {
    const set = new Set<string>();
    visibleNodes.forEach((node, index) => {
      if (pingQueries[index]?.isPending) set.add(node.uuid);
    });
    return set;
  }, [visibleNodes, pingQueries]);

  const bandsByUuid = useMemo(() => {
    const map = new Map<string, AvailabilityBand[]>();
    visibleNodes.forEach((node, index) => {
      const result = pingQueries[index];
      if (!result || result.isPending || !result.data) return;
      const end = result.data.rangeEndMs ?? nowMs;
      const start = result.data.rangeStartMs ?? end - hours * 3_600_000;
      map.set(
        node.uuid,
        buildAvailabilityBands(result.data.records, start, end, OBSERVATORY_BAND_COUNT),
      );
    });
    return map;
  }, [visibleNodes, pingQueries, nowMs, hours]);

  const summary = useMemo(() => summarizeObservatory(matrix), [matrix]);

  const groupOptions = useMemo(
    () =>
      [...new Set(matrix.rows.map((row) => row.group).filter(Boolean))].sort((left, right) =>
        left.localeCompare(right, "zh-CN"),
      ),
    [matrix],
  );

  // 记忆中的分组可能因节点隐藏、刷新后消失；此时 select 显示「全部分组」，
  // 过滤也必须同步回退，否则会显示「全部分组」却筛出空结果。
  const effectiveGroup = group === "all" || groupOptions.includes(group) ? group : "all";

  const filteredRows = useMemo(
    () =>
      filterObservatoryRows(matrix.rows, {
        query,
        group: effectiveGroup,
        onlyAnomalies,
        sort,
      }),
    [matrix, query, effectiveGroup, onlyAnomalies, sort],
  );

  const recentEvents = useMemo(
    () => selectRecentEvents(alertEvents, OBSERVATORY_EVENT_MIN_DURATION_MS, nowMs),
    [alertEvents, nowMs],
  );

  const allPending =
    visibleNodes.length > 0 &&
    pingQueries.length > 0 &&
    pingQueries.every((result) => result.isPending);
  const pingErrorCount = pingQueries.reduce(
    (count, result) => count + (result.isError ? 1 : 0),
    0,
  );
  const retryFailedPings = () => {
    for (const result of pingQueries) {
      if (result.isError) void result.refetch().catch(() => undefined);
    }
  };
  const activeRangeLabel =
    OBSERVATORY_TIME_RANGES.find((item) => item.hours === hours)?.label ?? `${hours} 小时`;

  if (visibleNodes.length === 0) {
    return (
      <div className="flex flex-col gap-4 py-2 observatory-page">
        <div className="instance-page-topbar">
          <Link to="/" className="instance-page-back">
            <ChevronLeft size={14} />
            返回首页
          </Link>
        </div>
        <InstancePanel
          kicker="OBSERVATORY"
          title="观测站"
          description="多台机器 × 多条探测线路的可用性与延迟，一屏横向扫。"
          aside={<Activity size={16} />}
          className="observatory-header"
        >
          {!storeHydrated ? (
            <div className="observatory-empty-state" role="status">
              <Spinner size={22} label="正在读取节点列表" />
            </div>
          ) : (
            <div className="observatory-empty-state">
              <p className="observatory-empty-title">
                {nodeInfoError ? "节点列表加载失败，暂时无法执行观测。" : "暂无可见节点可供观测。"}
              </p>
              <p className="observatory-empty-desc">
                在首页确认节点在线且未被隐藏后，再回到这里查看延迟与可用性。
              </p>
              <Link to="/" className="instance-page-action observatory-empty-link">
                返回首页
              </Link>
            </div>
          )}
        </InstancePanel>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 py-2 observatory-page">
      <div className="instance-page-topbar">
        <Link to="/" className="instance-page-back">
          <ChevronLeft size={14} />
          返回首页
        </Link>
        <span className="observatory-updated">
          最近更新：{formatUpdatedTime(summary.latestUpdateMs)}
        </span>
      </div>

      <InstancePanel
        kicker="OBSERVATORY"
        title="观测站"
        description="多台机器 × 多条探测线路的可用性与延迟，一屏横向扫。"
        aside={
          <div
            className="instance-segmented is-scrollable observatory-ranges"
            role="group"
            aria-label="观测时间范围"
          >
            {OBSERVATORY_TIME_RANGES.map((item) => (
              <button
                key={item.hours}
                type="button"
                data-active={hours === item.hours}
                aria-pressed={hours === item.hours}
                onClick={() => setHours(item.hours)}
              >
                {item.label}
              </button>
            ))}
          </div>
        }
        className="observatory-header"
      >
        <div className="observatory-stats">
          <div className="surface-inset observatory-stat">
            <span className="observatory-stat-label">在线节点</span>
            <strong className="observatory-stat-value">
              {summary.onlineNodes}
              <span className="observatory-stat-unit"> / {matrix.rows.length}</span>
            </strong>
            <span className="observatory-stat-hint">当前可见节点中在线</span>
          </div>
          <div className="surface-inset observatory-stat">
            <span className="observatory-stat-label">可观测任务</span>
            <strong className="observatory-stat-value">{summary.observableTasks}</strong>
            <span className="observatory-stat-hint">
              已有样本的节点 × 任务
            </span>
          </div>
          <div className="surface-inset observatory-stat">
            <span className="observatory-stat-label">平均延迟</span>
            <strong className="observatory-stat-value">{formatLatencyMs(summary.averageMs)}</strong>
            <span className="observatory-stat-hint">{activeRangeLabel}内按有效样本加权</span>
          </div>
          <div className="surface-inset observatory-stat">
            <span className="observatory-stat-label">整体可用率</span>
            <strong className="observatory-stat-value">
              {formatPercentValue(summary.availabilityPercent)}
            </strong>
            <span className="observatory-stat-hint">{activeRangeLabel}内按样本加权</span>
          </div>
        </div>
      </InstancePanel>

      <InstancePanel
        title="延迟矩阵"
        description={`每格是一台节点的一条探测任务：大字为最新延迟，小字为该时间窗内的丢包率；— 表示无样本。当前时间范围 ${activeRangeLabel}。`}
        aside={<Activity size={16} />}
        className="observatory-matrix-panel"
      >
        <div className="observatory-toolbar">
          <div className="home-search-input-wrap observatory-search">
            <Search size={13} className="home-search-icon" aria-hidden />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜索节点 / 分组 / 地区…"
              aria-label="搜索节点、分组或地区"
              className="home-search-input"
            />
          </div>
          <label className="observatory-select-wrap">
            <span className="observatory-toolbar-label">分组</span>
            <select
              className="surface-inset observatory-select"
              aria-label="按分组筛选"
              value={effectiveGroup}
              onChange={(event) => setGroup(event.target.value)}
            >
              <option value="all">全部分组</option>
              {groupOptions.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
          <label
            className="observatory-checkbox"
            title={`离线、有丢包，或任一任务最新/平均延迟高于 ${OBSERVATORY_HIGH_LATENCY_MS} ms；无数据不算异常`}
          >
            <input
              type="checkbox"
              checked={onlyAnomalies}
              onChange={(event) => setOnlyAnomalies(event.target.checked)}
            />
            <span>仅看异常</span>
          </label>
          <div
            className="instance-segmented observatory-sort"
            role="group"
            aria-label="排序方式"
          >
            <button
              type="button"
              data-active={sort === "latency"}
              aria-pressed={sort === "latency"}
              onClick={() => setSort("latency")}
            >
              延迟升序
            </button>
            <button
              type="button"
              data-active={sort === "name"}
              aria-pressed={sort === "name"}
              onClick={() => setSort("name")}
            >
              名称
            </button>
          </div>
        </div>

        {allPending ? (
          <MatrixSkeleton />
        ) : matrix.taskIds.length === 0 ? (
          <div className="instance-empty">
            {pingErrorCount > 0 || nodeInfoError ? (
              <>
                <p className="observatory-empty-title">
                  {pingErrorCount > 0
                    ? pingErrorCount === pingQueries.length
                      ? "Ping 数据加载失败，暂时无法展示观测结果。"
                      : "部分节点的 Ping 数据加载失败，且其余节点暂未返回探测任务。"
                    : "节点列表读取异常，未能获取 Ping 任务。"}
                </p>
                {pingErrorCount > 0 && (
                  <button
                    type="button"
                    className="instance-page-action observatory-empty-link"
                    onClick={retryFailedPings}
                  >
                    重试加载失败的节点
                  </button>
                )}
              </>
            ) : (
              "可见节点暂未返回任何 Ping 探测任务。"
            )}
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="instance-empty">
            {onlyAnomalies
              ? "当前筛选下没有异常节点；可取消「仅看异常」查看全部。"
              : "当前筛选下没有匹配的节点。"}
          </div>
        ) : (
          <div className="observatory-table-wrap">
            <table className="observatory-table tabular">
              <thead>
                <tr>
                  <th scope="col" className="observatory-col-node">
                    节点
                  </th>
                  {matrix.taskIds.map((taskId) => {
                    const taskName = matrix.taskNames[taskId] ?? `任务 #${taskId}`;
                    return (
                      <th
                        scope="col"
                        key={taskId}
                        className="observatory-col-task"
                        title={taskName}
                      >
                        <span className="observatory-task-name">{taskName}</span>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((row) => {
                  const pending = pendingUuids.has(row.uuid);
                  return (
                    <tr
                      key={row.uuid}
                      className={clsx(
                        "observatory-row",
                        row.online === false && "is-offline",
                        row.error && "is-error",
                      )}
                    >
                      <td className="observatory-col-node">
                        <div className="observatory-node">
                          <span
                            role="img"
                            aria-label={onlineStateLabel(row.online)}
                            title={onlineStateLabel(row.online)}
                            className={clsx(
                              "observatory-node-dot",
                              onlineDotClass(row.online),
                            )}
                          />
                          <div className="observatory-node-copy">
                            <div className="observatory-node-name-row">
                              <Flag region={row.region} size={12} />
                              <Link
                                to={`/instance/${encodeURIComponent(row.uuid)}`}
                                className="observatory-node-name"
                                title={row.name}
                              >
                                {row.name}
                              </Link>
                              {row.online === false && (
                                <span className="observatory-node-tag is-offline">离线</span>
                              )}
                              {row.error && (
                                <span className="observatory-node-tag is-error">加载失败</span>
                              )}
                            </div>
                            <span className="observatory-node-meta">
                              {row.group || "未分组"}
                              {pending ? " · 加载中…" : ""}
                            </span>
                          </div>
                        </div>
                      </td>
                      {matrix.taskIds.map((taskId) => (
                        <ObservatoryCellView
                          key={taskId}
                          cell={row.cells[taskId]}
                          taskName={matrix.taskNames[taskId] ?? `任务 #${taskId}`}
                          pending={pending}
                          failed={row.error}
                        />
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="observatory-footnote">
          单元格颜色只表示延迟档位，数值与悬停说明同时给出精确值；离线节点置灰，但仍展示最后一次成功采集的数据。
        </p>
      </InstancePanel>

      <InstancePanel
        title="可用性条带"
        description={`每台节点一条 ${OBSERVATORY_BAND_COUNT} 格时间带，每格约 ${formatBandWidth(hours)}，按该桶内样本加权计算可用率 = 100 − 丢包率。`}
        aside={
          <div className="observatory-legend" role="group" aria-label="可用性条带图例">
            {BAND_LEVEL_ORDER.map((level) => (
              <span key={level} className="observatory-legend-item">
                <span
                  className={`observatory-band-swatch is-${level}`}
                  aria-hidden
                />
                {level === "healthy"
                  ? "正常 ≥95%"
                  : level === "wobbly"
                    ? "波动 80–95%"
                    : level === "down"
                      ? "异常 <80%"
                      : "无数据"}
              </span>
            ))}
          </div>
        }
        className="observatory-bands-panel"
      >
        {filteredRows.length === 0 ? (
          <div className="instance-empty">当前筛选下没有可展示的可用性条带。</div>
        ) : (
          <div className="observatory-bands">
            {filteredRows.map((row) => {
              const bands = bandsByUuid.get(row.uuid);
              const pending = pendingUuids.has(row.uuid);
              return (
                <ObservatoryBandRow
                  key={row.uuid}
                  row={row}
                  bands={bands}
                  pending={pending}
                />
              );
            })}
          </div>
        )}
      </InstancePanel>

      <InstancePanel
        title="最近可用性事件"
        description={`仅列出持续 ${OBSERVATORY_EVENT_MIN_DURATION_MS / 60_000} 分钟以上的离线事件；进行中的事件始终显示。记录来自当前浏览器，最多 ${OBSERVATORY_EVENT_LIMIT} 条。`}
        aside={<Bell size={16} />}
        className="observatory-events-panel"
      >
        {recentEvents.length === 0 ? (
          <p className="observatory-events-empty">
            暂无持续 5 分钟以上的可用性事件（记录来自当前浏览器）
          </p>
        ) : (
          <ul className="observatory-events">
            {recentEvents.map((event) => (
              <li
                key={event.id}
                className={clsx("observatory-event", event.ongoing && "is-ongoing")}
              >
                <span
                  className={clsx("observatory-event-dot", event.ongoing && "is-ongoing")}
                  aria-hidden
                />
                <div className="observatory-event-main">
                  <div className="observatory-event-title-row">
                    <span className="observatory-event-node">{event.nodeName}</span>
                    <span
                      className={clsx(
                        "observatory-event-status",
                        event.ongoing ? "is-ongoing" : "is-recovered",
                      )}
                    >
                      {event.ongoing ? "进行中" : "已恢复"}
                    </span>
                  </div>
                  <span className="observatory-event-message" title={event.message}>
                    {event.message}
                  </span>
                </div>
                <div className="observatory-event-meta">
                  <span>
                    <Clock3 size={12} aria-hidden />
                    开始 {formatEventTime(event.startedAt)}
                  </span>
                  <span>持续 {formatDuration(event.durationMs)}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </InstancePanel>
    </div>
  );
}

function ObservatoryBandRow({
  row,
  bands,
  pending,
}: {
  row: ObservatoryRow;
  bands: AvailabilityBand[] | undefined;
  pending: boolean;
}) {
  return (
    <div className="observatory-band-row">
      <div className="observatory-band-label" title={row.name}>
        <span
          className={clsx("observatory-node-dot", onlineDotClass(row.online))}
          aria-hidden
        />
        <span className="observatory-band-node-name">{row.name}</span>
        {row.error && <span className="observatory-node-tag is-error">加载失败</span>}
      </div>
      {pending ? (
        <div
          className="observatory-band-pending"
          role="status"
          aria-label={`${row.name}：可用性条带加载中`}
        >
          <span className="observatory-skeleton-line" aria-hidden />
        </div>
      ) : bands && bands.length > 0 ? (
        <div
          className="observatory-band-strip"
          role="img"
          aria-label={`${row.name} 可用性条带：${describeAvailability(bands)}`}
        >
          <div className="observatory-band-grid" aria-hidden>
            {bands.map((band) => (
              <span
                key={band.key}
                className={`observatory-band-cell is-${band.level}`}
                title={`${row.name} · ${describeBand(band)}`}
              />
            ))}
          </div>
        </div>
      ) : (
        <span className="observatory-band-empty">—</span>
      )}
    </div>
  );
}
