import { lazy, Suspense, useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, CircleDollarSign } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import {
  useAllNodeMeta,
  useHomeNodeSummaries,
  useNodeOnlineSummaries,
  useNodeStoreStatus,
} from "@/hooks/useNode";
import { useHomepagePingOverview } from "@/hooks/usePingOverview";
import { usePublicConfig } from "@/hooks/usePublicConfig";
import { useThemeSettings } from "@/hooks/useThemeSettings";
import { useViewMode } from "@/hooks/useViewMode";
import { formatBytesFixed, formatByteRate } from "@/utils/format";
import { calculateCostSummary, formatCnyMoney, getExchangeRates } from "@/utils/cost";
import { useHiddenNodeUuids } from "@/hooks/useVisibleNodes";
import { speedRateColor } from "@/utils/metricTone";
import {
  getHomeGroupLabel,
  getHomeGroupOptions,
  getHomeRegionOptions,
  HOME_ALL_GROUP,
  HOME_ALL_REGION,
  sortHomeGroupOptions,
} from "@/utils/homeNodes";
import { getDisplayRegionCode } from "@/utils/geo";
import { useHomeSort } from "@/hooks/useHomeSort";
import { useAutoRouteProbe } from "@/hooks/useAutoRouteProbe";
import { useHomeNodeOrder } from "@/hooks/useHomeNodeOrder";
import { useHomeFilterOrder } from "@/hooks/useHomeFilterOrder";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { HOME_SORT_NATURAL_DIRECTION } from "@/utils/homeSort";
import { MOBILE_VIEWPORT_QUERY } from "@/utils/mediaQuery";
import { useHourlyClock } from "@/hooks/useClock";
import { preloadAssetsPage } from "@/services/assetsPageLoader";
import {
  preloadTodayTrafficStats,
  TodayTrafficStatsProvider,
} from "@/hooks/useTodayTrafficStats";
import { HomeSortControl } from "./HomeSortControl";
import { GroupTabs, RegionTabs } from "./HomeFilterTabs";
import {
  getOverviewRating,
  type OverviewRating,
} from "@/utils/overviewRating";
import { CompactNodeCard } from "./CompactNodeCard";
import { MiniNodeCard } from "./MiniNodeCard";
import { NodeCard } from "./NodeCard";
import { NodeListView } from "./NodeListView";
import { DeferredNodeMount } from "./DeferredNodeMount";
import {
  CompactNodeCardSkeleton,
  MiniNodeCardSkeleton,
  NodeCardSkeleton,
} from "./NodeCardSkeleton";
import { RenewalReminder } from "./RenewalReminder";
import { HomeRouteCityControl } from "./HomeRouteCityControl";
import { HomeSearchBar } from "./HomeSearchBar";
import { useRouteCity } from "@/hooks/useRouteCity";
import { useNodeFavorites } from "@/hooks/useNodeFavorites";
import { useUnlockTestSnapshot } from "@/hooks/useUnlockTest";
import { matchesNodeSearchQuery } from "@/utils/nodeSearch";
import { parseTransitRoute } from "@/utils/transitRoute";
import { resolveNodeUnlockState } from "@/utils/unlockBadges";
import { canViewCosts, type NodeViewMode } from "@/utils/themeSettings";
import type { RenewalReminderSource } from "@/utils/renewalReminder";

const NodeMapBackground = lazy(() =>
  import("./NodeMapBackground").then((module) => ({ default: module.NodeMapBackground })),
);

// 卡片视图网格密度；列表档由独立组件布局。
const GRID_LAYOUT: Record<NodeViewMode, { className: string; minColumnWidth: number }> = {
  large: { className: "grid gap-4 xl:gap-5", minColumnWidth: 360 },
  compact: { className: "grid gap-3 xl:gap-4", minColumnWidth: 340 },
  mini: { className: "grid gap-3 xl:gap-3.5", minColumnWidth: 260 },
  // 占位以满足 Record 穷尽。
  list: { className: "", minColumnWidth: 0 },
};

type MiniGridStyle = CSSProperties & { "--mini-card-min-width": string };

// 标准 UUID 不含逗号，可安全拼成稳定签名。
const UUID_KEY_SEPARATOR = ",";

type IdleCapableWindow = Window & {
  requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
  cancelIdleCallback?: (handle: number) => void;
};

interface HomeOverview {
  totalNodes: number;
  onlineNodes: number;
  offlineNodes: number;
  trafficUp: number;
  trafficDown: number;
  netUp: number;
  netDown: number;
}

function formatCompactBytes(value: number): string {
  // 和主数值保持同为两位小数；零值仍用 "0B"，避免移动端小字出现 "0.00B"。
  if (!value || !Number.isFinite(value) || value <= 0) return "0B";
  const [amount, unit = "B"] = formatBytesFixed(value, 2).split(" ");
  return `${amount}${unit[0]}`;
}

