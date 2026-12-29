import type { ThemeSettings } from "@/types/komari";
import { normalizeTrafficResetDays } from "@/utils/trafficReset";
import {
  DEFAULT_BACKGROUND_ALIGNMENT,
  DEFAULT_BACKGROUND_VIDEO_URL,
  DEFAULT_SURFACE_OPACITY,
  normalizeBackgroundAlignment,
  normalizeBackgroundUrl,
  normalizeBackgroundVideoUrl,
  normalizeSurfaceOpacity,
} from "@/utils/background";
import {
  DEFAULT_COST_RATE_API_URL,
  normalizeCostIgnoredNodes,
  normalizeCostPremiums,
  normalizeCostRateApiUrl,
  type CostPremiumEntry,
} from "@/utils/cost";
import { normalizeNodeIdentityList } from "@/utils/nodeIdentity";
import { parseTransitRoute } from "@/utils/transitRoute";
import {
  DEFAULT_UNLOCK_PLATFORMS,
  normalizeUnlockPlatforms,
  parseUnlockTag,
  type UnlockPlatformId,
} from "@/utils/unlockBadges";
import {
  normalizeIpPurityResults,
  type IpPurityResults,
} from "@/utils/ipPurity";
import { normalizeHomeGroupOrder, normalizeHomeRegionOrder } from "@/utils/homeNodes";
import {
  HOME_SORT_NATURAL_DIRECTION,
  isHomeSortDirection,
  isHomeSortField,
  type HomeSortDirection,
  type HomeSortField,
} from "@/utils/homeSort";
import {
  enabledHomepageMultiPingTaskIds,
  normalizeHomepageMultiPingLines,
  normalizeHomepageMultiPingNodeTaskIds,
  normalizeHomepagePingTaskBindings,
  type HomepageMultiPingLine,
  type HomepageMultiPingNodeTaskIds,
  type HomepagePingTaskBindings,
} from "@/utils/pingTasks";
import {
  normalizeNodeMerchantLinks,
  type NodeMerchantLinks,
} from "@/utils/merchantLinks";
import {
  normalizeCardSurfacePreset,
  normalizeMultiPingChartStyle,
  type CardSurfacePreset,
  type MultiPingChartStyle,
} from "@/utils/surfacePresets";
import {
  normalizeDisplayTimeZone,
  SYSTEM_DISPLAY_TIME_ZONE,
  type DisplayTimeZone,
} from "@/utils/timeDisplay";
import {
  normalizeOutboundRouteResults,
  normalizeOutboundRouteSources,
  type OutboundRouteResults,
  type OutboundRouteSource,
} from "@/utils/outboundRoute";
import {
  DEFAULT_ALERT_THRESHOLD_CONFIG,
  DEFAULT_PROBE_AUTO_COOLDOWN_MINUTES,
  DEFAULT_PROBE_AUTO_ENABLED,
  DEFAULT_PROBE_AUTO_INTERVAL_HOURS,
  DEFAULT_PROBE_AUTO_MISSING_ONLY,
  normalizeAlertMaintenanceNodes,
  normalizeAlertThresholdOverrides,
  normalizeAlertThresholds,
  normalizeProbeAutoCooldownMinutes,
  normalizeProbeAutoEnabled,
  normalizeProbeAutoIntervalHours,
  normalizeProbeAutoMissingOnly,
  type AlertThresholdConfig,
  type AlertThresholdOverrides,
  type ProbeAutoIntervals,
  type ProbeAutoMissingOnly,
  type ProbeAutoToggles,
} from "@/utils/alertSettings";

export type Appearance = "system" | "light" | "dark";
export type NodeViewMode = "large" | "compact" | "mini" | "list";
export type BackgroundMediaType = "image" | "video";
export type AmbientEffect =
  | "sakura"
  | "rain"
  | "snow"
  | "leaves"
  | "confetti"
  | "fireworks";

export const AMBIENT_EFFECTS: readonly AmbientEffect[] = [
  "sakura",
  "rain",
  "snow",
  "leaves",
  "confetti",
  "fireworks",
];

export type RouteProbeCitySetting = "beijing" | "shanghai" | "guangzhou";

