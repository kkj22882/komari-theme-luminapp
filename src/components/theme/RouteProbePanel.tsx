import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, RefreshCw, Route, Trash2 } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { InstancePanel } from "@/components/instance/InstancePanel";
import { Flag } from "@/components/ui/Flag";
import {
  saveLatestThemeSettingsPatch,
  usePublicConfig,
} from "@/hooks/usePublicConfig";
import { useThemeSettings } from "@/hooks/useThemeSettings";
import { useKomariExecAvailability } from "@/hooks/useKomariExecAvailability";
import { useNodeOnlineSummaries } from "@/hooks/useNode";
import { getAdminClients } from "@/services/api";
import {
  collectRouteProbeResults,
  getRouteProbeHealth,
  getRouteProbeRoster,
  isWindowsNodeOs,
  runNativeRouteProbeBatch,
  runRouteProbeBatch,
  RouteProbeRequestError,
  RouteProbeTwoFactorError,
  RouteProbeUnavailableError,
  type RouteProbeBatch,
  type RouteProbeRosterEntry,
} from "@/services/routeProbe";
import { getCountryCodeFromRegion } from "@/utils/geo";
import {
  normalizeThemeSettings,
  ROUTE_PROBE_CITIES,
  type RouteProbeCityResults,
  type RouteProbeCitySetting,
} from "@/utils/themeSettings";
import {
  mergeRouteProbeCityResults,
  ROUTE_PROBE_CITY_LABELS,
} from "@/utils/routeProbeResults";
import { parseTransitRoute } from "@/utils/transitRoute";

const CITY_OPTIONS: Array<{ value: RouteProbeCitySetting; label: string }> = [
  { value: "beijing", label: "北京" },
  { value: "shanghai", label: "上海" },
  { value: "guangzhou", label: "广东" },
];