function TrafficBarsIcon({ size = 19 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden
    >
      <rect x="2" y="10" width="4" height="8" rx="1.2" fill="currentColor" />
      <rect x="8" y="5.5" width="4" height="12.5" rx="1.2" fill="currentColor" />
      <rect x="14" y="2" width="4" height="16" rx="1.2" fill="currentColor" />
    </svg>
  );
}

// 站点铭牌由 CSS 放进 AppShell 顶部留白，不占概览卡内容流。
function HomeBrand({ siteName }: { siteName: string }) {
  return (
    <header className="home-brand" aria-label="站点名称">
      <h1 className="home-brand-title" title={siteName}>
        {siteName}
      </h1>
    </header>
  );
}

function HomeOverviewCards({
  overview,
  costSummary,
  costLoading,
  showOverviewRatings,
  showTrafficRating,
  showBandwidthRating,
  showAssetRating,
  trafficRatingLabels,
  bandwidthRatingLabels,
  assetRatingLabels,
  showCosts,
  showDetailButton,
  renewalNodes,
  dense,
  mapBackground,
  onWarmTraffic,
}: {
  overview: HomeOverview;
  costSummary: { remainingCny: number } | null;
  costLoading: boolean;
  dense: boolean;
  mapBackground: boolean;
  showOverviewRatings: boolean;
  showTrafficRating: boolean;
  showBandwidthRating: boolean;
  showAssetRating: boolean;
  trafficRatingLabels: string;
  bandwidthRatingLabels: string;
  assetRatingLabels: string;
  showCosts: boolean;
  showDetailButton: boolean;
  renewalNodes: RenewalReminderSource[];
  onWarmTraffic: () => void;
}) {
  const [trafficValue, trafficUnit] = formatBytesFixed(
    overview.trafficUp + overview.trafficDown,
    2,
  ).split(" ");
  // 上下行分开显示，避免合成一个数看不出方向。
  const upRate = formatByteRate(overview.netUp);
  const downRate = formatByteRate(overview.netDown);
  const onlinePct =
    overview.totalNodes > 0 ? (overview.onlineNodes / overview.totalNodes) * 100 : 0;
  const offlinePct =
    overview.totalNodes > 0 ? (overview.offlineNodes / overview.totalNodes) * 100 : 0;
  const remainingValue = !showCosts
    ? "-"
    : costSummary
      ? formatCnyMoney(costSummary.remainingCny)
      : costLoading
        ? "计算中"
        : "—";
  const trafficUpLabel = formatBytesFixed(overview.trafficUp, 2);
  const trafficDownLabel = formatBytesFixed(overview.trafficDown, 2);
  const trafficDetailLabel = `↑ ${trafficUpLabel} · ↓ ${trafficDownLabel}`;
  const trafficCompactLabel = `↑${formatCompactBytes(overview.trafficUp)} ↓${formatCompactBytes(overview.trafficDown)}`;

  const trafficRating =
    !mapBackground && showOverviewRatings && showTrafficRating
      ? getOverviewRating({
          kind: "traffic",
          value: overview.trafficUp + overview.trafficDown,
          customLabels: trafficRatingLabels,
        })
      : null;
  const bandwidthRating =
    !mapBackground && showOverviewRatings && showBandwidthRating
      ? getOverviewRating({
          kind: "bandwidth",
          value: overview.netUp + overview.netDown,
          customLabels: bandwidthRatingLabels,
        })
      : null;
  const assetRating =
    !mapBackground && showOverviewRatings && showAssetRating && costSummary
      ? getOverviewRating({
          kind: "asset",
          value: costSummary.remainingCny,
          customLabels: assetRatingLabels,
        })
      : null;

  const renderRating = (rating: OverviewRating | null) =>
    rating ? (
      <span className="overview-card-rating" data-rating-level={rating.level} title={rating.label}>
        {rating.label}
      </span>
    ) : null;

  return (
    <section className={`home-overview${dense ? " is-dense" : ""}${mapBackground ? " is-map" : ""}`} aria-label="首页总览">
      <article className="overview-card" data-metric="online">
        <span className="overview-card-label">在线节点</span>
        <div className="overview-card-main">
          <p className="overview-card-value">
            {overview.onlineNodes}
            <span className="overview-card-unit">/ {overview.totalNodes}</span>
          </p>
        </div>
        {overview.totalNodes >= 5 && overview.totalNodes <= 10 ? (
          // 节点数 5–10 时改用块状:每台一格,在线格在左、离线格在右、未知格居中,
          // 与条状的「左绿右红」完全同步。颜色复用同一组 token,避免该红却绿。
          <div className="overview-blocks" role="presentation">
            {Array.from({ length: overview.totalNodes }, (_, i) => {
              const cls =
                i < overview.onlineNodes
                  ? "overview-block is-online"
                  : i >= overview.totalNodes - overview.offlineNodes
                    ? "overview-block is-offline"
                    : "overview-block";
              return <span key={i} className={cls} />;
            })}
          </div>
        ) : (
          <div className="overview-bar" role="presentation">
            <span className="overview-bar-online" style={{ width: `${onlinePct}%` }} />
            <span className="overview-bar-offline" style={{ width: `${offlinePct}%` }} />
          </div>
        )}
      </article>

      <article className="overview-card" data-metric="bandwidth">
        <span className="overview-card-label">实时网速</span>
        <div className="overview-card-main overview-card-main--rates">
          <p
            className="overview-card-rate"
            style={{ color: speedRateColor(upRate.unit) }}
            title={`上传 ${upRate.value} ${upRate.unit}`}
          >
            <ArrowUp
              size={13}
              strokeWidth={2.4}
              className="overview-card-rate-icon"
              aria-hidden
            />
            <span className="sr-only">上传</span>
            <span className="overview-card-rate-value">{upRate.value}</span>
            <span className="overview-card-unit">{upRate.unit}</span>
          </p>
          <p
            className="overview-card-rate"
            style={{ color: speedRateColor(downRate.unit) }}
            title={`下载 ${downRate.value} ${downRate.unit}`}
          >
            <ArrowDown
              size={13}
              strokeWidth={2.4}
              className="overview-card-rate-icon"
              aria-hidden
            />
            <span className="sr-only">下载</span>
            <span className="overview-card-rate-value">{downRate.value}</span>
            <span className="overview-card-unit">{downRate.unit}</span>
          </p>
        </div>
        {!mapBackground && bandwidthRating && (
          <div className="overview-card-footer overview-card-footer--end">
            {renderRating(bandwidthRating)}
          </div>
        )}
      </article>

      <article className="overview-card" data-metric="traffic">
        <div className="overview-card-head">
          <span className="overview-card-label">累计流量</span>
          <Link
            to="/traffic"
            className="overview-card-action"
            aria-label="打开今日流量统计页"
            title="今日流量统计"
            onPointerEnter={onWarmTraffic}
            onFocus={onWarmTraffic}
            onClick={onWarmTraffic}
          >
            <TrafficBarsIcon />
          </Link>
        </div>
        <div className="overview-card-main overview-card-main--traffic">
          <p
            className="overview-card-value"
            tabIndex={0}
            aria-label={`累计流量 ${trafficValue} ${trafficUnit}，出站 ${trafficUpLabel}，入站 ${trafficDownLabel}`}
          >
            {trafficValue}
            <span className="overview-card-unit">{trafficUnit}</span>
          </p>
          <span className="overview-traffic-tip" role="tooltip">
            <span className="overview-traffic-tip-row">
              <span className="overview-traffic-tip-label">出站</span>
              <span className="overview-traffic-tip-value">{trafficUpLabel}</span>
            </span>
            <span className="overview-traffic-tip-row">
              <span className="overview-traffic-tip-label">入站</span>
              <span className="overview-traffic-tip-value">{trafficDownLabel}</span>
            </span>
          </span>
        </div>
        {!mapBackground && (
          <div className="overview-card-footer">
            <p className="overview-card-sub" title={trafficDetailLabel}>
              <span className="overview-card-sub-full">{trafficDetailLabel}</span>
              <span className="overview-card-sub-compact">{trafficCompactLabel}</span>
            </p>
            {renderRating(trafficRating)}
          </div>
        )}
      </article>

      <article className="overview-card" data-metric="asset">
        <div className="overview-card-head">
          <span className="overview-card-label">资产概览</span>
          {showDetailButton && <RenewalReminder nodes={renewalNodes} />}
        </div>
        <div className="overview-card-main">
          <p className="overview-card-value">{remainingValue}</p>
        </div>
        {!mapBackground && (
          <div className="overview-card-footer">
            <p className="overview-card-caption">实时汇率计算</p>
            {renderRating(assetRating)}
          </div>
        )}
      </article>
    </section>
  );
}