/** 每台节点按探测地区保存的结果：北京/上海/广东各一条 transit-route 标签。 */
export type RouteProbeCityResults = Partial<Record<RouteProbeCitySetting, string>>;
export type RouteProbeResults = Record<string, RouteProbeCityResults>;

export const ROUTE_PROBE_CITIES: RouteProbeCitySetting[] = [
  "beijing",
  "shanghai",
  "guangzhou",
];

export interface ResolvedThemeSettings {
  defaultAppearance: Appearance;
  desktopNodeViewMode: NodeViewMode;
  mobileNodeViewMode: NodeViewMode;
  enableAdminButton: boolean;
  hideAdminEntryWhenLoggedOut: boolean;
  showPingChart: boolean;
  /** 多线路延迟/丢包的字图样式：柱条（默认）或折线。 */
  multiPingChartStyle: MultiPingChartStyle;
  homepagePingBindings: HomepagePingTaskBindings;
  enableHomepageMultiPing: boolean;
  /** 管理页编辑的完整线路列表(含已关闭的线路)。 */
  homepageMultiPingLines: HomepageMultiPingLine[];
  /** 首页消费方使用的线路:只含已启用的线路,保持配置顺序。 */
  homepageMultiPingTaskIds: number[];
  homepageMultiPingNodeTaskIds: HomepageMultiPingNodeTaskIds;
  fakePingForUnbound: boolean;
  enableHomeHeaderAutoHide: boolean;
  homeHeaderVisibleSeconds: number;
  showHomeOverview: boolean;
  showGroupTabs: boolean;
  showRegionBar: boolean;
  showCardGroup: boolean;
  homeGroupOrder: string[];
  homeRegionOrder: string[];
  enableHomeSort: boolean;
  homeSortField: HomeSortField;
  homeSortDirection: HomeSortDirection;
  showCostsToGuests: boolean;
  showCostSummary: boolean;
  showCostSummaryFloatingButton: boolean;
  showOverviewRatings: boolean;
  showTrafficRating: boolean;
  showBandwidthRating: boolean;
  showAssetRating: boolean;
  trafficRatingLabels: string;
  bandwidthRatingLabels: string;
  assetRatingLabels: string;
  compactShowTrafficTotal: boolean;
  compactShowBilling: boolean;
  compactShowUptime: boolean;
  showConnections: boolean;
  showTodayTrafficPopover: boolean;
  showMerchantLinks: boolean;
  nodeMerchantLinks: NodeMerchantLinks;
  routeProbeResults: RouteProbeResults;
  routeProbeAutoEnabled: boolean;
  routeProbeCity: RouteProbeCitySetting;
  routeProbeLastRunAt: number;
  /** 卡片上是否渲染 IP 解锁徽标（无数据时自动不渲染）。 */
  enableUnlockBadges: boolean;
  /** 主题设置里持久化保存的节点 IP 解锁记录（原生检测 / 手动编辑）。 */
  unlockResults: Record<string, string>;
  /** 节点卡片展示的解锁平台白名单，默认 YT / NF / D+ / GPT / TT / PV。 */
  unlockBadgePlatforms: UnlockPlatformId[];
  /** 上次原生远程检测的时间戳（毫秒）。 */
  unlockProbeLastRunAt: number;
  /** 是否在节点卡片 V4/V6 徽标上展示 IP 纯净度评分与悬停详情。 */
  enableIpPurityBadges: boolean;
  /** 主题设置里持久化保存的节点 IPv4 / IPv6 纯净度评分记录（脱敏，不含真实 IP）。 */
  ipPurityResults: IpPurityResults;
  /** 上次 IP 纯净度检测时间戳（毫秒）。 */
  ipPurityProbeLastRunAt: number;
  trafficResetDays: Record<string, number>;
  hiddenNodes: string[];
  costIgnoredNodes: string[];
  costPremiums: Record<string, CostPremiumEntry>;
  costRateApiUrl: string;
  enableBackgroundImage: boolean;
  enableMapBackground: boolean;
  backgroundMediaType: BackgroundMediaType;
  backgroundImage: string;
  backgroundImageMobile: string;
  backgroundVideo: string;
  backgroundVideoDark: string;
  backgroundAlignment: string;
  surfaceOpacity: number;
  /** 卡片表面材质预设；经典为本版之前的默认外观。 */
  cardSurfacePreset: CardSurfacePreset;
  enableAmbientEffect: boolean;
  ambientEffect: AmbientEffect;
  displayTimeZone: DisplayTimeZone;
  outboundRouteSources: OutboundRouteSource[];
  outboundRouteResults: OutboundRouteResults;
  outboundRouteProbeLastRunAt: number;
  /** 告警阈值（全局默认），节点/分组覆盖见 alertThresholdOverrides。 */
  alertThresholds: AlertThresholdConfig;
  /** 覆盖表：键为节点 UUID 或 `group:<分组名>`。 */
  alertThresholdOverrides: AlertThresholdOverrides;
  /** 维护中的节点（名称 / UUID）：不参与告警记录。 */
  alertMaintenanceNodes: string[];
  /** 除回程路由外的三类探测是否自动执行（回程仍由 routeProbeAutoEnabled 控制）。 */
  probeAutoEnabled: ProbeAutoToggles;
  probeAutoIntervalHours: ProbeAutoIntervals;
  probeAutoMissingOnly: ProbeAutoMissingOnly;
  probeAutoCooldownMinutes: number;
}

