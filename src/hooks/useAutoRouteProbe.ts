import { useEffect, useMemo, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { useAllNodeMeta, useNodeOnlineSummaries } from "@/hooks/useNode";
import {
  saveLatestThemeSettingsPatch,
  usePublicConfig,
} from "@/hooks/usePublicConfig";
import { useThemeSettings } from "@/hooks/useThemeSettings";
import { getCountryCodeFromRegion } from "@/utils/geo";
import { pickTransitRoute } from "@/utils/transitRoute";
import { mergeRouteProbeCityResults } from "@/utils/routeProbeResults";
import { useKomariExecAvailability } from "@/hooks/useKomariExecAvailability";
import {
  isServerExecUnsupported,
  pruneExpiredExecAvailability,
} from "@/services/komariExec";
import {
  normalizeThemeSettings,
  ROUTE_PROBE_CITIES,
  type RouteProbeCitySetting,
} from "@/utils/themeSettings";

function isWindowsOs(os: string | null | undefined): boolean {
  return Boolean(os && /\bwindows\b|^win(?:32|64)?\b/i.test(os.trim()));
}

const LOCK_KEY = "komaritheme:route-probe:auto-lock";
const LOCK_TTL_MS = 10 * 60 * 1000;

// 多个 effect 实例的自动补测依次执行：新实例排在前一轮（可能已被 abort）之后，
// 不会因为旧的模块级 running=true 直接丢失本轮。
let routeProbeRunQueue: Promise<void> = Promise.resolve();

function acquireLock(now: number): string | null {
  try {
    const raw = window.localStorage.getItem(LOCK_KEY);
    const last = Number(raw?.split(":")[0]);
    if (Number.isFinite(last) && last > 0 && now - last < LOCK_TTL_MS) return null;
    const token = `${now}:${Math.random().toString(36).slice(2)}`;
    window.localStorage.setItem(LOCK_KEY, token);
    return token;
  } catch {
    return `memory:${now}:${Math.random().toString(36).slice(2)}`;
  }
}

function releaseLock(token: string) {
  try {
    if (window.localStorage.getItem(LOCK_KEY) === token) {
      window.localStorage.removeItem(LOCK_KEY);
    }
  } catch {
    // localStorage 不可用时锁只存在于内存，无需释放。
  }
}

/**
 * 管理员打开站点时，对「某个城市超过 24 小时没探测、或从未探测」的在线境外节点自动补测。
 *
 * 支持双通道自动选择：
 * - 若站点安装了外置 transit-route-probe 插件则优先走插件队列；
 * - 未安装插件时自动回落为纯主题 Komari 原生远程探测（支持多系统与 Alpine）；
 * - 若原生远程执行需要 2FA，静默终止本轮并记冷却，留待管理员在设置页手动输入 2FA 后检测。
 */
export function useAutoRouteProbe() {
  const { data: me } = useAuth();
  const settings = useThemeSettings();
  const publicConfig = usePublicConfig();
  const queryClient = useQueryClient();
  const allMeta = useAllNodeMeta();
  const onlineSummaries = useNodeOnlineSummaries();
  const abortRef = useRef<AbortController | null>(null);
  const execAvailability = useKomariExecAvailability();

  const onlineByUuid = useMemo(() => {
    const map = new Map<string, boolean | null>();
    for (const summary of onlineSummaries) map.set(summary.uuid, summary.online);
    return map;
  }, [onlineSummaries]);

  const eligibleNodes = useMemo(
    () =>
      allMeta.filter(
        (node) =>
          !node.hidden &&
          getCountryCodeFromRegion(node.region) !== "CN" &&
          !isWindowsOs(node.os) &&
          onlineByUuid.get(node.uuid) === true &&
          // 已被确认禁用远程执行的节点不参与原生回程探测。
          !execAvailability.disabledClients[node.uuid],
      ),
    [allMeta, onlineByUuid, execAvailability.disabledClients],
  );

  // 每个城市各自挑「从未探测」或「该城市结果超过设定间隔」的节点；开启「仅补缺失结果」时只补从未探测的。
  const routeIntervalHours =
    settings.probeAutoIntervalHours.route > 0 ? settings.probeAutoIntervalHours.route : 24;
  const routeCooldownMinutes =
    settings.probeAutoCooldownMinutes >= 0 ? settings.probeAutoCooldownMinutes : 30;
  const routeMissingOnly = settings.probeAutoMissingOnly.route;

  const batches = useMemo(() => {
    const now = Date.now();
    const staleAfterMs = routeIntervalHours * 60 * 60 * 1000;
    return ROUTE_PROBE_CITIES.map((city: RouteProbeCitySetting) => {
      const uuids = eligibleNodes
        .filter((node) => {
          const route = pickTransitRoute(
            node.tags,
            settings.routeProbeResults[node.uuid]?.[city],
            now,
          );
          if (!route || route.measuredAt === null) return true;
          if (routeMissingOnly) return false;
          return now - route.measuredAt >= staleAfterMs;
        })
        .map((node) => node.uuid);
      return { city, uuids };
    }).filter((batch) => batch.uuids.length > 0);
  }, [eligibleNodes, routeIntervalHours, routeMissingOnly, settings.routeProbeResults]);
  const batchesKey = batches
    .map((batch) => `${batch.city}:${batch.uuids.join(",")}`)
    .join(";");

  useEffect(() => {
    if (!settings.isReady) return;
    if (me?.logged_in !== true) return;
    if (!settings.routeProbeAutoEnabled) return;

    const theme = publicConfig.data?.theme?.trim() ?? "";
    if (!theme) return;
    if (batches.length === 0) return;

    let cancelled = false;
    let queued = false;

    const execute = async () => {
      if (cancelled) return;
      if (document.visibilityState === "hidden") return;
      pruneExpiredExecAvailability();

      const now = Date.now();
      if (now - settings.routeProbeLastRunAt < routeCooldownMinutes * 60 * 1000) return;
      const lockToken = acquireLock(now);
      if (!lockToken) return;

      const controller = new AbortController();
      abortRef.current = controller;
      try {
        // 按需加载探测引擎，避免未登录访客或无需补测时将远程 shell 脚本打入首屏包。
        const {
          collectRouteProbeResults,
          filterClientsWithOnlineHelpers,
          getRouteProbeHealth,
          getRouteProbeRoster,
          RouteProbeTwoFactorError,
          runNativeRouteProbeBatch,
          runRouteProbeBatch,
        } = await import("@/services/routeProbe");
        if (controller.signal.aborted) return;

        const pluginAvailable = await getRouteProbeHealth(controller.signal)
          .then(() => true)
          .catch(() => false);

        // 插件模式下先按 roster 过滤出“助手在线”的节点：没有 helper 的节点入队只会变成
        // 永远没人领取的 queued job（线上已见 25 个此类积压）。roster 获取失败时退回不过滤。
        let pluginReadyClients: Set<string> | null = null;
        if (pluginAvailable) {
          const allUuids = [...new Set(batches.flatMap((batch) => batch.uuids))];
          pluginReadyClients = await getRouteProbeRoster(allUuids, controller.signal)
            .then((roster) => new Set(filterClientsWithOnlineHelpers(allUuids, roster)))
            .catch(() => null);
        }

        const updatesByCity: Array<{
          city: RouteProbeCitySetting;
          updated: Record<string, string>;
        }> = [];
        // 按节点禁用的已在 batches 里过滤；服务端不支持远程执行接口时原生回程直接跳过
        // （每批都重新读一次，第一批 404 后后续城市不再空发）。仍会写入 routeProbeLastRunAt，
        // 等状态过期或管理员清除后再自动重试。
        for (const batch of batches) {
          if (controller.signal.aborted) break;
          if (!pluginAvailable && isServerExecUnsupported()) break;
          const targetUuids =
            pluginAvailable && pluginReadyClients
              ? batch.uuids.filter((uuid) => pluginReadyClients.has(uuid))
              : batch.uuids;
          if (targetUuids.length === 0) continue;
          try {
            const probed = pluginAvailable
              ? await runRouteProbeBatch(targetUuids, batch.city, controller.signal)
              : await runNativeRouteProbeBatch(targetUuids, batch.city, controller.signal);
            const updated = collectRouteProbeResults(probed);
            if (Object.keys(updated).length > 0) {
              updatesByCity.push({ city: batch.city, updated });
            }
          } catch (error) {
            if (error instanceof RouteProbeTwoFactorError) {
              // 后端开启了远程执行 2FA：静默中止本轮，留待设置页手动输入 2FA 后触发。
              break;
            }
            if (!controller.signal.aborted) {
              console.warn(`[route-probe] ${batch.city} 自动补测失败`, error);
            }
          }
        }

        if (controller.signal.aborted || cancelled) return;
        await saveLatestThemeSettingsPatch(queryClient, publicConfig.data, (current) => {
          if (updatesByCity.length === 0) {
            return { routeProbeLastRunAt: Date.now() };
          }
          let merged = normalizeThemeSettings(current).routeProbeResults;
          for (const { city, updated } of updatesByCity) {
            merged = mergeRouteProbeCityResults(merged, city, updated);
          }
          return {
            routeProbeResults: merged,
            routeProbeLastRunAt: Date.now(),
          };
        });
      } catch (error) {
        if (!controller.signal.aborted) {
          console.warn("[route-probe] 自动补测失败", error);
          await saveLatestThemeSettingsPatch(queryClient, publicConfig.data, () => ({
            routeProbeLastRunAt: Date.now(),
          })).catch(() => {});
        }
      } finally {
        releaseLock(lockToken);
        if (abortRef.current === controller) abortRef.current = null;
      }
    };

    const run = () => {
      if (cancelled || queued || document.visibilityState === "hidden") return;
      queued = true;
      const task = routeProbeRunQueue.catch(() => undefined).then(execute);
      routeProbeRunQueue = task.catch(() => undefined);
      void task.then(
        () => {
          queued = false;
        },
        () => {
          queued = false;
        },
      );
    };

    run();
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") run();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      abortRef.current?.abort();
    };
    // 城市/节点集合以签名参与依赖，避免每次指标 tick 都重建监听。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    me?.logged_in,
    publicConfig.data?.theme,
    queryClient,
    settings.isReady,
    settings.routeProbeAutoEnabled,
    settings.routeProbeCity,
    settings.probeAutoCooldownMinutes,
    settings.probeAutoIntervalHours.route,
    settings.probeAutoMissingOnly.route,
    settings.routeProbeLastRunAt,
    settings.routeProbeResults,
    batchesKey,
  ]);
}