export function NodeGrid() {
  useAutoRouteProbe();
  const now = useHourlyClock();
  const queryClient = useQueryClient();
  const nodes = useHomeNodeSummaries();
  const nodeOnlineSummaries = useNodeOnlineSummaries();
  const allMeta = useAllNodeMeta();
  const { hydrated: storeHydrated, nodeInfoError } = useNodeStoreStatus();
  const { data: me } = useAuth();
  const { data: publicConfig } = usePublicConfig();
  const siteName = publicConfig?.sitename?.trim() || "节点概览";
  const themeSettings = useThemeSettings();
  const { mode } = useViewMode();
  const { available: routeProbeCities } = useRouteCity();
  // 只有至少两个城市有回程数据时才显示切换器，避免单城站点多一行空控件。
  const showRouteCity = routeProbeCities.length > 1;
  const sort = useHomeSort();
  const isMobileViewport = useMediaQuery(MOBILE_VIEWPORT_QUERY, true);
  const mapBackgroundEnabled = themeSettings.enableMapBackground && !isMobileViewport;
  const {
    canReorder: canReorderFilters,
    reorder: reorderFilters,
    status: orderStatus,
    errorMessage: orderError,
  } = useHomeFilterOrder();
  const filterReorderingEnabled = canReorderFilters && !isMobileViewport;
  const costsVisible =
    themeSettings.isReady && canViewCosts(themeSettings, me?.logged_in === true);
  // enableHomeSort 控制访客能否改排序;关闭时无视 session 覆盖、直接用管理员默认序(默认仍是 weight)。
  const sortEnabled = themeSettings.isReady && themeSettings.enableHomeSort;
  const configuredSortField = sortEnabled ? sort.field : themeSettings.homeSortField;
  const configuredSortDirection = sortEnabled ? sort.direction : themeSettings.homeSortDirection;
  // 费用不公开时不能通过相对顺序推断价格；存量的价格排序偏好回退到默认权重顺序。
  const sortField = !costsVisible && configuredSortField === "price"
    ? "default"
    : configuredSortField;
  const sortDirection = !costsVisible && configuredSortField === "price"
    ? HOME_SORT_NATURAL_DIRECTION.default
    : configuredSortDirection;
  const [selectedGroup, setSelectedGroup] = useState(HOME_ALL_GROUP);
  const [selectedRegion, setSelectedRegion] = useState(HOME_ALL_REGION);
  const [searchQuery, setSearchQuery] = useState("");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const { favorites, count: favoritesCount } = useNodeFavorites();
  const favoriteSet = useMemo(() => new Set(favorites), [favorites]);
  useHomepagePingOverview(mode);

  // 摘要不含名称，先从完整 meta 解析主题隐藏列表，再统一过滤各类数据。
  const hiddenUuids = useHiddenNodeUuids();
  const visibleNodes = useMemo(
    () =>
      nodes.filter(
        (node) => (me?.logged_in === true || !node.hidden) && !hiddenUuids.has(node.uuid),
      ),
    [me?.logged_in, nodes, hiddenUuids],
  );
  // 资产统计与卡片使用同一可见性规则，避免泄露隐藏节点信息。
  const visibleMeta = useMemo(
    () =>
      allMeta.filter(
        (node) => (me?.logged_in === true || !node.hidden) && !hiddenUuids.has(node.uuid),
      ),
    [allMeta, me?.logged_in, hiddenUuids],
  );
  const renewalNodes = useMemo<RenewalReminderSource[]>(() => {
    const onlineByUuid = new Map(
      nodeOnlineSummaries.map((node) => [node.uuid, node.online]),
    );
    return visibleMeta.map((node) => ({
      ...node,
      online: onlineByUuid.get(node.uuid) ?? null,
    }));
  }, [nodeOnlineSummaries, visibleMeta]);
  const trafficUuids = useMemo(
    () => visibleMeta.map((node) => node.uuid),
    [visibleMeta],
  );
  const warmTrafficPage = useCallback(() => {
    void preloadTodayTrafficStats(queryClient, trafficUuids, Date.now());
  }, [queryClient, trafficUuids]);
  // 「名称」排序需要展示名(摘要无 name),从 meta 注入。
  const nameByUuid = useMemo(() => {
    const map = new Map<string, string>();
    for (const node of visibleMeta) map.set(node.uuid, node.name?.trim() || node.uuid);
    return map;
  }, [visibleMeta]);
  const overview = useMemo<HomeOverview>(() => {
    let onlineNodes = 0;
    let offlineNodes = 0;
    let trafficUp = 0;
    let trafficDown = 0;
    let netUp = 0;
    let netDown = 0;
    for (const node of visibleNodes) {
      if (node.online === true) onlineNodes += 1;
      else if (node.online === false) offlineNodes += 1;
      trafficUp += node.trafficUp;
      trafficDown += node.trafficDown;
      netUp += node.netUp;
      netDown += node.netDown;
    }

    return {
      totalNodes: visibleNodes.length,
      onlineNodes,
      offlineNodes,
      trafficUp,
      trafficDown,
      netUp,
      netDown,
    };
  }, [visibleNodes]);
  const showHomeOverview = themeSettings.isReady && themeSettings.showHomeOverview;
  const showTrafficPopover = themeSettings.isReady && themeSettings.showTodayTrafficPopover;
  const hasNodes = visibleMeta.length > 0;
  // 卡内入口与悬浮入口互斥，避免重复操作入口。
  const costOverviewNeeded = showHomeOverview && costsVisible && hasNodes;
  const showCostDetailButton =
    costOverviewNeeded && themeSettings.isReady && themeSettings.showCostSummary;
  const showCostFloatingButton =
    themeSettings.isReady &&
    costsVisible &&
    themeSettings.showCostSummaryFloatingButton &&
    hasNodes &&
    !showCostDetailButton;

  useEffect(() => {
    if (!showCostDetailButton && !showCostFloatingButton) return;

    const idleWindow = window as IdleCapableWindow;
    if (idleWindow.requestIdleCallback) {
      const handle = idleWindow.requestIdleCallback(preloadAssetsPage, { timeout: 2_000 });
      return () => idleWindow.cancelIdleCallback?.(handle);
    }

    // Safari 等无 requestIdleCallback 的浏览器，在首页稳定后再低优先级预取。
    const handle = window.setTimeout(preloadAssetsPage, 1_000);
    return () => window.clearTimeout(handle);
  }, [showCostDetailButton, showCostFloatingButton]);

  // 资产入口存在时预热汇率，供概览、价格排序和资产页复用。
  const costNeeded = costOverviewNeeded || showCostFloatingButton;
  const rateQuery = useQuery({
    queryKey: ["cost-rates", themeSettings.costRateApiUrl],
    queryFn: ({ signal }) => getExchangeRates(themeSettings.costRateApiUrl, { signal }),
    staleTime: 60 * 60 * 1000,
    // 「价格」排序也要汇率换算月化价,即便没显示资产卡也得拉一次;但空列表无需拉。
    enabled: costsVisible && (costNeeded || sortField === "price") && hasNodes,
    retry: 1,
  });
  const costSummary = useMemo(
    () =>
      costsVisible && rateQuery.data
        ? calculateCostSummary(
            visibleMeta,
            themeSettings.costIgnoredNodes,
            rateQuery.data.rates,
            themeSettings.costPremiums,
            now,
          )
        : null,
    [costsVisible, now, visibleMeta, themeSettings.costIgnoredNodes, themeSettings.costPremiums, rateQuery.data],
  );
  // 「价格」排序键:月化价格(CNY);免费/忽略/汇率缺失的节点 null,排到默认序之后。
  const priceByUuid = useMemo(() => {
    const map = new Map<string, number | null>();
    if (costSummary) {
      for (const detail of costSummary.details) {
        map.set(detail.uuid, detail.counted ? detail.monthlyCny : null);
      }
    }
    return map;
  }, [costSummary]);
  const costLoading = costNeeded && rateQuery.isLoading;
  const groupOptions = useMemo(
    () =>
      sortHomeGroupOptions(
        getHomeGroupOptions(visibleNodes),
        themeSettings.isReady ? themeSettings.homeGroupOrder : [],
      ),
    [visibleNodes, themeSettings.homeGroupOrder, themeSettings.isReady],
  );
  const groupFilteredNodes = useMemo(
    () =>
      selectedGroup === HOME_ALL_GROUP
        ? visibleNodes
        : visibleNodes.filter((node) => getHomeGroupLabel(node.group) === selectedGroup),
    [visibleNodes, selectedGroup],
  );
  // 地区选项在分组筛选之后统计,让国旗计数反映当前分组内的分布。
  const regionOptions = useMemo(
    () => getHomeRegionOptions(
      groupFilteredNodes,
      themeSettings.isReady ? themeSettings.homeRegionOrder : [],
    ),
    [groupFilteredNodes, themeSettings.homeRegionOrder, themeSettings.isReady],
  );
  const availableRegions = useMemo(
    () => getHomeRegionOptions(visibleNodes).map(({ code }) => code),
    [visibleNodes],
  );
  const reorderGroups = useCallback((visibleOrder: string[]) => {
    reorderFilters({ field: "homeGroupOrder", visibleOrder, availableOrder: groupOptions });
  }, [reorderFilters, groupOptions]);
  const reorderRegions = useCallback((visibleOrder: string[]) => {
    reorderFilters({ field: "homeRegionOrder", visibleOrder, availableOrder: availableRegions });
  }, [reorderFilters, availableRegions]);
  const toggleMapRegion = useCallback(
    (code: string) => {
      if (selectedRegion === code) {
        setSelectedRegion(HOME_ALL_REGION);
        return;
      }
      if (
        selectedGroup !== HOME_ALL_GROUP &&
        !groupFilteredNodes.some((node) => getDisplayRegionCode(node.region) === code)
      ) {
        setSelectedGroup(HOME_ALL_GROUP);
      }
      setSelectedRegion(code);
    },
    [groupFilteredNodes, selectedGroup, selectedRegion],
  );
  const metaByUuid = useMemo(
    () => new Map(visibleMeta.map((node) => [node.uuid, node])),
    [visibleMeta],
  );
  const filteredNodes = useMemo(() => {
    const byRegion =
      selectedRegion === HOME_ALL_REGION
        ? groupFilteredNodes
        : groupFilteredNodes.filter((node) => getDisplayRegionCode(node.region) === selectedRegion);
    const trimmedQuery = searchQuery.trim();
    if (!favoritesOnly && !trimmedQuery) return byRegion;
    return byRegion.filter((node) => {
      if (favoritesOnly && !favoriteSet.has(node.uuid)) return false;
      if (!trimmedQuery) return true;
      const meta = metaByUuid.get(node.uuid);
      return matchesNodeSearchQuery(meta ?? node, trimmedQuery);
    });
  }, [favoriteSet, favoritesOnly, groupFilteredNodes, metaByUuid, searchQuery, selectedRegion]);
  // 排序在分组筛选之后。离线永远沉底(写死,见 homeSort);实时网速走防抖(键平滑+滞回+5s 重排)。
  const orderedNodes = useHomeNodeOrder({
    nodes: filteredNodes,
    field: sortField,
    direction: sortDirection,
    nameByUuid,
    priceByUuid,
  });

  useEffect(() => {
    if (selectedGroup !== HOME_ALL_GROUP && !groupOptions.includes(selectedGroup)) {
      setSelectedGroup(HOME_ALL_GROUP);
    }
  }, [groupOptions, selectedGroup]);

  // 选中的地区在当前分组里不存在了(切换分组/节点变化)就回到全部。
  useEffect(() => {
    if (
      selectedRegion !== HOME_ALL_REGION &&
      !regionOptions.some((option) => option.code === selectedRegion)
    ) {
      setSelectedRegion(HOME_ALL_REGION);
    }
  }, [regionOptions, selectedRegion]);

  // 地区栏被配置关闭(热更新)时,清掉可能残留的地区筛选,否则会留下一个不可见的过滤条件。
  useEffect(() => {
    if (!themeSettings.showRegionBar && selectedRegion !== HOME_ALL_REGION) {
      setSelectedRegion(HOME_ALL_REGION);
    }
  }, [themeSettings.showRegionBar, selectedRegion]);

  useEffect(() => {
    if (!themeSettings.showGroupTabs && selectedGroup !== HOME_ALL_GROUP) {
      setSelectedGroup(HOME_ALL_GROUP);
    }
  }, [themeSettings.showGroupTabs, selectedGroup]);

  // 卡片列表只随 UUID 集合/顺序变化；卡片内部各自订阅实时数据。
  const uuidsKey = useMemo(
    () => orderedNodes.map((node) => node.uuid).join(UUID_KEY_SEPARATOR),
    [orderedNodes],
  );
  const orderedUuids = useMemo(
    () => (uuidsKey ? uuidsKey.split(UUID_KEY_SEPARATOR) : []),
    [uuidsKey],
  );
  const needsPluginSnapshot = useMemo(
    () =>
      themeSettings.isReady &&
      themeSettings.enableUnlockBadges &&
      orderedUuids.some((uuid) => !themeSettings.unlockResults[uuid]),
    [orderedUuids, themeSettings.enableUnlockBadges, themeSettings.isReady, themeSettings.unlockResults],
  );
  const { data: unlockPluginSnapshot } = useUnlockTestSnapshot(needsPluginSnapshot);
  // 统计当前筛选视图中是否有任意节点展示回程行 / 解锁行：
  // - 混排视图下（境外 + 大陆）为缺失槽位的卡片启用规格/环境替换胶囊，保持同排严丝合缝对齐；
  // - 纯大陆分组视图下自动收起多余的解锁槽位，卡片更紧致。
  const { hasAnyRouteRow, hasAnyUnlockRow } = useMemo(() => {
    let routeRow = false;
    let unlockRow = false;
    for (const uuid of orderedUuids) {
      const meta = metaByUuid.get(uuid);
      if (!routeRow) {
        const cityResults = themeSettings.routeProbeResults[uuid];
        const hasStoredRoute = Boolean(
          cityResults && Object.values(cityResults).some((raw) => Boolean(raw && parseTransitRoute(raw))),
        );
        const hasOutbound = Boolean(
          themeSettings.outboundRouteResults[uuid] &&
            Object.keys(themeSettings.outboundRouteResults[uuid]).length > 0,
        );
        if (hasStoredRoute || hasOutbound || Boolean(meta?.tags && parseTransitRoute(meta.tags))) {
          routeRow = true;
        }
      }
      if (!unlockRow && themeSettings.enableUnlockBadges) {
        const pluginNode = unlockPluginSnapshot?.nodes[uuid];
        const resolved = resolveNodeUnlockState({
          storedTag: themeSettings.unlockResults[uuid],
          nodeTags: meta?.tags,
          pluginServices: pluginNode?.services,
          pluginUpdatedAt: pluginNode?.updatedAt ?? unlockPluginSnapshot?.updatedAt,
        });
        if (resolved && resolved.entries.some((entry) => entry.status !== "unknown")) {
          unlockRow = true;
        }
      }
      if (routeRow && (unlockRow || !themeSettings.enableUnlockBadges)) break;
    }
    return { hasAnyRouteRow: routeRow, hasAnyUnlockRow: unlockRow };
  }, [
    metaByUuid,
    orderedUuids,
    themeSettings.enableUnlockBadges,
    themeSettings.outboundRouteResults,
    themeSettings.routeProbeResults,
    themeSettings.unlockResults,
    unlockPluginSnapshot,
  ]);
  // 列表档由下方 NodeListView 渲染,这里不必构造卡片元素。
  const cards = useMemo(
    () =>
      mode === "list"
        ? null
        : orderedUuids.map((uuid, index) => (
            <DeferredNodeMount
              key={uuid}
              eager={index < 8}
              fallback={
                mode === "mini" ? (
                  <MiniNodeCardSkeleton />
                ) : mode === "compact" ? (
                  <CompactNodeCardSkeleton />
                ) : (
                  <NodeCardSkeleton />
                )
              }
            >
              {mode === "mini" ? (
                <MiniNodeCard
                  uuid={uuid}
                  showTodayTraffic={showTrafficPopover}
                  showCosts={costsVisible}
                  reserveRouteSlot={hasAnyRouteRow}
                  reserveUnlockSlot={hasAnyUnlockRow}
                />
              ) : mode === "compact" ? (
                <CompactNodeCard
                  uuid={uuid}
                  showTodayTraffic={showTrafficPopover}
                  showCosts={costsVisible}
                  reserveRouteSlot={hasAnyRouteRow}
                  reserveUnlockSlot={hasAnyUnlockRow}
                />
              ) : (
                <NodeCard
                  uuid={uuid}
                  showTodayTraffic={showTrafficPopover}
                  showCosts={costsVisible}
                  reserveRouteSlot={hasAnyRouteRow}
                  reserveUnlockSlot={hasAnyUnlockRow}
                />
              )}
            </DeferredNodeMount>
          )),
    [costsVisible, hasAnyRouteRow, hasAnyUnlockRow, orderedUuids, mode, showTrafficPopover],
  );
  const showGroupTabs =
    themeSettings.isReady && themeSettings.showGroupTabs && groupOptions.length > 0;
  const showHomeSort = sortEnabled && visibleNodes.length > 1;
  // 地区栏:只有一个地区时筛选无意义,>1 才显示。
  const showRegionBar =
    themeSettings.isReady && themeSettings.showRegionBar && regionOptions.length > 1;
  // 分组标签栏与卡片网格共用列定义，让标签栏左缘对齐首卡。
  const isMini = mode === "mini";
  const isList = mode === "list";
  const { className: gridClassName, minColumnWidth } = GRID_LAYOUT[mode];
  const gridWrapClassName = isMini ? `${gridClassName} node-grid-mini` : gridClassName;
  const gridStyle = isList
    ? undefined
    : isMini
      ? ({ "--mini-card-min-width": `${minColumnWidth}px` } as MiniGridStyle)
      : { gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${minColumnWidth}px), 1fr))` };
  const gridElement = (
    <div className={gridWrapClassName} style={gridStyle}>
      {cards}
    </div>
  );
  // 迷你与列表档的控件栏借用小卡列宽，避免跟随密集内容列而被压窄。
  const borrowControlsGrid = isMini || isList;
  const controlsWrapClassName = borrowControlsGrid
    ? "grid gap-3 home-controls-bar mb-4"
    : `${gridWrapClassName} home-controls-bar mb-4`;
  const controlsStyle = borrowControlsGrid
    ? {
        gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${GRID_LAYOUT.compact.minColumnWidth}px), 1fr))`,
      }
    : gridStyle;

  if (!themeSettings.isReady || !storeHydrated) {
    if (!nodeInfoError) return null;
    return (
      <div
        className="flex h-[40vh] flex-col items-center justify-center gap-2 text-[var(--text-tertiary)]"
        aria-live="polite"
      >
        <span className="text-[14px]">节点数据暂时无法加载</span>
        <span className="text-[12px]">正在等待后端自动重试</span>
      </div>
    );
  }

  // 资产页悬浮入口 + 首页概览卡在「空节点」与正常两个分支里完全一致，提取一次复用。
  const homeHeader = (
    <>
      {showCostFloatingButton && (
        <Link
          to="/assets"
          className="cost-summary-ball show"
          aria-label="打开资产统计页"
          title="资产统计"
        >
          <span className="cost-summary-ball-icon" aria-hidden>
            <CircleDollarSign size={16} />
          </span>
        </Link>
      )}
      <HomeBrand siteName={siteName} />
      {mapBackgroundEnabled && (
        <Suspense fallback={null}>
          <NodeMapBackground
            nodes={visibleNodes}
            selectedRegion={selectedRegion === HOME_ALL_REGION ? null : selectedRegion}
            onToggleRegion={themeSettings.showRegionBar ? toggleMapRegion : undefined}
          />
        </Suspense>
      )}
      <div
        className={mapBackgroundEnabled ? `${isList ? "grid gap-3" : gridWrapClassName} home-map-header` : undefined}
        style={mapBackgroundEnabled ? (isList ? controlsStyle : gridStyle) : undefined}
      >
        {showHomeOverview && (
          <HomeOverviewCards
            overview={overview}
            dense={mode === "mini" || mode === "list"}
            mapBackground={mapBackgroundEnabled}
            showDetailButton={showCostDetailButton}
            showCosts={costsVisible}
            renewalNodes={renewalNodes}
            costSummary={costSummary}
            costLoading={costLoading}
            showOverviewRatings={themeSettings.showOverviewRatings}
            showTrafficRating={themeSettings.showTrafficRating}
            showBandwidthRating={themeSettings.showBandwidthRating}
            showAssetRating={themeSettings.showAssetRating}
            trafficRatingLabels={themeSettings.trafficRatingLabels}
            bandwidthRatingLabels={themeSettings.bandwidthRatingLabels}
            assetRatingLabels={themeSettings.assetRatingLabels}
            onWarmTraffic={warmTrafficPage}
          />
        )}
      </div>
    </>
  );

  if (visibleNodes.length === 0) {
    return (
      <>
        {homeHeader}
        <div className="flex h-[40vh] flex-col items-center justify-center gap-2 text-[var(--text-tertiary)]">
          <span className="text-[15px]">尚未连接到任何节点</span>
          <span className="text-[12px]">等待后端推送或前往管理后台添加</span>
        </div>
      </>
    );
  }

  const showSearchBar = visibleNodes.length > 1 || searchQuery.trim().length > 0 || favoritesOnly;
  const comparePreselect = orderedUuids.slice(0, 4);
  const compareHref =
    comparePreselect.length < 2
      ? "/compare"
      : `/compare?nodes=${encodeURIComponent(comparePreselect.join(","))}`;

  return (
    <>
      {homeHeader}
      <span className="sr-only" role="status">{orderStatus}</span>
      {orderError && (
        <div className="home-filter-order-error" role="alert">{orderError}</div>
      )}
      {(showGroupTabs || showHomeSort) && (
        // 分组标签落首列、排序钉在末列右侧；窄屏时两者保持在同一控件栏内。
        <div className={controlsWrapClassName} style={controlsStyle}>
          {showGroupTabs && (
            <GroupTabs
              groups={groupOptions}
              selectedGroup={selectedGroup}
              onSelectGroup={setSelectedGroup}
              canReorder={filterReorderingEnabled}
              onReorder={reorderGroups}
            />
          )}
          {showHomeSort && <HomeSortControl state={sort} showPrice={costsVisible} />}
        </div>
      )}
      {showRegionBar ? (
        <RegionTabs
          regions={regionOptions}
          selectedRegion={selectedRegion}
          onSelectRegion={setSelectedRegion}
          canReorder={filterReorderingEnabled}
          onReorder={reorderRegions}
          trailing={showRouteCity ? <HomeRouteCityControl /> : undefined}
        />
      ) : showRouteCity ? (
        <section className="home-region-bar home-route-city-bar" aria-label="回程探测城市">
          <HomeRouteCityControl />
        </section>
      ) : null}
      {showSearchBar && (
        <HomeSearchBar
          query={searchQuery}
          onQueryChange={setSearchQuery}
          favoritesOnly={favoritesOnly}
          onToggleFavoritesOnly={() => setFavoritesOnly((prev) => !prev)}
          favoritesCount={favoritesCount}
          matchedCount={orderedUuids.length}
          totalCount={visibleNodes.length}
          compareHref={compareHref}
        />
      )}
      {orderedUuids.length === 0 ? (
        <div className="flex min-h-[28vh] flex-col items-center justify-center gap-2.5 text-center text-[var(--text-tertiary)]">
          <span className="text-[14px] text-[var(--text-secondary)]">
            {favoritesOnly ? "当前筛选下没有已收藏的节点" : "没有匹配当前搜索条件的节点"}
          </span>
          <button
            type="button"
            onClick={() => {
              setSearchQuery("");
              setFavoritesOnly(false);
            }}
            className="home-search-pill is-active"
          >
            重置筛选
          </button>
        </div>
      ) : isList ? (
        <NodeListView uuids={orderedUuids} showCosts={costsVisible} />
      ) : showTrafficPopover ? (
        <TodayTrafficStatsProvider uuids={trafficUuids}>
          {gridElement}
        </TodayTrafficStatsProvider>
      ) : (
        gridElement
      )}
    </>
  );
}
