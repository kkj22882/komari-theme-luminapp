import { useCallback, useMemo, useSyncExternalStore } from "react";
import { useThemeSettings } from "@/hooks/useThemeSettings";
import { routeProbeCityAvailability } from "@/utils/routeProbeResults";
import {
  ROUTE_PROBE_CITIES,
  type RouteProbeCitySetting,
} from "@/utils/themeSettings";

/** 只作用于当前标签页的查看偏好：切换城市不需要写回主题设置。 */
const ROUTE_CITY_STORAGE_KEY = "komaritheme:route-city";

let cachedOverride: RouteProbeCitySetting | null | undefined;
const listeners = new Set<() => void>();

function readStoredOverride(): RouteProbeCitySetting | null {
  try {
    const value = window.sessionStorage.getItem(ROUTE_CITY_STORAGE_KEY);
    return value && (ROUTE_PROBE_CITIES as string[]).includes(value)
      ? (value as RouteProbeCitySetting)
      : null;
  } catch {
    return null;
  }
}

function getOverrideSnapshot(): RouteProbeCitySetting | null {
  if (cachedOverride === undefined) cachedOverride = readStoredOverride();
  return cachedOverride;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function storeOverride(city: RouteProbeCitySetting | null) {
  cachedOverride = city;
  try {
    if (city) window.sessionStorage.setItem(ROUTE_CITY_STORAGE_KEY, city);
    else window.sessionStorage.removeItem(ROUTE_CITY_STORAGE_KEY);
  } catch {
    // sessionStorage 不可用时只影响本标签页的持久性。
  }
  for (const listener of listeners) listener();
}

/**
 * 回程线路的全局查看城市：默认跟随站长设置的 routeProbeCity，
 * 访客切换只存在 sessionStorage，不写回主题设置。
 */
export function useRouteCity() {
  const settings = useThemeSettings();
  const override = useSyncExternalStore(
    subscribe,
    getOverrideSnapshot,
    () => null,
  );
  const available = useMemo(
    () => routeProbeCityAvailability(settings.routeProbeResults),
    [settings.routeProbeResults],
  );
  const preferred = available.includes(settings.routeProbeCity)
    ? settings.routeProbeCity
    : (available[0] ?? settings.routeProbeCity);
  const city =
    override && available.includes(override) ? override : preferred;

  const setCity = useCallback(
    (next: RouteProbeCitySetting) => {
      storeOverride(next === preferred ? null : next);
    },
    [preferred],
  );

  return { city, setCity, available };
}