export const DEFAULT_THEME_SETTINGS: ResolvedThemeSettings = {
  defaultAppearance: "system",
  desktopNodeViewMode: "large",
  mobileNodeViewMode: "compact",
  enableAdminButton: true,
  hideAdminEntryWhenLoggedOut: false,
  showPingChart: true,
  multiPingChartStyle: "bars",
  homepagePingBindings: {},
  enableHomepageMultiPing: false,
  homepageMultiPingLines: [],
  homepageMultiPingTaskIds: [],
  homepageMultiPingNodeTaskIds: {},
  fakePingForUnbound: false,
  enableHomeHeaderAutoHide: false,
  homeHeaderVisibleSeconds: 10,
  showHomeOverview: true,
  showGroupTabs: true,
  showRegionBar: true,
  showCardGroup: true,
  homeGroupOrder: [],
  homeRegionOrder: [],
  enableHomeSort: true,
  homeSortField: "default",
  homeSortDirection: HOME_SORT_NATURAL_DIRECTION.default,
  showCostsToGuests: true,
  showCostSummary: true,
  showCostSummaryFloatingButton: true,
  showOverviewRatings: true,
  showTrafficRating: true,
  showBandwidthRating: true,
  showAssetRating: true,
  trafficRatingLabels: "",
  bandwidthRatingLabels: "",
  assetRatingLabels: "",
  compactShowTrafficTotal: true,
  compactShowBilling: true,
  compactShowUptime: true,
  showConnections: false,
  showTodayTrafficPopover: true,
  showMerchantLinks: false,
  nodeMerchantLinks: {},
  routeProbeResults: {},
  routeProbeAutoEnabled: true,
  routeProbeCity: "beijing",
  routeProbeLastRunAt: 0,
  enableUnlockBadges: true,
  unlockResults: {},
  unlockBadgePlatforms: [...DEFAULT_UNLOCK_PLATFORMS],
  unlockProbeLastRunAt: 0,
  enableIpPurityBadges: true,
  ipPurityResults: {},
  ipPurityProbeLastRunAt: 0,
  trafficResetDays: {},
  hiddenNodes: [],
  costIgnoredNodes: [],
  costPremiums: {},
  costRateApiUrl: DEFAULT_COST_RATE_API_URL,
  enableBackgroundImage: true,
  enableMapBackground: false,
  backgroundMediaType: "image",
  backgroundImage: "",
  backgroundImageMobile: "",
  backgroundVideo: DEFAULT_BACKGROUND_VIDEO_URL,
  backgroundVideoDark: "",
  backgroundAlignment: DEFAULT_BACKGROUND_ALIGNMENT,
  surfaceOpacity: DEFAULT_SURFACE_OPACITY,
  cardSurfacePreset: "classic",
  enableAmbientEffect: false,
  ambientEffect: "sakura",
  displayTimeZone: SYSTEM_DISPLAY_TIME_ZONE,
  outboundRouteSources: [],
  outboundRouteResults: {},
  outboundRouteProbeLastRunAt: 0,
  alertThresholds: { ...DEFAULT_ALERT_THRESHOLD_CONFIG },
  alertThresholdOverrides: {},
  alertMaintenanceNodes: [],
  probeAutoEnabled: { ...DEFAULT_PROBE_AUTO_ENABLED },
  probeAutoIntervalHours: { ...DEFAULT_PROBE_AUTO_INTERVAL_HOURS },
  probeAutoMissingOnly: { ...DEFAULT_PROBE_AUTO_MISSING_ONLY },
  probeAutoCooldownMinutes: DEFAULT_PROBE_AUTO_COOLDOWN_MINUTES,
};

