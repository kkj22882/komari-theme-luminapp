import type { QueryClient } from "@tanstack/react-query";
import type { PublicConfig, ThemeSettings } from "@/types/komari";
import { enqueueThemeSettingsWrite } from "@/services/themeSettingsWriter";
import {
  mergeHomeOptionOrder,
  normalizeHomeGroupOrder,
  normalizeHomeRegionOrder,
  sortHomeGroupOptions,
} from "@/utils/homeNodes";

export type HomeFilterOrderField = "homeGroupOrder" | "homeRegionOrder";

export interface HomeFilterOrderChange {
  field: HomeFilterOrderField;
  visibleOrder: readonly string[];
  availableOrder: readonly string[];
}

export function buildHomeFilterOrderSettings(
  settings: (ThemeSettings & Record<string, unknown>) | null | undefined,
  { field, visibleOrder, availableOrder }: HomeFilterOrderChange,
): ThemeSettings & Record<string, unknown> {
  const normalize = field === "homeGroupOrder"
    ? normalizeHomeGroupOrder
    : normalizeHomeRegionOrder;
  const stored = normalize(settings?.[field]);
  // 首次在某个分组内排序时，也保留其他分组的地区在全站顺序里的位置。
  const available = sortHomeGroupOptions(normalize(availableOrder), stored);
  const completeOrder = mergeHomeOptionOrder(stored, available);
  return {
    ...settings,
    [field]: mergeHomeOptionOrder(completeOrder, normalize(visibleOrder)),
  };
}

export async function persistHomeFilterOrder(
  queryClient: QueryClient,
  config: PublicConfig,
  change: HomeFilterOrderChange,
): Promise<string[]> {
  // 与其他设置写入共用串行队列，在最新缓存上只合并排序字段。
  const saved = await enqueueThemeSettingsWrite(
    queryClient,
    config,
    (current) => {
      const next = buildHomeFilterOrderSettings(
        current as ThemeSettings & Record<string, unknown>,
        change,
      );
      return { [change.field]: next[change.field] };
    },
    { expectedTheme: config.theme },
  );
  if (!saved) {
    throw new Error("当前主题配置不可用，请刷新页面后重试。");
  }
  const order = saved[change.field];
  return Array.isArray(order) ? order.filter((item): item is string => typeof item === "string") : [];
}
