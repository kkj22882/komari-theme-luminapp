import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { InstancePanel } from "@/components/instance/InstancePanel";
import { Flag } from "@/components/ui/Flag";
import {
  saveLatestThemeSettingsPatch,
  usePublicConfig,
} from "@/hooks/usePublicConfig";
import { useAllNodeMeta, useNodeOnlineSummaries } from "@/hooks/useNode";
import { useThemeSettings } from "@/hooks/useThemeSettings";
import { useKomariExecAvailability } from "@/hooks/useKomariExecAvailability";
import { getAdminClients } from "@/services/api";
import { isWindowsNodeOs } from "@/services/routeProbe";
import {
  isPublicIpv4,
  OutboundProbeTwoFactorError,
  runNativeOutboundRouteProbe,
  type OutboundProbeTarget,
} from "@/services/outboundRouteProbe";
import { getCountryCodeFromRegion } from "@/utils/geo";
import {
  formatOutboundRouteTitle,
  mergeOutboundRouteResults,
  OUTBOUND_CARRIER_ROLE_LABELS,
  resolveNodeOutboundRoutes,
  suggestOutboundSourceLabel,
  type OutboundCarrierRole,
  type OutboundRouteSource,
} from "@/utils/outboundRoute";
import { normalizeThemeSettings } from "@/utils/themeSettings";