export function isAppearance(value: unknown): value is Appearance {
  return value === "system" || value === "light" || value === "dark";
}

function normalizeAppearance(
  value: unknown,
  fallback: Appearance = DEFAULT_THEME_SETTINGS.defaultAppearance,
): Appearance {
  return isAppearance(value) ? value : fallback;
}

export function isNodeViewMode(value: unknown): value is NodeViewMode {
  return value === "large" || value === "compact" || value === "mini" || value === "list";
}

function normalizeNodeViewMode(
  value: unknown,
  fallback: NodeViewMode,
): NodeViewMode {
  if (isNodeViewMode(value)) return value;
  // 未知旧字符串统一落到小卡，避免升级后出现无选中项。
  return typeof value === "string" && value.length > 0 ? "compact" : fallback;
}

// 列表档仅桌面可用(见 useViewMode 的 MOBILE_VIEW_MODES)。移动端即便配置里存了 "list"
// (历史值/外部写入)也归一化回默认档,避免管理页无选中项、首页又强制回落 compact 的不一致。
function normalizeMobileNodeViewMode(
  value: unknown,
  fallback: NodeViewMode,
): NodeViewMode {
  const mode = normalizeNodeViewMode(value, fallback);
  return mode === "list" ? fallback : mode;
}

function enabledUnlessFalse(value: unknown) {
  return value !== false;
}

export function normalizeHomeHeaderVisibleSeconds(value: unknown) {
  const seconds =
    typeof value === "number"
      ? value
      : typeof value === "string"
        ? Number.parseFloat(value)
        : Number.NaN;
  if (!Number.isFinite(seconds)) return DEFAULT_THEME_SETTINGS.homeHeaderVisibleSeconds;
  return Math.min(3600, Math.max(1, Math.round(seconds)));
}

export function shouldShowAdminEntry(
  settings: Pick<
    ResolvedThemeSettings,
    "enableAdminButton" | "hideAdminEntryWhenLoggedOut"
  >,
  loggedIn: boolean,
) {
  // enableAdminButton 是旧版隐藏字段，继续保留其全局禁用语义；新设置只对未登录访客生效。
  return (
    settings.enableAdminButton &&
    (loggedIn || !settings.hideAdminEntryWhenLoggedOut)
  );
}

export function canViewCosts(
  settings: Pick<ResolvedThemeSettings, "showCostsToGuests">,
  loggedIn: boolean,
) {
  return loggedIn || settings.showCostsToGuests;
}

function normalizePlainText(value: unknown) {
  return typeof value === "string" ? value : "";
}

const ROUTE_PROBE_RESULT_LIMIT = 200;
const UNLOCK_RESULT_LIMIT = 200;

function normalizeUnlockResults(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const results: Record<string, string> = {};
  let accepted = 0;
  for (const [uuid, raw] of Object.entries(value as Record<string, unknown>)) {
    if (accepted >= UNLOCK_RESULT_LIMIT) break;
    const id = uuid.trim();
    if (!id || typeof raw !== "string") continue;
    const tag = raw.trim();
    if (tag.length > 512) continue;
    if (!parseUnlockTag(tag)) continue;
    results[id] = tag;
    accepted += 1;
  }
  return results;
}

