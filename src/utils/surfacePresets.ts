/**
 * v1.2.0 卡片表面预设与多线路图表样式。
 * 两者都是纯前端展示偏好：缺省值分别对应 v1.1.x 的经典表面与柱条，旧设置无需迁移。
 */

export const CARD_SURFACE_PRESET_IDS = ["classic", "frost", "tint", "contrast"] as const;
export type CardSurfacePreset = (typeof CARD_SURFACE_PRESET_IDS)[number];
export const DEFAULT_CARD_SURFACE_PRESET: CardSurfacePreset = "classic";

export interface CardSurfacePresetOption {
  value: CardSurfacePreset;
  label: string;
  description: string;
}

export const CARD_SURFACE_PRESET_OPTIONS: readonly CardSurfacePresetOption[] = [
  {
    value: "classic",
    label: "经典",
    description: "默认主题表面，随外观与卡片不透明度设置变化。",
  },
  {
    value: "frost",
    label: "霜瓷玻璃",
    description: "亮色霜白、暗色深空玻璃：细亮描边与顶部高光，不使用模糊滤镜。",
  },
  {
    value: "tint",
    label: "染色玻璃",
    description: "亮色晨雾暖白、暗色午夜蓝：表面带品牌冷色偏移，层级更柔和。",
  },
  {
    value: "contrast",
    label: "高对比",
    description: "实色表面、强描边、更小圆角与无阴影，适合低对比敏感或强光环境。",
  },
];

export const CARD_SURFACE_STORAGE_KEY = "komaritheme:surface";

export function isCardSurfacePreset(value: unknown): value is CardSurfacePreset {
  return (
    typeof value === "string" &&
    (CARD_SURFACE_PRESET_IDS as readonly string[]).includes(value)
  );
}

export function normalizeCardSurfacePreset(value: unknown): CardSurfacePreset {
  return isCardSurfacePreset(value) ? value : DEFAULT_CARD_SURFACE_PRESET;
}

export interface CardSurfacePresetSyncInput {
  cardSurfacePreset: CardSurfacePreset;
  isReady: boolean;
  isError: boolean;
  isPreviewDraft: boolean;
}

export interface CardSurfacePresetSyncPlan {
  preset: CardSurfacePreset;
  persist: boolean;
}

/**
 * 决定本轮配置应如何同步到 <html>：
 * - config 尚未到达（isReady=false）时原样保留内联脚本设置的首帧提示，不写 DOM / localStorage；
 * - config 读取失败时只把运行时回退值写到 DOM，不覆盖上次成功配置留下的持久提示；
 * - 草稿预览只影响当前页面的 DOM，不改写正常页面的 localStorage。
 */
export function planCardSurfacePresetSync(
  input: CardSurfacePresetSyncInput,
): CardSurfacePresetSyncPlan | null {
  if (!input.isReady) return null;
  return {
    preset: normalizeCardSurfacePreset(input.cardSurfacePreset),
    persist: !input.isError && !input.isPreviewDraft,
  };
}

/**
 * 把预设写到 `<html data-card-surface>`：classic 移除属性，让默认路径不挂任何覆盖块。
 * 同时写一份 localStorage 给 index.html 的首帧脚本读取，减少非经典预设刷新时的闪烁。
 * `persist=false` 只影响当前页面，供草稿预览或配置读取失败时使用。
 */
export function applyCardSurfacePreset(
  preset: CardSurfacePreset | unknown,
  options: { persist?: boolean } = {},
): void {
  if (typeof document === "undefined") return;
  const normalized = normalizeCardSurfacePreset(preset);
  const root = document.documentElement;
  if (normalized === DEFAULT_CARD_SURFACE_PRESET) {
    root.removeAttribute("data-card-surface");
  } else {
    root.setAttribute("data-card-surface", normalized);
  }
  if (options.persist !== false) {
    try {
      window.localStorage.setItem(CARD_SURFACE_STORAGE_KEY, normalized);
    } catch {
      // 无痕模式或存储配额受限时只影响首帧提示，不影响本次会话的预设生效。
    }
  }
}

export const MULTI_PING_CHART_STYLES = ["bars", "sparkline"] as const;
export type MultiPingChartStyle = (typeof MULTI_PING_CHART_STYLES)[number];
export const DEFAULT_MULTI_PING_CHART_STYLE: MultiPingChartStyle = "bars";

export interface MultiPingChartStyleOption {
  value: MultiPingChartStyle;
  label: string;
}

export const MULTI_PING_CHART_STYLE_OPTIONS: readonly MultiPingChartStyleOption[] = [
  { value: "bars", label: "柱条" },
  { value: "sparkline", label: "折线" },
];

export function normalizeMultiPingChartStyle(value: unknown): MultiPingChartStyle {
  return value === "sparkline" ? "sparkline" : DEFAULT_MULTI_PING_CHART_STYLE;
}
