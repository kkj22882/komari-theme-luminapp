import {
  DEFAULT_THEME_SETTINGS,
  type ResolvedThemeSettings,
} from "@/utils/themeSettings";

export const THEME_BACKUP_FORMAT = "komari-theme-luminapp-settings";
export const THEME_BACKUP_VERSION = 1;
const PRESET_STORAGE_KEY = "luminapp:theme-presets:v1";
const MAX_PRESETS = 20;
const DANGEROUS_KEYS = new Set(["__proto__", "constructor", "prototype"]);

type SettingsRecord = Record<string, unknown>;

export interface ParsedThemeBackup {
  settings: SettingsRecord;
  warnings: string[];
}

export interface ThemeBackupDiff {
  added: string[];
  changed: string[];
  removed: string[];
  unchanged: string[];
}

export interface ThemeSettingModule {
  id: string;
  label: string;
  description: string;
  keys: readonly (keyof ResolvedThemeSettings)[];
}

export interface ThemePreset {
  id: string;
  name: string;
  createdAt: number;
  settings: SettingsRecord;
}

function isRecord(value: unknown): value is SettingsRecord {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function jsonClone<T>(value: T): T {
  if (value === undefined) return value;
  return JSON.parse(JSON.stringify(value)) as T;
}

function sanitizeSettingsRecord(settings: SettingsRecord): SettingsRecord {
  return Object.fromEntries(
    Object.entries(settings).filter(([key]) => !DANGEROUS_KEYS.has(key)),
  );
}

export function buildThemeBackup(settings: SettingsRecord): string {
  return JSON.stringify(
    {
      format: THEME_BACKUP_FORMAT,
      version: THEME_BACKUP_VERSION,
      exportedAt: new Date().toISOString(),
      settings,
    },
    null,
    2,
  );
}

export function parseThemeBackup(text: string): ParsedThemeBackup {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    throw new Error("文件不是有效的 JSON");
  }
  if (!isRecord(parsed)) {
    throw new Error("备份文件顶层必须是 JSON 对象");
  }

  const warnings: string[] = [];
  let source: unknown = parsed;
  if ("format" in parsed) {
    if (parsed.format !== THEME_BACKUP_FORMAT) {
      throw new Error("文件不是 LuminaPP 主题设置备份");
    }
    const version = typeof parsed.version === "number" ? parsed.version : 0;
    if (version > THEME_BACKUP_VERSION) {
      warnings.push("该文件由更新版本的主题导出，未知字段可能在当前版本被忽略");
    }
    if (!isRecord(parsed.settings)) {
      throw new Error("备份文件缺少 settings 对象");
    }
    source = parsed.settings;
  } else {
    warnings.push("文件没有主题备份格式标记，已按原始 theme_settings 对象读取");
  }

  if (!isRecord(source)) {
    throw new Error("备份文件中没有可导入的主题设置");
  }
  const entries = Object.entries(source);
  const dangerous = entries.filter(([key]) => DANGEROUS_KEYS.has(key)).map(([key]) => key);
  if (dangerous.length > 0) {
    warnings.push(`已忽略不安全的字段：${dangerous.join("、")}`);
  }
  const settings = sanitizeSettingsRecord(source);
  if (Object.keys(settings).length === 0) {
    throw new Error("备份文件中没有可导入的主题设置");
  }
  return { settings, warnings };
}