const UPDATED_FORMATTER = new Intl.DateTimeFormat("zh-CN", {
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const ROLE_OPTIONS: Array<{ value: OutboundCarrierRole; label: string }> = [
  { value: "CUSTOM", label: "自定义源（自动识别三网骨干）" },
  { value: "CT", label: "电信源（电）" },
  { value: "CU", label: "联通源（联）" },
  { value: "CM", label: "移动源（移）" },
];

function formatUpdatedAt(timestampMs: number): string {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) return "尚未检测";
  return UPDATED_FORMATTER.format(timestampMs);
}

function describeError(error: unknown): string {
  if (error instanceof OutboundProbeTwoFactorError) return error.message;
  if (error instanceof Error && error.message.trim()) return error.message.trim();
  return "去程路由检测失败";
}

export function OutboundRouteProbePanel() {
  const { data: publicConfig } = usePublicConfig();
  const themeSettings = useThemeSettings();
  const allMeta = useAllNodeMeta();
  const onlineSummaries = useNodeOnlineSummaries();
  const queryClient = useQueryClient();

  const [selectedSourceUuid, setSelectedSourceUuid] = useState("");
  const [selectedRole, setSelectedRole] = useState<OutboundCarrierRole>("CUSTOM");
  const [customLabel, setCustomLabel] = useState("");
  const [onlyNonMainlandTargets, setOnlyNonMainlandTargets] = useState(true);
  const [probing, setProbing] = useState(false);
  const [probingSourceUuid, setProbingSourceUuid] = useState<string | null>(null);
  const [probingProgress, setProbingProgress] = useState<{ done: number; total: number } | null>(
    null,
  );
  const [needTwoFactor, setNeedTwoFactor] = useState(false);
  const [twoFactorCode, setTwoFactorCode] = useState("");
  const [pendingRetry, setPendingRetry] = useState<{
    sourceUuids?: string[];
    targetUuids?: string[];
  } | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [resultsExpanded, setResultsExpanded] = useState(false);
  const [targetSearch, setTargetSearch] = useState("");
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const clientsQuery = useQuery({
    queryKey: ["admin", "clients"],
    queryFn: ({ signal }) => getAdminClients({ signal }),
    staleTime: 30_000,
    retry: false,
  });

  const metaByUuid = useMemo(
    () => new Map(allMeta.map((node) => [node.uuid, node])),
    [allMeta],
  );
  const onlineByUuid = useMemo(
    () => new Map(onlineSummaries.map((item) => [item.uuid, item.online])),
    [onlineSummaries],
  );

  const allClients = useMemo(() => {
    const list = clientsQuery.data ?? [];
    // 中国大陆节点排在前面，方便管理员一眼挑出大陆 VPS 作为去程源
    return [...list].sort((a, b) => {
      const aCn = getCountryCodeFromRegion(a.region) === "CN" ? 0 : 1;
      const bCn = getCountryCodeFromRegion(b.region) === "CN" ? 0 : 1;
      if (aCn !== bCn) return aCn - bCn;
      return (a.name || a.uuid).localeCompare(b.name || b.uuid, "zh-CN");
    });
  }, [clientsQuery.data]);

  const clientByUuid = useMemo(
    () => new Map(allClients.map((client) => [client.uuid, client])),
    [allClients],
  );

  const clientNameByUuid = useMemo(
    () => new Map(allClients.map((client) => [client.uuid, client.name || client.uuid])),
    [allClients],
  );

  const resolveClientIpv4 = useCallback(
    (uuid: string): string => {
      const client = clientByUuid.get(uuid) as (Record<string, unknown> | undefined);
      const fromClient = typeof client?.ipv4 === "string" ? client.ipv4.trim() : "";
      if (isPublicIpv4(fromClient)) return fromClient;
      const fromMeta = metaByUuid.get(uuid)?.ipv4?.trim() ?? "";
      return isPublicIpv4(fromMeta) ? fromMeta : "";
    },
    [clientByUuid, metaByUuid],
  );

  const configuredSources = themeSettings.outboundRouteSources;
  const configuredSourceSet = useMemo(
    () => new Set(configuredSources.map((s) => s.uuid)),
    [configuredSources],
  );

  const execAvailability = useKomariExecAvailability();
  const addableSourceClients = useMemo(
    () =>
      allClients.filter((client) => {
        if (configuredSourceSet.has(client.uuid)) return false;
        // 已确认禁用远程执行的节点不能当去程探测源。
        if (execAvailability.disabledClients[client.uuid]) return false;
        const os = typeof client.os === "string" ? client.os : metaByUuid.get(client.uuid)?.os;
        return !isWindowsNodeOs(os);
      }),
    [allClients, configuredSourceSet, metaByUuid, execAvailability.disabledClients],
  );

  const targetCandidates = useMemo(
    () =>
      allClients.filter((client) => {
        if (execAvailability.disabledClients[client.uuid]) return false;
        if (onlyNonMainlandTargets && getCountryCodeFromRegion(client.region) === "CN") {
          return false;
        }
        return Boolean(resolveClientIpv4(client.uuid));
      }),
    [allClients, onlyNonMainlandTargets, resolveClientIpv4, execAvailability.disabledClients],
  );

  const recordedTargetCount = Object.keys(themeSettings.outboundRouteResults).length;

  const persistPatch = useCallback(
    async (builder: (current: Record<string, unknown>) => Record<string, unknown>) => {
      await saveLatestThemeSettingsPatch(queryClient, publicConfig, builder);
    },
    [publicConfig, queryClient],
  );

  const handleAddSource = useCallback(async () => {
    const uuid = selectedSourceUuid.trim();
    if (!uuid || configuredSourceSet.has(uuid)) return;
    const node = clientByUuid.get(uuid);
    const label = customLabel.trim() || suggestOutboundSourceLabel(node?.name || uuid);
    const nextSource: OutboundRouteSource = {
      uuid,
      label,
      carrier: selectedRole,
    };
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await persistPatch((current) => {
        const normalized = normalizeThemeSettings(current);
        return {
          outboundRouteSources: [...normalized.outboundRouteSources, nextSource],
        };
      });
      if (mountedRef.current) {
        setSelectedSourceUuid("");
        setCustomLabel("");
        setStatusMessage(`已添加去程探测源：${label}`);
      }
    } catch (cause) {
      if (mountedRef.current) setErrorMessage(`保存失败：${describeError(cause)}`);
    }
  }, [
    clientByUuid,
    configuredSourceSet,
    customLabel,
    persistPatch,
    selectedRole,
    selectedSourceUuid,
  ]);

  const handleRemoveSource = useCallback(
    async (uuid: string) => {
      setErrorMessage(null);
      try {
        await persistPatch((current) => {
          const normalized = normalizeThemeSettings(current);
          return {
            outboundRouteSources: normalized.outboundRouteSources.filter(
              (item) => item.uuid !== uuid,
            ),
          };
        });
      } catch (cause) {
        if (mountedRef.current) setErrorMessage(`删除失败：${describeError(cause)}`);
      }
    },
    [persistPatch],
  );

  const handleProbe = useCallback(
    async (options?: { sourceUuids?: string[]; targetUuids?: string[] }) => {
      if (probing) return;
      const sourceUuids =
        options?.sourceUuids && options.sourceUuids.length > 0
          ? options.sourceUuids
          : configuredSources.map((s) => s.uuid);
      if (sourceUuids.length === 0) {
        setErrorMessage("请先至少添加 1 台探测源 VPS（如某台大陆 VPS）");
        return;
      }

      const targetPool =
        options?.targetUuids && options.targetUuids.length > 0
          ? options.targetUuids
          : targetCandidates.map((c) => c.uuid);

      setProbing(true);
      setProbingSourceUuid(sourceUuids.length === 1 ? sourceUuids[0] : null);
      setProbingProgress({ done: 0, total: sourceUuids.length });
      setPendingRetry(options ?? null);
      setErrorMessage(null);
      setStatusMessage(null);

      let updatedTargetsTotal = 0;
      const errors: string[] = [];

      try {
        for (let idx = 0; idx < sourceUuids.length; idx += 1) {
          const sourceUuid = sourceUuids[idx];
          const sourceName = clientNameByUuid.get(sourceUuid) ?? sourceUuid;
          if (onlineByUuid.get(sourceUuid) === false) {
            errors.push(`${sourceName} 当前离线`);
            if (mountedRef.current) {
              setProbingProgress({ done: idx + 1, total: sourceUuids.length });
            }
            continue;
          }
          if (execAvailability.disabledClients[sourceUuid]) {
            errors.push(`${sourceName} 已禁用远程执行（--disable-web-ssh）`);
            if (mountedRef.current) {
              setProbingProgress({ done: idx + 1, total: sourceUuids.length });
            }
            continue;
          }

          const targets: OutboundProbeTarget[] = targetPool
            .filter((targetUuid) => targetUuid !== sourceUuid)
            .map((targetUuid) => ({
              uuid: targetUuid,
              ip: resolveClientIpv4(targetUuid),
            }))
            .filter((item) => Boolean(item.ip));

          if (targets.length === 0) {
            errors.push(`${sourceName} 没有可测目标（需具备公网 IPv4）`);
            continue;
          }

          const report = await runNativeOutboundRouteProbe({
            sourceUuid,
            targets,
            twoFactorCode: twoFactorCode.trim() || undefined,
          });

          if (report.status === "updated") {
            const count = Object.keys(report.updatedByTarget).length;
            updatedTargetsTotal += count;
            await persistPatch((current) => {
              const normalized = normalizeThemeSettings(current);
              return {
                outboundRouteResults: mergeOutboundRouteResults(
                  normalized.outboundRouteResults,
                  sourceUuid,
                  report.updatedByTarget,
                ),
                outboundRouteProbeLastRunAt: report.measuredAt,
              };
            });
          } else {
            errors.push(`${sourceName}：${report.error || "检测失败"}`);
          }

          if (mountedRef.current) {
            setProbingProgress({ done: idx + 1, total: sourceUuids.length });
          }
        }

        if (mountedRef.current) {
          setNeedTwoFactor(false);
          if (updatedTargetsTotal > 0) {
            setStatusMessage(
              `去程检测完成，共更新 ${updatedTargetsTotal} 条「大陆源 → 目标」路线${
                errors.length > 0 ? `；部分失败：${errors.join("；")}` : ""
              }。`,
            );
          } else if (errors.length > 0) {
            setErrorMessage(errors.join("；"));
          } else {
            setStatusMessage("本轮没有需要更新的目标线路。");
          }
        }
      } catch (cause) {
        if (!mountedRef.current) return;
        if (cause instanceof OutboundProbeTwoFactorError) {
          setNeedTwoFactor(true);
          setErrorMessage("后台开启了 2FA，请在下方输入动态验证码后重试。");
        } else {
          setErrorMessage(describeError(cause));
        }
      } finally {
        if (mountedRef.current) {
          setProbing(false);
          setProbingSourceUuid(null);
          setProbingProgress(null);
        }
      }
    },
    [
      clientNameByUuid,
      configuredSources,
      execAvailability.disabledClients,
      onlineByUuid,
      persistPatch,
      probing,
      resolveClientIpv4,
      targetCandidates,
      twoFactorCode,
    ],
  );

  const handleClearAll = useCallback(async () => {
    setErrorMessage(null);
    try {
      await persistPatch(() => ({
        outboundRouteResults: {},
        outboundRouteProbeLastRunAt: 0,
      }));
      if (mountedRef.current) setStatusMessage("已清空全部去程路由记录");
    } catch (cause) {
      if (mountedRef.current) setErrorMessage(`清空失败：${describeError(cause)}`);
    }
  }, [persistPatch]);

  const filteredTargets = useMemo(() => {
    const keyword = targetSearch.trim().toLowerCase();
    return allClients.filter((client) => {
      if (onlyNonMainlandTargets && getCountryCodeFromRegion(client.region) === "CN") {
        // 如果该大陆节点已有历史去程结果也允许查看
        if (!themeSettings.outboundRouteResults[client.uuid]) return false;
      }
      if (!keyword) return true;
      return (
        client.name.toLowerCase().includes(keyword) ||
        client.region.toLowerCase().includes(keyword) ||
        client.uuid.toLowerCase().includes(keyword)
      );
    });
  }, [allClients, onlyNonMainlandTargets, targetSearch, themeSettings.outboundRouteResults]);

  const canProbeAll = !probing && configuredSources.length > 0 && targetCandidates.length > 0;

  return (
    <InstancePanel
      kicker={
        <>
          <span className="instance-panel-kicker-num">11</span>去程
        </>
      }
      title="去程路由检测（自定义大陆 VPS 探测源）"
      description="指定 1 台或多台已接入的大陆 VPS 作为探测源（支持单台大陆机测全部目标，或分别绑定电信/联通/移动三网源），通过 Komari 原生远程执行追踪到其他 VPS 的真实去程骨干网与延迟，不保存目标 IP。有去程数据的卡片可在回程行左侧切换「回 / 去」。"
      aside={<ArrowUpRight size={16} />}
    >
      <div className="flex flex-col gap-4">
        <div className="surface-inset flex flex-col gap-3 px-4 py-4">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[12px] text-[var(--text-secondary)]">
            <span>探测源节点：{configuredSources.length} 台</span>
            <span>可测目标：{targetCandidates.length} 台（具公网 IPv4）</span>
            <span>已记录目标：{recordedTargetCount} 台</span>
            <span>上次检测：{formatUpdatedAt(themeSettings.outboundRouteProbeLastRunAt)}</span>
          </div>

          {/* 探测源添加条 */}
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elev)] p-2.5">
            <select
              aria-label="选择担任去程探测源的 VPS"
              value={selectedSourceUuid}
              disabled={probing}
              onChange={(event) => {
                const uuid = event.target.value;
                setSelectedSourceUuid(uuid);
                const node = clientByUuid.get(uuid);
                if (node) {
                  setCustomLabel(suggestOutboundSourceLabel(node.name || node.uuid));
                }
              }}
              className="surface-inset min-w-[180px] flex-1 px-2.5 py-1.5 text-[12px] outline-none"
            >
              <option value="">选择大陆 VPS（或任意源节点）…</option>
              {addableSourceClients.map((client) => {
                const isCn = getCountryCodeFromRegion(client.region) === "CN";
                const offline = onlineByUuid.get(client.uuid) === false;
                return (
                  <option key={client.uuid} value={client.uuid}>
                    {isCn ? "[大陆] " : `[${client.region || "未知"}] `}
                    {client.name || client.uuid}
                    {offline ? "（离线）" : ""}
                  </option>
                );
              })}
            </select>

            <select
              aria-label="选择去程探测源运营商角色"
              value={selectedRole}
              disabled={probing}
              onChange={(event) => setSelectedRole(event.target.value as OutboundCarrierRole)}
              className="surface-inset px-2.5 py-1.5 text-[12px] outline-none"
            >
              {ROLE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>

            <input
              type="text"
              maxLength={16}
              value={customLabel}
              disabled={probing}
              onChange={(event) => setCustomLabel(event.target.value)}
              placeholder="卡片短名（如 沪BGP）"
              aria-label="探测源卡片短名"
              className="surface-inset w-36 px-2.5 py-1.5 text-[12px] outline-none"
            />

            <button
              type="button"
              disabled={probing || !selectedSourceUuid}
              onClick={() => void handleAddSource()}
              className="theme-manage-button is-compact"
            >
              <Plus size={13} />
              <span>添加源节点</span>
            </button>
          </div>

          {/* 已配置的源节点列表 */}
          {configuredSources.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {configuredSources.map((source) => {
                const client = clientByUuid.get(source.uuid);
                const online = onlineByUuid.get(source.uuid);
                const busyThis = probing && probingSourceUuid === source.uuid;
                return (
                  <div
                    key={source.uuid}
                    className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elev)] px-2.5 py-1.5 text-[12px]"
                  >
                    <Flag region={client?.region ?? "CN"} size={13} />
                    <span className="font-medium text-[var(--text-primary)]">
                      {source.label || client?.name || source.uuid}
                    </span>
                    <span className="text-[11px] text-[var(--text-tertiary)]">
                      {OUTBOUND_CARRIER_ROLE_LABELS[source.carrier]}
                      {online === false ? " · 离线" : ""}
                    </span>
                    <button
                      type="button"
                      disabled={probing || online === false || targetCandidates.length === 0}
                      title={`仅使用 ${source.label || source.uuid} 检测到所有目标的去程`}
                      onClick={() => void handleProbe({ sourceUuids: [source.uuid] })}
                      className="inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] px-1.5 py-0.5 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50"
                    >
                      <RefreshCw size={11} className={busyThis ? "animate-spin" : ""} />
                      <span>测</span>
                    </button>
                    <button
                      type="button"
                      disabled={probing}
                      title="移除此探测源"
                      onClick={() => void handleRemoveSource(source.uuid)}
                      className="text-[var(--text-tertiary)] hover:text-[var(--status-error)] disabled:opacity-50"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* 主一键检测按钮与开关（与回程/解锁/纯净度面板完全统一） */}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={!canProbeAll}
              onClick={() => void handleProbe()}
              className="theme-manage-button is-primary is-compact"
            >
              <RefreshCw
                size={13}
                className={probing && !probingSourceUuid ? "animate-spin" : ""}
              />
              <span>
                {probing && !probingSourceUuid
                  ? probingProgress
                    ? `检测去程中 ${probingProgress.done}/${probingProgress.total}…`
                    : "检测去程中…"
                  : configuredSources.length > 0
                    ? `一键检测去程（${configuredSources.length} 源 × ${targetCandidates.length} 目标）`
                    : "请先添加去程探测源"}
              </span>
            </button>

            {recordedTargetCount > 0 && (
              <button
                type="button"
                disabled={probing}
                onClick={() => void handleClearAll()}
                className="theme-manage-button is-compact"
              >
                <Trash2 size={12} />
                <span>清空记录</span>
              </button>
            )}

            <label className="flex items-center gap-2 text-[12px] text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={onlyNonMainlandTargets}
                disabled={probing}
                onChange={(event) => setOnlyNonMainlandTargets(event.target.checked)}
                className="h-4 w-4 accent-[var(--accent-500)]"
              />
              目标仅选非大陆节点（取消可测大陆互访去程）
            </label>
          </div>

          {needTwoFactor && (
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
                onClick={() => void handleProbe(pendingRetry ?? undefined)}
                className="theme-manage-button is-compact"
              >
                验证并检测
              </button>
            </div>
          )}

          {errorMessage && (
            <div className="text-[12px] text-[var(--status-error)]" role="alert">
              {errorMessage}
            </div>
          )}

          {statusMessage && (
            <div className="text-[12px] text-[var(--text-secondary)]" role="status">
              {statusMessage}
            </div>
          )}

          {/* 按目标节点查看去程明细与单目标重测 */}
          <div className="border-t border-[var(--border-subtle)] pt-3">
            <button
              type="button"
              onClick={() => setResultsExpanded((prev) => !prev)}
              className="flex items-center gap-1.5 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              {resultsExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              查看各目标去程结果 / 单目标重测（{filteredTargets.length} 台）
            </button>

            {resultsExpanded && (
              <div className="mt-3 flex flex-col gap-2.5">
                {filteredTargets.length > 6 && (
                  <input
                    type="search"
                    value={targetSearch}
                    onChange={(event) => setTargetSearch(event.target.value)}
                    placeholder="按目标节点名称、地区或 UUID 筛选…"
                    className="surface-inset w-full max-w-xs px-3 py-1.5 text-[12px] outline-none"
                  />
                )}
                <div className="flex max-h-[340px] flex-col gap-2 overflow-y-auto pr-1">
                  {filteredTargets.map((target) => {
                    const entries = resolveNodeOutboundRoutes(
                      target.uuid,
                      configuredSources,
                      themeSettings.outboundRouteResults,
                      clientNameByUuid,
                    );
                    const hasIpv4 = Boolean(resolveClientIpv4(target.uuid));
                    return (
                      <div
                        key={target.uuid}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elev)] px-3 py-2"
                      >
                        <div className="flex min-w-[140px] items-center gap-2">
                          <Flag region={target.region} size={14} />
                          <span className="max-w-[160px] truncate text-[12px] font-medium text-[var(--text-primary)]">
                            {target.name || target.uuid}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {entries.length > 0 ? (
                            entries.map((entry) => (
                              <span
                                key={entry.sourceUuid}
                                className="route-badge"
                                data-carrier={entry.carrier === "CUSTOM" ? "CT" : entry.carrier}
                                data-grade={
                                  entry.grade === "精品线路"
                                    ? "premium"
                                    : entry.grade === "优质线路"
                                      ? "quality"
                                      : entry.grade === "普通线路"
                                        ? "normal"
                                        : "unknown"
                                }
                                title={formatOutboundRouteTitle(entry, (ms) =>
                                  UPDATED_FORMATTER.format(ms),
                                )}
                              >
                                <span className="route-badge-carrier">{entry.sourceLabel}</span>
                                <span className="route-badge-main">
                                  {entry.mainLine}
                                  {entry.rttMs != null ? ` ${Math.round(entry.rttMs)}ms` : ""}
                                </span>
                              </span>
                            ))
                          ) : (
                            <span className="text-[11px] text-[var(--text-tertiary)]">
                              {hasIpv4 ? "未检测" : "无公网 IPv4"}
                            </span>
                          )}

                          <button
                            type="button"
                            disabled={probing || configuredSources.length === 0 || !hasIpv4}
                            title={`由已配置的源节点单测到 ${target.name || target.uuid} 的去程`}
                            onClick={() => void handleProbe({ targetUuids: [target.uuid] })}
                            className="ml-1 inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50"
                          >
                            <RefreshCw size={11} />
                            <span>测</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </InstancePanel>
  );
}