function normalizeRouteProbeCity(value: unknown): RouteProbeCitySetting {
  return typeof value === "string" &&
    (ROUTE_PROBE_CITIES as string[]).includes(value)
    ? (value as RouteProbeCitySetting)
    : "beijing";
}

function normalizeRouteProbeTag(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const tag = value.trim();
  if (tag.length > 512) return null;
  if (!parseTransitRoute(tag)) return null;
  return tag;
}

/**
 * 主题数据里的回程结果：只保留格式合法、能解析出线路的条目。
 *
 * 旧版是「节点 → 一条标签」，读取时归到默认城市；新版是「节点 → 城市 → 标签」。
 */
function normalizeRouteProbeResults(
  value: unknown,
  fallbackCity: RouteProbeCitySetting,
): RouteProbeResults {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};

  const results: RouteProbeResults = {};
  let accepted = 0;
  for (const [uuid, raw] of Object.entries(value as Record<string, unknown>)) {
    if (accepted >= ROUTE_PROBE_RESULT_LIMIT) break;
    const id = uuid.trim();
    if (!id) continue;

    if (typeof raw === "string") {
      const tag = normalizeRouteProbeTag(raw);
      if (!tag) continue;
      results[id] = { [fallbackCity]: tag };
      accepted += 1;
      continue;
    }

    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const entry: RouteProbeCityResults = {};
    for (const city of ROUTE_PROBE_CITIES) {
      const tag = normalizeRouteProbeTag((raw as Record<string, unknown>)[city]);
      if (tag) entry[city] = tag;
    }
    if (Object.keys(entry).length === 0) continue;
    results[id] = entry;
    accepted += 1;
  }
  return results;
}

function normalizeBackgroundMediaType(value: unknown): BackgroundMediaType {
  return value === "video" ? "video" : "image";
}

export function isAmbientEffect(value: unknown): value is AmbientEffect {
  return typeof value === "string" && AMBIENT_EFFECTS.includes(value as AmbientEffect);
}

function normalizeAmbientEffect(value: unknown): AmbientEffect {
  return isAmbientEffect(value) ? value : DEFAULT_THEME_SETTINGS.ambientEffect;
}

// 管理员默认排序:字段非法回落 default;方向非法时回落该字段的自然方向(文本升、数值降)。
function normalizeHomeSortDefault(
  field: unknown,
  direction: unknown,
): { homeSortField: HomeSortField; homeSortDirection: HomeSortDirection } {
  const homeSortField = isHomeSortField(field) ? field : "default";
  return {
    homeSortField,
    homeSortDirection: isHomeSortDirection(direction)
      ? direction
      : HOME_SORT_NATURAL_DIRECTION[homeSortField],
  };
}