function valuesEqual(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

export function diffThemeSettings(
  current: SettingsRecord,
  incoming: SettingsRecord,
): ThemeBackupDiff {
  const added: string[] = [];
  const changed: string[] = [];
  const removed: string[] = [];
  const unchanged: string[] = [];
  for (const key of Object.keys(incoming)) {
    if (!(key in current)) added.push(key);
    else if (valuesEqual(current[key], incoming[key])) unchanged.push(key);
    else changed.push(key);
  }
  for (const key of Object.keys(current)) {
    if (!(key in incoming)) removed.push(key);
  }
  return { added, changed, removed, unchanged };
}

export const THEME_SETTING_MODULES: readonly ThemeSettingModule[] = [
  {
    id: "appearance",
    label: "外观与背景",
    description: "显示模式、卡片视图、背景媒体、毛玻璃强度、环境动效与显示时区。",
    keys: [
      "defaultAppearance",
      "desktopNodeViewMode",
      "mobileNodeViewMode",
      "enableBackgroundImage",
      "enableMapBackground",
      "backgroundMediaType",
      "backgroundImage",
      "backgroundImageMobile",
      "backgroundVideo",
      "backgroundVideoDark",
      "backgroundAlignment",
      "surfaceOpacity",
      "cardSurfacePreset",
      "enableAmbientEffect",
      "ambientEffect",
      "enableHomeHeaderAutoHide",
      "homeHeaderVisibleSeconds",
      "displayTimeZone",
    ],
  },
  {
    id: "home",
    label: "首页、卡片与 Ping",
    description: "首页总览、筛选与排序、卡片显示项、评级文字、隐藏节点及 Ping 线路绑定。",
    keys: [
      "enableAdminButton",
      "hideAdminEntryWhenLoggedOut",
      "showPingChart",
      "multiPingChartStyle",
      "homepagePingBindings",
      "enableHomepageMultiPing",
      "homepageMultiPingLines",
      "homepageMultiPingTaskIds",
      "homepageMultiPingNodeTaskIds",
      "fakePingForUnbound",
      "showHomeOverview",
      "showGroupTabs",
      "showRegionBar",
      "showCardGroup",
      "homeGroupOrder",
      "homeRegionOrder",
      "enableHomeSort",
      "homeSortField",
      "homeSortDirection",
      "showOverviewRatings",
      "showTrafficRating",
      "showBandwidthRating",
      "showAssetRating",
      "trafficRatingLabels",
      "bandwidthRatingLabels",
      "assetRatingLabels",
      "compactShowTrafficTotal",
      "compactShowBilling",
      "compactShowUptime",
      "showConnections",
      "showTodayTrafficPopover",
      "showMerchantLinks",
      "nodeMerchantLinks",
      "hiddenNodes",
    ],
  },
  {
    id: "assets",
    label: "费用、资产与流量重置",
    description: "访客费用可见性、费用入口、忽略节点、收购溢价、汇率地址与流量重置日。",
    keys: [
      "showCostsToGuests",
      "showCostSummary",
      "showCostSummaryFloatingButton",
      "costIgnoredNodes",
      "costPremiums",
      "costRateApiUrl",
      "trafficResetDays",
    ],
  },
  {
    id: "probes",
    label: "探针配置与探测结果",
    description:
      "回程/去程/解锁/IP 纯净度的开关、平台、探测源与已保存结果。恢复默认会清空所有已有探测结果。",
    keys: [
      "routeProbeResults",
      "routeProbeAutoEnabled",
      "routeProbeCity",
      "routeProbeLastRunAt",
      "probeAutoEnabled",
      "probeAutoIntervalHours",
      "probeAutoMissingOnly",
      "probeAutoCooldownMinutes",
      "enableUnlockBadges",
      "unlockResults",
      "unlockBadgePlatforms",
      "unlockProbeLastRunAt",
      "enableIpPurityBadges",
      "ipPurityResults",
      "ipPurityProbeLastRunAt",
      "outboundRouteSources",
      "outboundRouteResults",
      "outboundRouteProbeLastRunAt",
    ],
  },
];

export function getThemeSettingModule(moduleId: string) {
  return THEME_SETTING_MODULES.find((module) => module.id === moduleId);
}

/** 生成只包含指定模块默认值的 patch，用于按模块恢复默认。 */
export function buildModuleResetPatch(moduleId: string): SettingsRecord {
  const module = getThemeSettingModule(moduleId);
  if (!module) throw new Error("未知的设置模块");
  const patch: SettingsRecord = {};
  for (const key of module.keys) {
    patch[key] = jsonClone(DEFAULT_THEME_SETTINGS[key]);
  }
  return patch;
}

export function readThemePresets(): ThemePreset[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(PRESET_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is ThemePreset =>
          isRecord(item) &&
          typeof item.id === "string" &&
          typeof item.name === "string" &&
          typeof item.createdAt === "number" &&
          isRecord(item.settings),
      )
      .map((item) => ({
        ...item,
        settings: sanitizeSettingsRecord(item.settings),
      }))
      .slice(0, MAX_PRESETS);
  } catch {
    return [];
  }
}

function writeThemePresets(presets: ThemePreset[]) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(
    PRESET_STORAGE_KEY,
    JSON.stringify(presets.slice(0, MAX_PRESETS)),
  );
}

export function saveThemePreset(name: string, settings: SettingsRecord): ThemePreset[] {
  const trimmed = name.trim().slice(0, 40);
  if (!trimmed) throw new Error("请输入预设名称");
  const presets = readThemePresets();
  const preset: ThemePreset = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: trimmed,
    createdAt: Date.now(),
    settings: sanitizeSettingsRecord(jsonClone(settings)),
  };
  const next = [preset, ...presets].slice(0, MAX_PRESETS);
  writeThemePresets(next);
  return next;
}

export function deleteThemePreset(presetId: string): ThemePreset[] {
  const next = readThemePresets().filter((preset) => preset.id !== presetId);
  writeThemePresets(next);
  return next;
}