const LAST_RUN_FORMATTER = new Intl.DateTimeFormat("zh-CN", {
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

type ProbeEngine = "native" | "plugin";

type HealthState =
  | { status: "checking" }
  | { status: "ready"; version: string | null }
  | { status: "missing" }
  | { status: "error"; message: string };

interface ProbeSummary {
  updated: number;
  helperOffline: number;
  noTraceroute: number;
  execDisabled: number;
  failed: number;
  pending: number;
  tools: string[];
}

function describeError(error: unknown) {
  if (error instanceof RouteProbeTwoFactorError) return error.message;
  if (error instanceof RouteProbeUnavailableError) return error.message;
  if (error instanceof RouteProbeRequestError) return error.message;
  if (error instanceof Error && error.message.trim()) return error.message;
  return "三网回程检测失败";
}

function summarizeBatch(batch: RouteProbeBatch, engine: ProbeEngine): ProbeSummary {
  const summary: ProbeSummary = {
    updated: 0,
    helperOffline: 0,
    noTraceroute: 0,
    execDisabled: 0,
    failed: 0,
    pending: 0,
    tools: [],
  };
  const toolSet = new Set<string>();
  for (const job of batch.jobs) {
    if (job.tool) toolSet.add(job.tool);
    if (job.status === "queued" || job.status === "running") {
      summary.pending += 1;
    } else if (job.status === "completed" && job.tag) {
      summary.updated += 1;
    } else if (job.error === "no-traceroute") {
      summary.noTraceroute += 1;
    } else if (job.error === "exec-disabled") {
      summary.execDisabled += 1;
    } else if (engine === "plugin" && job.attempts === 0) {
      summary.helperOffline += 1;
    } else {
      summary.failed += 1;
    }
  }
  summary.tools = [...toolSet];
  return summary;
}

function summaryText(summary: ProbeSummary) {
  const parts: string[] = [];
  if (summary.updated) parts.push(`${summary.updated} 台已更新`);
  if (summary.helperOffline) parts.push(`${summary.helperOffline} 台助手未连接`);
  if (summary.noTraceroute) parts.push(`${summary.noTraceroute} 台缺少追踪工具`);
  if (summary.execDisabled) parts.push(`${summary.execDisabled} 台已禁用远程执行`);
  if (summary.failed) parts.push(`${summary.failed} 台探测失败`);
  if (summary.pending) parts.push(`${summary.pending} 台超时或离线`);
  const text = parts.join("，") || "本轮没有可用结果";
  return summary.tools.length > 0 ? `${text}（工具：${summary.tools.join(" / ")}）` : text;
}

function formatClientNames(
  clients: Array<{ name: string; uuid: string }>,
  limit = 8,
) {
  const names = clients.map((client) => client.name?.trim() || client.uuid);
  const shown = names.slice(0, limit).join("、");
  return names.length > limit ? `${shown} 等 ${names.length} 台` : shown;
}

function formatNodeRoutePreview(
  cityResults: RouteProbeCityResults | undefined,
  activeCity: RouteProbeCitySetting,
): { summary: string; citiesText: string } {
  if (!cityResults) return { summary: "未检测", citiesText: "" };
  const availableCities = ROUTE_PROBE_CITIES.filter((city) =>
    Boolean(cityResults[city] && parseTransitRoute(cityResults[city])),
  );
  if (availableCities.length === 0) return { summary: "未检测", citiesText: "" };

  const targetCity = availableCities.includes(activeCity) ? activeCity : availableCities[0];
  const parsed = parseTransitRoute(cityResults[targetCity]);
  const summary = parsed
    ? parsed.entries.map((entry) => `${entry.carrierLabel[0]} ${entry.mainLine}`).join(" · ")
    : "未检测";
  const citiesText = availableCities
    .map((city) => ROUTE_PROBE_CITY_LABELS[city].short)
    .join("/");
  return { summary, citiesText };
}

export function RouteProbePanel() {
  const config = usePublicConfig();
  const themeSettings = useThemeSettings();
  const onlineSummaries = useNodeOnlineSummaries();
  const queryClient = useQueryClient();
  const theme = config.data?.theme?.trim() ?? "";

  const [engine, setEngine] = useState<ProbeEngine>("native");
  const [health, setHealth] = useState<HealthState>({ status: "checking" });
  const [roster, setRoster] = useState<RouteProbeRosterEntry[] | null>(null);
  const [rosterRefreshKey, setRosterRefreshKey] = useState(0);
  const [probing, setProbing] = useState(false);
  const [probingUuid, setProbingUuid] = useState<string | null>(null);
  const [probeCity, setProbeCity] = useState<RouteProbeCitySetting | null>(null);
  const [probeProgress, setProbeProgress] = useState<{ finished: number; total: number } | null>(
    null,
  );
  const [needTwoFactor, setNeedTwoFactor] = useState(false);
  const [twoFactorCode, setTwoFactorCode] = useState("");
  const [lastRequestedTarget, setLastRequestedTarget] = useState<{
    cities: readonly RouteProbeCitySetting[];
    uuids?: string[];
  } | null>(null);
  const [summaries, setSummaries] = useState<
    Array<{ city: RouteProbeCitySetting; summary: ProbeSummary }>
  >([]);
  const [error, setError] = useState<string | null>(null);
  const [nodesExpanded, setNodesExpanded] = useState(false);
  const [nodeSearch, setNodeSearch] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  const clientsQuery = useQuery({
    queryKey: ["admin", "clients"],
    queryFn: ({ signal }) => getAdminClients({ signal }),
    staleTime: 30_000,
    retry: false,
  });

  const nonMainlandClients = useMemo(
    () =>
      (clientsQuery.data ?? []).filter(
        (client) => getCountryCodeFromRegion(client.region) !== "CN",
      ),
    [clientsQuery.data],
  );

  const onlineByUuid = useMemo(() => {
    const map = new Map<string, boolean | null>();
    for (const summary of onlineSummaries) map.set(summary.uuid, summary.online);
    return map;
  }, [onlineSummaries]);
  const execAvailability = useKomariExecAvailability();

  // 原生 POSIX sh 脚本支持全部 Linux/Alpine/BSD，自动跳过 Windows 及已明确离线的节点（避免拖慢下发超时）。
  const eligibleClients = useMemo(
    () =>
      engine === "native"
        ? nonMainlandClients.filter(
            (client) =>
              !isWindowsNodeOs(typeof client.os === "string" ? client.os : undefined) &&
              onlineByUuid.get(client.uuid) !== false &&
              !execAvailability.disabledClients[client.uuid],
          )
        : nonMainlandClients,
    [engine, nonMainlandClients, onlineByUuid, execAvailability.disabledClients],
  );
  const skippedWindowsCount =
    engine === "native"
      ? nonMainlandClients.filter((client) =>
          isWindowsNodeOs(typeof client.os === "string" ? client.os : undefined),
        ).length
      : 0;
  const skippedOfflineCount =
    engine === "native"
      ? nonMainlandClients.filter(
          (client) =>
            !isWindowsNodeOs(typeof client.os === "string" ? client.os : undefined) &&
            onlineByUuid.get(client.uuid) === false,
        ).length
      : 0;

  const eligibleUuids = useMemo(
    () => eligibleClients.map((client) => client.uuid),
    [eligibleClients],
  );

  const filteredClients = useMemo(() => {
    const keyword = nodeSearch.trim().toLowerCase();
    if (!keyword) return nonMainlandClients;
    return nonMainlandClients.filter(
      (client) =>
        client.name.toLowerCase().includes(keyword) ||
        client.region.toLowerCase().includes(keyword) ||
        client.uuid.toLowerCase().includes(keyword),
    );
  }, [nodeSearch, nonMainlandClients]);

  const persistSettings = useCallback(
    async (
      patchOrBuilder:
        | Record<string, unknown>
        | ((current: Record<string, unknown>) => Record<string, unknown>),
    ) => {
      const buildPatch =
        typeof patchOrBuilder === "function" ? patchOrBuilder : () => patchOrBuilder;
      await saveLatestThemeSettingsPatch(queryClient, config.data, buildPatch);
    },
    [config.data, queryClient],
  );

  const persistOptionSetting = useCallback(
    (patch: Record<string, unknown>) => {
      setError(null);
      void persistSettings(patch).catch((cause) => {
        if (mountedRef.current) setError(`保存失败：${describeError(cause)}`);
      });
    },
    [persistSettings],
  );

  useEffect(() => {
    const controller = new AbortController();
    getRouteProbeHealth(controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setHealth({ status: "ready", version: result.version });
      })
      .catch((cause) => {
        if (controller.signal.aborted) return;
        setHealth(
          cause instanceof RouteProbeUnavailableError
            ? { status: "missing" }
            : { status: "error", message: describeError(cause) },
        );
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (engine !== "plugin" || health.status !== "ready" || eligibleUuids.length === 0) {
      setRoster(null);
      return;
    }
    const controller = new AbortController();
    getRouteProbeRoster(eligibleUuids, controller.signal)
      .then((entries) => {
        if (!controller.signal.aborted) setRoster(entries);
      })
      .catch(() => {
        if (!controller.signal.aborted) setRoster(null);
      });
    return () => controller.abort();
  }, [engine, health.status, eligibleUuids, rosterRefreshKey]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  const helperOnline = useMemo(
    () => (roster ? roster.filter((entry) => entry.helperSeenAt !== null).length : null),
    [roster],
  );

  const rosterByClient = useMemo(
    () => new Map((roster ?? []).map((entry) => [entry.client, entry])),
    [roster],
  );

  const clientsWithoutHelper = useMemo(() => {
    if (!roster) return null;
    return eligibleClients.filter((client) => {
      const entry = rosterByClient.get(client.uuid);
      return !entry || entry.helperSeenAt === null;
    });
  }, [eligibleClients, roster, rosterByClient]);

  const clientsWithHelperError = useMemo(() => {
    if (!roster) return [];
    return eligibleClients.filter((client) => {
      const entry = rosterByClient.get(client.uuid);
      return Boolean(entry && entry.helperSeenAt !== null && entry.lastError);
    });
  }, [eligibleClients, roster, rosterByClient]);

  const handleProbe = useCallback(
    async (
      cities: readonly RouteProbeCitySetting[] = ROUTE_PROBE_CITIES,
      targetUuids?: string[],
    ) => {
      const uuids = targetUuids && targetUuids.length > 0 ? targetUuids : eligibleUuids;
      if (probing || !theme || uuids.length === 0) return;

      const controller = new AbortController();
      abortRef.current = controller;
      setLastRequestedTarget({ cities, uuids: targetUuids });
      setProbing(true);
      setProbingUuid(targetUuids?.length === 1 ? targetUuids[0] : null);
      setError(null);
      setSummaries([]);

      const nextSummaries: Array<{ city: RouteProbeCitySetting; summary: ProbeSummary }> = [];
      const errors: string[] = [];

      try {
        for (const city of cities) {
          if (controller.signal.aborted) break;
          if (mountedRef.current) {
            setProbeCity(city);
            setProbeProgress({ finished: 0, total: uuids.length });
          }
          try {
            const batch =
              engine === "plugin"
                ? await runRouteProbeBatch(uuids, city, controller.signal)
                : await runNativeRouteProbeBatch(uuids, city, controller.signal, {
                    twoFactorCode: twoFactorCode.trim() || undefined,
                    onProgress: (finished, total) => {
                      if (mountedRef.current) setProbeProgress({ finished, total });
                    },
                  });
            const updated = collectRouteProbeResults(batch);
            if (Object.keys(updated).length > 0) {
              await persistSettings((current) => ({
                routeProbeResults: mergeRouteProbeCityResults(
                  normalizeThemeSettings(current).routeProbeResults,
                  city,
                  updated,
                ),
                routeProbeLastRunAt: Date.now(),
              }));
            }
            nextSummaries.push({ city, summary: summarizeBatch(batch, engine) });
          } catch (cause) {
            if (controller.signal.aborted) break;
            if (cause instanceof RouteProbeTwoFactorError) {
              if (mountedRef.current) setNeedTwoFactor(true);
              errors.push(describeError(cause));
              break;
            }
            errors.push(`${ROUTE_PROBE_CITY_LABELS[city].full}：${describeError(cause)}`);
          }
        }

        if (mountedRef.current) {
          setSummaries(nextSummaries);
          if (errors.length === 0) {
            setNeedTwoFactor(false);
            setTwoFactorCode("");
          } else {
            setError(errors.join("；"));
          }
        }
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
        if (mountedRef.current) {
          setProbing(false);
          setProbingUuid(null);
          setProbeCity(null);
          setProbeProgress(null);
        }
      }
    },
    [eligibleUuids, engine, persistSettings, probing, theme, twoFactorCode],
  );

  const handleClearNodeRoute = useCallback(
    (uuid: string) => {
      setError(null);
      void persistSettings((current) => {
        const nextResults = { ...normalizeThemeSettings(current).routeProbeResults };
        delete nextResults[uuid];
        return { routeProbeResults: nextResults };
      }).catch((cause) => {
        if (mountedRef.current) setError(`清空失败：${describeError(cause)}`);
      });
    },
    [persistSettings],
  );

  const canProbe =
    theme.length > 0 &&
    eligibleUuids.length > 0 &&
    !probing &&
    (engine === "native" || health.status === "ready");
  const canProbeAnyNode =
    theme.length > 0 && !probing && (engine === "native" || health.status === "ready");
  const lastRun = themeSettings.routeProbeLastRunAt;
  const pluginReady = health.status === "ready";
  const defaultCityLabel = ROUTE_PROBE_CITY_LABELS[themeSettings.routeProbeCity].full;

  return (
    <InstancePanel
      kicker={
        <>
          <span className="instance-panel-kicker-num">10</span>回程
        </>
      }
      title="三网回程检测"
      description="默认通过 Komari 原生远程执行在节点上直接运行纯 POSIX sh 路由追踪，无需安装任何第三方插件或节点助手，完整支持 Debian / Ubuntu / CentOS / Rocky / Arch / Alpine 等多系统 Linux；已装外置 Transit Route Probe 插件时也可自由切换。"
      aside={<Route size={16} />}
    >
      <div className="flex flex-col gap-4">
        <div className="surface-inset flex flex-col gap-3 px-4 py-4">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[12px] text-[var(--text-secondary)]">
            <span>
              探测引擎：
              {engine === "native"
                ? "主题原生（零插件 · 兼容 Alpine）"
                : `外置插件${health.status === "ready" && health.version ? `（v${health.version}）` : ""}`}
            </span>
            <span>
              可检测节点：{eligibleUuids.length} 台（已排除中国大陆
              {skippedWindowsCount > 0 ? `、${skippedWindowsCount} 台 Windows` : ""}
              {skippedOfflineCount > 0 ? `、${skippedOfflineCount} 台离线` : ""}）
            </span>
            <span>
              上次检测：{lastRun > 0 ? LAST_RUN_FORMATTER.format(lastRun) : "尚未检测"}
            </span>
            {engine === "plugin" && (
              <span>
                节点助手：
                {helperOnline === null
                  ? "未知"
                  : `${helperOnline} / ${eligibleUuids.length} 在线`}
              </span>
            )}
          </div>

          {pluginReady && (
            <div className="flex flex-wrap items-center gap-2 text-[12px] text-[var(--text-secondary)]">
              <span>执行方式：</span>
              <button
                type="button"
                disabled={probing}
                aria-pressed={engine === "native"}
                onClick={() => setEngine("native")}
                className={`theme-manage-button is-compact ${
                  engine === "native" ? "" : "opacity-65"
                }`}
              >
                主题原生（推荐）
              </button>
              <button
                type="button"
                disabled={probing}
                aria-pressed={engine === "plugin"}
                onClick={() => setEngine("plugin")}
                className={`theme-manage-button is-compact ${
                  engine === "plugin" ? "" : "opacity-65"
                }`}
              >
                外置插件{health.version ? ` v${health.version}` : ""}
              </button>
            </div>
          )}

          {engine === "plugin" && roster && (
            <div className="flex flex-col gap-1 text-[11px] leading-relaxed text-[var(--text-tertiary)]">
              {clientsWithoutHelper && clientsWithoutHelper.length > 0 ? (
                <span
                  title={clientsWithoutHelper
                    .map((client) => client.name?.trim() || client.uuid)
                    .join("、")}
                >
                  未连接助手（{clientsWithoutHelper.length}）：
                  {formatClientNames(clientsWithoutHelper)}。
                  在对应节点安装 transit-route-probe-helper.sh 后点「刷新助手状态」。
                </span>
              ) : (
                <span>所有可检测节点的助手都已连接。</span>
              )}
              {clientsWithHelperError.length > 0 && (
                <span>
                  助手最近报错（{clientsWithHelperError.length}）：
                  {formatClientNames(clientsWithHelperError)}，可在节点上查看
                  systemctl status transit-route-probe。
                </span>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-[12px] text-[var(--text-secondary)]">
              默认显示地区
              <select
                value={themeSettings.routeProbeCity}
                onChange={(event) => {
                  const value = event.target.value as RouteProbeCitySetting;
                  persistOptionSetting({ routeProbeCity: value });
                }}
                disabled={probing}
                className="surface-inset px-2 py-1.5 text-[12px] outline-none disabled:opacity-60"
              >
                {CITY_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={() => void handleProbe(ROUTE_PROBE_CITIES)}
              disabled={!canProbe}
              className="theme-manage-button is-primary is-compact"
            >
              <RefreshCw
                size={13}
                className={probing && !probingUuid ? "animate-spin" : ""}
              />
              <span>
                {probing && !probingUuid
                  ? `检测中…${probeCity ? `（${ROUTE_PROBE_CITY_LABELS[probeCity].full}${probeProgress ? ` ${probeProgress.finished}/${probeProgress.total}` : ""}）` : ""}`
                  : eligibleUuids.length > 0
                    ? `一键检测回程（${eligibleUuids.length} 台 × 3 城）`
                    : "暂无可检测节点"}
              </span>
            </button>
            <button
              type="button"
              onClick={() => void handleProbe([themeSettings.routeProbeCity])}
              disabled={!canProbe}
              className="theme-manage-button is-compact"
              title={`仅检测当前默认显示地区（${defaultCityLabel}），速度更快`}
            >
              仅测{defaultCityLabel}
            </button>
            {engine === "plugin" && (
              <button
                type="button"
                onClick={() => setRosterRefreshKey((value) => value + 1)}
                disabled={probing || health.status !== "ready"}
                className="theme-manage-button is-compact"
              >
                刷新助手状态
              </button>
            )}
            <label className="flex items-center gap-2 text-[12px] text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={themeSettings.routeProbeAutoEnabled}
                disabled={probing}
                onChange={(event) => {
                  persistOptionSetting({ routeProbeAutoEnabled: event.target.checked });
                }}
                className="h-4 w-4 accent-[var(--accent-500)]"
              />
              自动补测过期节点
            </label>
          </div>

          {needTwoFactor && engine === "native" && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elev)] px-3 py-2.5 text-[12px]">
              <span className="text-[var(--text-secondary)]">2FA 动态验证码：</span>
              <input
                type="text"
                inputMode="numeric"
                maxLength={8}
                placeholder="输入 6 位验证码"
                value={twoFactorCode}
                onChange={(event) => setTwoFactorCode(event.target.value)}
                className="surface-inset w-36 px-2.5 py-1 text-[12px] outline-none"
              />
              <button
                type="button"
                disabled={probing || !twoFactorCode.trim()}
                onClick={() =>
                  void handleProbe(
                    lastRequestedTarget?.cities ?? ROUTE_PROBE_CITIES,
                    lastRequestedTarget?.uuids,
                  )
                }
                className="theme-manage-button is-compact"
              >
                验证并检测
              </button>
            </div>
          )}

          {error && (
            <div className="text-[12px] text-[var(--status-error)]" role="alert">
              {error}
            </div>
          )}
          {summaries.length > 0 && (
            <div className="flex flex-col gap-1 text-[12px] text-[var(--text-secondary)]" role="status">
              {summaries.map(({ city, summary }) => (
                <span key={city}>
                  {ROUTE_PROBE_CITY_LABELS[city].full}：{summaryText(summary)}
                </span>
              ))}
            </div>
          )}

          <div className="border-t border-[var(--border-subtle)] pt-3">
            <button
              type="button"
              aria-expanded={nodesExpanded}
              onClick={() => setNodesExpanded((value) => !value)}
              className="flex items-center gap-1.5 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              {nodesExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              按节点手动检测 / 管理结果（{nonMainlandClients.length} 台境外节点）
            </button>

            {nodesExpanded && (
              <div className="mt-3 flex flex-col gap-2.5">
                {nonMainlandClients.length > 6 && (
                  <input
                    type="search"
                    value={nodeSearch}
                    onChange={(event) => setNodeSearch(event.target.value)}
                    placeholder="按节点名称、地区或 UUID 筛选…"
                    className="surface-inset w-full max-w-xs px-3 py-1.5 text-[12px] outline-none"
                  />
                )}
                {filteredClients.length === 0 ? (
                  <div className="text-[12px] text-[var(--text-tertiary)]">
                    没有匹配的境外节点。
                  </div>
                ) : (
                  <div className="flex max-h-[360px] flex-col gap-2 overflow-y-auto pr-1">
                    {filteredClients.map((client) => {
                      const stored = themeSettings.routeProbeResults[client.uuid];
                      const preview = formatNodeRoutePreview(
                        stored,
                        themeSettings.routeProbeCity,
                      );
                      const isWin =
                        engine === "native" &&
                        isWindowsNodeOs(typeof client.os === "string" ? client.os : undefined);
                      const isOffline = onlineByUuid.get(client.uuid) === false;
                      const nodeDisabled = !canProbeAnyNode || isWin || isOffline;
                      const isThisProbing = probingUuid === client.uuid;

                      return (
                        <div
                          key={client.uuid}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elev)] px-3 py-2"
                        >
                          <div className="flex min-w-[160px] flex-1 flex-wrap items-center gap-x-2 gap-y-1">
                            <Flag region={client.region} size={14} />
                            <span
                              className="max-w-[160px] truncate text-[12px] font-medium text-[var(--text-primary)]"
                              title={client.name}
                            >
                              {client.name}
                            </span>
                            {isOffline && (
                              <span className="text-[10px] text-[var(--status-error)]">离线</span>
                            )}
                            {isWin && (
                              <span className="text-[10px] text-[var(--text-tertiary)]">
                                Windows 不支持 sh
                              </span>
                            )}
                            <span
                              className="text-[11px] text-[var(--text-tertiary)]"
                              title={preview.summary}
                            >
                              {preview.summary}
                              {preview.citiesText ? `（${preview.citiesText}）` : ""}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              disabled={nodeDisabled}
                              title={`仅检测 ${client.name} 到${defaultCityLabel}的三网回程`}
                              onClick={() =>
                                void handleProbe([themeSettings.routeProbeCity], [client.uuid])
                              }
                              className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-45"
                            >
                              <RefreshCw
                                size={11}
                                className={
                                  isThisProbing && probeCity === themeSettings.routeProbeCity
                                    ? "animate-spin"
                                    : ""
                                }
                              />
                              <span>
                                {isThisProbing && probeCity
                                  ? `测${ROUTE_PROBE_CITY_LABELS[probeCity].short}中…`
                                  : `测${defaultCityLabel}`}
                              </span>
                            </button>

                            <button
                              type="button"
                              disabled={nodeDisabled}
                              title={`依次检测 ${client.name} 到北京 / 上海 / 广东的三网回程`}
                              onClick={() =>
                                void handleProbe(ROUTE_PROBE_CITIES, [client.uuid])
                              }
                              className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-45"
                            >
                              <span>测 3 城</span>
                            </button>

                            {stored && (
                              <button
                                type="button"
                                disabled={probing}
                                title={`清空 ${client.name} 已保存的回程记录`}
                                onClick={() => handleClearNodeRoute(client.uuid)}
                                className="inline-flex items-center rounded-md border border-[var(--border-subtle)] px-1.5 py-1 text-[11px] text-[var(--text-tertiary)] hover:text-[var(--status-error)] disabled:opacity-45"
                              >
                                <Trash2 size={11} />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          <p className="text-[11px] leading-relaxed text-[var(--text-tertiary)]">
            原生检测按 <code>nexttrace → traceroute（含 Alpine BusyBox）→ mtr → tracepath → ping</code>{" "}
            自动降级，并通过 Cymru DNS（<code>dig / nslookup / host</code>）与骨干网段识别 ASN。
            自动补测会在管理员打开站点时补齐超过 24 小时未更新的在线境外节点（结果超过 7 天会在卡片淡化提示）。
          </p>
        </div>
      </div>
    </InstancePanel>
  );
}