export function normalizeThemeSettings(
  settings: (ThemeSettings & Record<string, unknown>) | null | undefined,
): ResolvedThemeSettings {
  // 新版按「线路 + 开关」存储;旧版只有 homepageMultiPingTaskIds,读取时升格为全部启用。
  const homepageMultiPingLines = normalizeHomepageMultiPingLines(
    settings?.homepageMultiPingLines ?? settings?.homepageMultiPingTaskIds,
  );
  const routeProbeCity = normalizeRouteProbeCity(settings?.routeProbeCity);
  return {
    defaultAppearance: normalizeAppearance(settings?.defaultAppearance),
    desktopNodeViewMode: normalizeNodeViewMode(
      settings?.desktopNodeViewMode,
      DEFAULT_THEME_SETTINGS.desktopNodeViewMode,
    ),
    mobileNodeViewMode: normalizeMobileNodeViewMode(
      settings?.mobileNodeViewMode,
      DEFAULT_THEME_SETTINGS.mobileNodeViewMode,
    ),
    enableAdminButton: enabledUnlessFalse(settings?.enableAdminButton),
    hideAdminEntryWhenLoggedOut:
      settings?.hideAdminEntryWhenLoggedOut === true,
    showPingChart: enabledUnlessFalse(settings?.showPingChart),
    multiPingChartStyle: normalizeMultiPingChartStyle(settings?.multiPingChartStyle),
    homepagePingBindings: normalizeHomepagePingTaskBindings(settings?.homepagePingBindings),
    // 保留开关原值，让管理页能呈现并修复不完整配置；首页消费方仅在至少一条线路启用时生效。
    enableHomepageMultiPing: settings?.enableHomepageMultiPing === true,
    homepageMultiPingLines,
    homepageMultiPingTaskIds: enabledHomepageMultiPingTaskIds(homepageMultiPingLines),
    homepageMultiPingNodeTaskIds: normalizeHomepageMultiPingNodeTaskIds(
      settings?.homepageMultiPingNodeTaskIds,
    ),
    // 默认关闭(需手动开启):给访客展示的是模拟数据,必须由站长显式决定。
    fakePingForUnbound: settings?.fakePingForUnbound === true,
    enableHomeHeaderAutoHide: settings?.enableHomeHeaderAutoHide === true,
    homeHeaderVisibleSeconds: normalizeHomeHeaderVisibleSeconds(
      settings?.homeHeaderVisibleSeconds,
    ),
    showHomeOverview: enabledUnlessFalse(settings?.showHomeOverview),
    showGroupTabs: enabledUnlessFalse(settings?.showGroupTabs),
    showRegionBar: enabledUnlessFalse(settings?.showRegionBar),
    showCardGroup: enabledUnlessFalse(settings?.showCardGroup),
    homeGroupOrder: normalizeHomeGroupOrder(settings?.homeGroupOrder),
    homeRegionOrder: normalizeHomeRegionOrder(settings?.homeRegionOrder),
    enableHomeSort: enabledUnlessFalse(settings?.enableHomeSort),
    ...normalizeHomeSortDefault(settings?.homeSortField, settings?.homeSortDirection),
    // 默认公开以保持存量站点升级后的展示行为；站长可显式关闭访客费用展示。
    showCostsToGuests: enabledUnlessFalse(settings?.showCostsToGuests),
    showCostSummary: enabledUnlessFalse(settings?.showCostSummary),
    showCostSummaryFloatingButton: enabledUnlessFalse(settings?.showCostSummaryFloatingButton),
    showOverviewRatings: enabledUnlessFalse(settings?.showOverviewRatings),
    showTrafficRating: enabledUnlessFalse(settings?.showTrafficRating),
    showBandwidthRating: enabledUnlessFalse(settings?.showBandwidthRating),
    showAssetRating: enabledUnlessFalse(settings?.showAssetRating),
    trafficRatingLabels: normalizePlainText(settings?.trafficRatingLabels),
    bandwidthRatingLabels: normalizePlainText(settings?.bandwidthRatingLabels),
    assetRatingLabels: normalizePlainText(settings?.assetRatingLabels),
    compactShowTrafficTotal: enabledUnlessFalse(settings?.compactShowTrafficTotal),
    compactShowBilling: enabledUnlessFalse(settings?.compactShowBilling),
    compactShowUptime: enabledUnlessFalse(settings?.compactShowUptime),
    // 默认关闭(需手动开启):连接数是个小众指标,很多 agent 也不上报,所以只在显式启用时才显示。
    showConnections: settings?.showConnections === true,
    showTodayTrafficPopover: enabledUnlessFalse(settings?.showTodayTrafficPopover),
    // 默认关闭：只有站长显式开启后，卡片标题操作区才展示商家入口。
    showMerchantLinks: settings?.showMerchantLinks === true,
    nodeMerchantLinks: normalizeNodeMerchantLinks(settings?.nodeMerchantLinks),
    routeProbeResults: normalizeRouteProbeResults(settings?.routeProbeResults, routeProbeCity),
    routeProbeAutoEnabled: settings?.routeProbeAutoEnabled !== false,
    routeProbeCity,
    routeProbeLastRunAt:
      typeof settings?.routeProbeLastRunAt === "number" && Number.isFinite(settings.routeProbeLastRunAt)
        ? Math.max(0, Math.floor(settings.routeProbeLastRunAt))
        : 0,
    // 默认开：没有解锁记录时本来就不会渲染，开着不会影响存量站点。
    enableUnlockBadges: enabledUnlessFalse(settings?.enableUnlockBadges),
    unlockResults: normalizeUnlockResults(settings?.unlockResults),
    unlockBadgePlatforms: normalizeUnlockPlatforms(settings?.unlockBadgePlatforms),
    unlockProbeLastRunAt:
      typeof settings?.unlockProbeLastRunAt === "number" &&
      Number.isFinite(settings.unlockProbeLastRunAt)
        ? Math.max(0, Math.floor(settings.unlockProbeLastRunAt))
        : 0,
    enableIpPurityBadges: enabledUnlessFalse(settings?.enableIpPurityBadges),
    ipPurityResults: normalizeIpPurityResults(settings?.ipPurityResults),
    ipPurityProbeLastRunAt:
      typeof settings?.ipPurityProbeLastRunAt === "number" &&
      Number.isFinite(settings.ipPurityProbeLastRunAt)
        ? Math.max(0, Math.floor(settings.ipPurityProbeLastRunAt))
        : 0,
    trafficResetDays: normalizeTrafficResetDays(settings?.trafficResetDays),
    hiddenNodes: normalizeNodeIdentityList(settings?.hiddenNodes),
    costIgnoredNodes: normalizeCostIgnoredNodes(settings?.costIgnoredNodes),
    costPremiums: normalizeCostPremiums(settings?.costPremiums),
    costRateApiUrl: normalizeCostRateApiUrl(settings?.costRateApiUrl),
    // 默认开:让已配置背景图的存量站点升级后行为不变;关闭 = 保留 URL 但不加载背景图。
    enableBackgroundImage: enabledUnlessFalse(settings?.enableBackgroundImage),
    enableMapBackground: settings?.enableMapBackground === true,
    backgroundMediaType: normalizeBackgroundMediaType(settings?.backgroundMediaType),
    backgroundImage: normalizeBackgroundUrl(settings?.backgroundImage),
    backgroundImageMobile: normalizeBackgroundUrl(settings?.backgroundImageMobile),
    backgroundVideo:
      normalizeBackgroundVideoUrl(settings?.backgroundVideo) || DEFAULT_BACKGROUND_VIDEO_URL,
    backgroundVideoDark: normalizeBackgroundVideoUrl(settings?.backgroundVideoDark),
    backgroundAlignment: normalizeBackgroundAlignment(settings?.backgroundAlignment),
    surfaceOpacity: normalizeSurfaceOpacity(settings?.surfaceOpacity),
    cardSurfacePreset: normalizeCardSurfacePreset(settings?.cardSurfacePreset),
    // 环境动效默认关闭；保存的预设仍会保留，方便站长关闭后再次开启。
    enableAmbientEffect: settings?.enableAmbientEffect === true,
    ambientEffect: normalizeAmbientEffect(settings?.ambientEffect),
    displayTimeZone: normalizeDisplayTimeZone(settings?.displayTimeZone),
    outboundRouteSources: normalizeOutboundRouteSources(settings?.outboundRouteSources),
    outboundRouteResults: normalizeOutboundRouteResults(settings?.outboundRouteResults),
    outboundRouteProbeLastRunAt:
      typeof settings?.outboundRouteProbeLastRunAt === "number" &&
      Number.isFinite(settings.outboundRouteProbeLastRunAt)
        ? Math.max(0, Math.floor(settings.outboundRouteProbeLastRunAt))
        : 0,
    alertThresholds: normalizeAlertThresholds(settings?.alertThresholds),
    alertThresholdOverrides: normalizeAlertThresholdOverrides(
      settings?.alertThresholdOverrides,
    ),
    alertMaintenanceNodes: normalizeAlertMaintenanceNodes(settings?.alertMaintenanceNodes),
    probeAutoEnabled: normalizeProbeAutoEnabled(settings?.probeAutoEnabled),
    probeAutoIntervalHours: normalizeProbeAutoIntervalHours(settings?.probeAutoIntervalHours),
    probeAutoMissingOnly: normalizeProbeAutoMissingOnly(settings?.probeAutoMissingOnly),
    probeAutoCooldownMinutes: normalizeProbeAutoCooldownMinutes(
      settings?.probeAutoCooldownMinutes,
    ),
  };
}
