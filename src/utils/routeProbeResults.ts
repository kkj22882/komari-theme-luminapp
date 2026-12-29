/**
 * 三网回程结果按「探测城市」分开保存后的合并与可用性判断。
 *
 * 主题设置里的结构是 `{ [uuid]: { beijing?: tag, shanghai?: tag, guangzhou?: tag } }`；
 * 旧版单条字符串会在 normalizeThemeSettings 里迁移到默认城市。
 */
import {
  ROUTE_PROBE_CITIES,
  type RouteProbeCitySetting,
  type RouteProbeResults,
} from "@/utils/themeSettings";

/** 城市在界面上的短名与全名。 */
export const ROUTE_PROBE_CITY_LABELS: Record<
  RouteProbeCitySetting,
  { short: string; full: string }
> = {
  beijing: { short: "北", full: "北京" },
  shanghai: { short: "上", full: "上海" },
  guangzhou: { short: "广", full: "广东" },
};

/** 把某个城市这一轮的结果合并进整体结果，不覆盖其他城市。 */
export function mergeRouteProbeCityResults(
  current: RouteProbeResults,
  city: RouteProbeCitySetting,
  updated: Record<string, string>,
): RouteProbeResults {
  const next: RouteProbeResults = { ...current };
  for (const [uuid, tag] of Object.entries(updated)) {
    const id = uuid.trim();
    if (!id || !tag) continue;
    next[id] = { ...(next[id] ?? {}), [city]: tag };
  }
  return next;
}

/** 至少有一台节点在这个城市有结果，才让这个城市出现在切换器里。 */
export function hasRouteProbeCityResults(
  results: RouteProbeResults,
  city: RouteProbeCitySetting,
): boolean {
  return Object.values(results).some((entry) => Boolean(entry?.[city]));
}

export function routeProbeCityAvailability(
  results: RouteProbeResults,
): RouteProbeCitySetting[] {
  return ROUTE_PROBE_CITIES.filter((city) => hasRouteProbeCityResults(results, city));
}
