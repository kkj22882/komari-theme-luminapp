import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Clapperboard, ChevronDown, ChevronRight, RefreshCw, Trash2 } from "lucide-react";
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
import { UNLOCK_TEST_SNAPSHOT_KEY, useUnlockTestSnapshot } from "@/hooks/useUnlockTest";
import { getAdminClients } from "@/services/api";
import {
  runNativeUnlockProbe,
  triggerUnlockTestProbe,
  UnlockProbeTwoFactorError,
  UnlockTestUnavailableError,
  type NativeUnlockProbeReport,
} from "@/services/unlockTest";
import { getCountryCodeFromRegion } from "@/utils/geo";
import { normalizeThemeSettings } from "@/utils/themeSettings";
import {
  DEFAULT_UNLOCK_PLATFORMS,
  parseUnlockTag,
  resolveNodeUnlockState,
  serializeUnlockRecord,
  summarizeUnlockedPlatforms,
  UNLOCK_PLATFORMS,
  type UnlockEntry,
  type UnlockPlatformId,
} from "@/utils/unlockBadges";

const UPDATED_FORMATTER = new Intl.DateTimeFormat("zh-CN", {
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const REFETCH_WHILE_PROBING_MS = 8_000;

export function formatUnlockUpdatedAt(value: string | number | null | undefined): string {
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value <= 0) return "尚未检测";
    return UPDATED_FORMATTER.format(value);
  }
  const trimmed = value?.trim() ?? "";
  if (!trimmed) return "尚未检测";
  const date = new Date(trimmed);
  if (!Number.isFinite(date.getTime())) return "时间未知";
  return UPDATED_FORMATTER.format(date);
}

function describeError(error: unknown) {
  if (error instanceof UnlockProbeTwoFactorError) return error.message;
  if (error instanceof UnlockTestUnavailableError) return error.message;
  if (error instanceof Error && error.message.trim()) return error.message;
  return "IP 解锁操作失败";
}

function summarizeReport(report: NativeUnlockProbeReport): string {
  let updated = 0;
  let noCurl = 0;
  let timeout = 0;
  let failed = 0;
  for (const outcome of report.outcomes) {
    if (outcome.status === "updated") updated += 1;
    else if (outcome.status === "no-curl") noCurl += 1;
    else if (outcome.status === "timeout") timeout += 1;
    else failed += 1;
  }
  const parts: string[] = [];
  if (updated) parts.push(`${updated} 台已更新`);
  if (noCurl) parts.push(`${noCurl} 台未安装 curl`);
  if (timeout) parts.push(`${timeout} 台超时或离线`);
  if (failed) parts.push(`${failed} 台解析失败`);
  return parts.join("，") || "本轮没有可用结果";
}

function togglePlatformEntry(
  currentEntries: readonly UnlockEntry[],
  platformId: UnlockPlatformId,
  defaultRegion: string,
): UnlockEntry[] {
  const existing = currentEntries.find((entry) => entry.id === platformId);
  if (existing && existing.status === "unlocked") {
    return currentEntries.filter((entry) => entry.id !== platformId);
  }
  const spec = UNLOCK_PLATFORMS.find((item) => item.id === platformId)!;
  const next = currentEntries.filter((entry) => entry.id !== platformId);
  next.push({
    id: platformId,
    label: spec.label,
    name: spec.name,
    status: "unlocked",
    region: existing?.region || defaultRegion,
  });
  return next;
}

export function UnlockTestPanel() {
  const config = usePublicConfig();
  const themeSettings = useThemeSettings();
  const queryClient = useQueryClient();
  const snapshotQuery = useUnlockTestSnapshot(true);

  const clientsQuery = useQuery({
    queryKey: ["admin", "clients"],
    queryFn: ({ signal }) => getAdminClients({ signal }),
    staleTime: 30_000,
    retry: false,
  });

  const [probing, setProbing] = useState(false);
  const [probingUuid, setProbingUuid] = useState<string | null>(null);
  const [probeProgress, setProbeProgress] = useState<{ finished: number; total: number } | null>(
    null,
  );
  const [includeMainland, setIncludeMainland] = useState(false);
  const [needTwoFactor, setNeedTwoFactor] = useState(false);
  const [twoFactorCode, setTwoFactorCode] = useState("");
  const [pluginTriggering, setPluginTriggering] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [editorExpanded, setEditorExpanded] = useState(false);
  const [editFamily, setEditFamily] = useState<4 | 6>(4);
  const [nodeSearch, setNodeSearch] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  const snapshot = snapshotQuery.data ?? null;
  const activePluginTask = snapshot?.activeTask ?? null;

  useEffect(() => {
    if (!activePluginTask) return;
    const timer = window.setInterval(() => {
      void queryClient.invalidateQueries({ queryKey: UNLOCK_TEST_SNAPSHOT_KEY });
    }, REFETCH_WHILE_PROBING_MS);
    return () => window.clearInterval(timer);
  }, [activePluginTask, queryClient]);

  const allClients = useMemo(() => clientsQuery.data ?? [], [clientsQuery.data]);
  const execAvailability = useKomariExecAvailability();
  const onlineSummaries = useNodeOnlineSummaries();
  const onlineByUuid = useMemo(
    () => new Map(onlineSummaries.map((item) => [item.uuid, item.online])),
    [onlineSummaries],
  );
  const probeTargetClients = useMemo(
    () =>
      (includeMainland
        ? allClients
        : allClients.filter((client) => getCountryCodeFromRegion(client.region) !== "CN")
      ).filter(
        (client) =>
          !execAvailability.disabledClients[client.uuid] &&
          onlineByUuid.get(client.uuid) !== false,
      ),
    [allClients, includeMainland, execAvailability.disabledClients, onlineByUuid],
  );

  // 统计全站融合后的解锁记录（主题存储 > 节点标签 > 外置插件）
  const resolvedByClient = useMemo(() => {
    const map = new Map<string, ReturnType<typeof resolveNodeUnlockState>>();
    for (const client of allClients) {
      const pluginNode = snapshot?.nodes[client.uuid];
      map.set(
        client.uuid,
        resolveNodeUnlockState({
          storedTag: themeSettings.unlockResults[client.uuid],
          nodeTags: typeof client.tags === "string" ? client.tags : undefined,
          pluginServices: pluginNode?.services,
          pluginUpdatedAt: pluginNode?.updatedAt ?? snapshot?.updatedAt,
        }),
      );
    }
    return map;
  }, [allClients, snapshot, themeSettings.unlockResults]);

  const recordedNodeCount = useMemo(() => {
    let count = 0;
    for (const state of resolvedByClient.values()) {
      if (state && state.entries.some((entry) => entry.status !== "unknown")) {
        count += 1;
      }
    }
    if (allClients.length === 0) {
      const storedCount = Object.keys(themeSettings.unlockResults).length;
      const pluginCount = snapshot ? Object.keys(snapshot.nodes).length : 0;
      return Math.max(storedCount, pluginCount);
    }
    return count;
  }, [allClients.length, resolvedByClient, snapshot, themeSettings.unlockResults]);

  const platformSummary = useMemo(() => {
    const list: Array<readonly UnlockEntry[]> = [];
    if (allClients.length > 0) {
      for (const state of resolvedByClient.values()) {
        if (state) list.push(state.entries);
      }
    } else {
      for (const raw of Object.values(themeSettings.unlockResults)) {
        const parsed = parseUnlockTag(raw);
        if (parsed) list.push(parsed.entries);
      }
    }
    return summarizeUnlockedPlatforms(list);
  }, [allClients.length, resolvedByClient, themeSettings.unlockResults]);

  const filteredClients = useMemo(() => {
    const keyword = nodeSearch.trim().toLowerCase();
    if (!keyword) return allClients;
    return allClients.filter(
      (client) =>
        client.name.toLowerCase().includes(keyword) ||
        client.region.toLowerCase().includes(keyword) ||
        client.uuid.toLowerCase().includes(keyword),
    );
  }, [allClients, nodeSearch]);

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

  const persistOption = useCallback(
    (patch: Record<string, unknown>) => {
      setErrorMessage(null);
      void persistSettings(patch).catch((cause) => {
        if (mountedRef.current) setErrorMessage(`保存失败：${describeError(cause)}`);
      });
    },
    [persistSettings],
  );

  const handleTogglePlatformFilter = useCallback(
    (platformId: UnlockPlatformId) => {
      const visiblePlatforms = themeSettings.unlockBadgePlatforms;
      if (visiblePlatforms.length <= 1 && visiblePlatforms.includes(platformId)) return;
      setErrorMessage(null);
      void persistSettings((currentSettings) => {
        // 快速连续点击时不能使用渲染闭包里的旧列表；在串行写入时读取最新缓存。
        const current = normalizeThemeSettings(currentSettings).unlockBadgePlatforms;
        const exists = current.includes(platformId);
        if (exists && current.length <= 1) return {};
        const next = exists
          ? current.filter((item) => item !== platformId)
          : UNLOCK_PLATFORMS.filter(
              (platform) => current.includes(platform.id) || platform.id === platformId,
            ).map((platform) => platform.id);
        return { unlockBadgePlatforms: next };
      }).catch((cause) => {
        if (mountedRef.current) setErrorMessage(`保存失败：${describeError(cause)}`);
      });
    },
    [persistSettings, themeSettings.unlockBadgePlatforms],
  );

  const handleNativeProbe = useCallback(
    async (targetUuids?: string[]) => {
      if (probing) return;
      const uuids =
        targetUuids && targetUuids.length > 0
          ? targetUuids
          : probeTargetClients.map((client) => client.uuid);
      if (uuids.length === 0) {
        setErrorMessage("当前没有可检测的节点");
        return;
      }

      const controller = new AbortController();
      abortRef.current = controller;
      setProbing(true);
      setProbingUuid(targetUuids?.length === 1 ? targetUuids[0] : null);
      setProbeProgress({ finished: 0, total: uuids.length });
      setErrorMessage(null);
      setStatusMessage(null);

      try {
        const report = await runNativeUnlockProbe(uuids, {
          platforms: themeSettings.unlockBadgePlatforms,
          twoFactorCode: twoFactorCode.trim() || undefined,
          signal: controller.signal,
          onProgress: (finished, total) => {
            if (mountedRef.current) setProbeProgress({ finished, total });
          },
        });

        if (Object.keys(report.updatedResults).length > 0) {
          await persistSettings((current) => {
            const latest = normalizeThemeSettings(current).unlockResults;
            return {
              unlockResults: { ...latest, ...report.updatedResults },
              unlockProbeLastRunAt: report.measuredAt,
            };
          });
        }

        if (mountedRef.current) {
          setNeedTwoFactor(false);
          setTwoFactorCode("");
          setStatusMessage(`原生检测完成：${summarizeReport(report)}。`);
        }
      } catch (cause) {
        if (controller.signal.aborted) return;
        if (mountedRef.current) {
          if (cause instanceof UnlockProbeTwoFactorError) {
            setNeedTwoFactor(true);
          }
          setErrorMessage(describeError(cause));
        }
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
        if (mountedRef.current) {
          setProbing(false);
          setProbingUuid(null);
          setProbeProgress(null);
        }
      }
    },
    [
      persistSettings,
      probeTargetClients,
      probing,
      themeSettings.unlockBadgePlatforms,
      twoFactorCode,
    ],
  );

  const handleManualToggle = useCallback(
    (uuid: string, regionHint: string, platformId: UnlockPlatformId, family: 4 | 6) => {
      setErrorMessage(null);
      void persistSettings((current) => {
        const nextResults = { ...normalizeThemeSettings(current).unlockResults };
        const client = allClients.find((item) => item.uuid === uuid);
        const pluginNode = snapshot?.nodes[uuid];
        // resolvedByClient 来自渲染快照；连点同一平台时必须在写入队列内重新解析。
        const resolved = resolveNodeUnlockState({
          storedTag: nextResults[uuid],
          nodeTags: typeof client?.tags === "string" ? client.tags : undefined,
          pluginServices: pluginNode?.services,
          pluginUpdatedAt: pluginNode?.updatedAt ?? snapshot?.updatedAt,
        });
        const fallbackRegion =
          getCountryCodeFromRegion(client?.region || regionHint) || "";
        const hasStackSplit = Boolean(resolved?.v4 || resolved?.v6);
        const currentV4 =
          resolved?.v4 ?? (!hasStackSplit && resolved ? resolved.entries : []);
        const currentV6 = resolved?.v6 ?? [];
        const nextV4 =
          family === 4
            ? togglePlatformEntry(currentV4, platformId, fallbackRegion)
            : currentV4;
        const nextV6 =
          family === 6
            ? togglePlatformEntry(currentV6, platformId, fallbackRegion)
            : currentV6;
        const serialized =
          hasStackSplit || family === 6 || nextV6.length > 0
            ? serializeUnlockRecord(
                {
                  ...(nextV4.length > 0 ? { v4: nextV4 } : {}),
                  ...(nextV6.length > 0 ? { v6: nextV6 } : {}),
                },
                Date.now(),
              )
            : serializeUnlockRecord(nextV4, Date.now());
        if (serialized) nextResults[uuid] = serialized;
        else delete nextResults[uuid];
        return { unlockResults: nextResults };
      }).catch((cause) => {
        if (mountedRef.current) setErrorMessage(`保存失败：${describeError(cause)}`);
      });
    },
    [allClients, persistSettings, snapshot],
  );

  const handleClearNodeUnlock = useCallback(
    (uuid: string) => {
      setErrorMessage(null);
      void persistSettings((current) => {
        const nextResults = { ...normalizeThemeSettings(current).unlockResults };
        delete nextResults[uuid];
        return { unlockResults: nextResults };
      }).catch((cause) => {
        if (mountedRef.current) setErrorMessage(`清空失败：${describeError(cause)}`);
      });
    },
    [persistSettings],
  );

  const handlePluginProbe = useCallback(async () => {
    if (pluginTriggering || activePluginTask) return;
    setPluginTriggering(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await triggerUnlockTestProbe(undefined);
      setStatusMessage("已触发外置 UnlockTest 插件探测，结果会自动刷新。");
      await queryClient.invalidateQueries({ queryKey: UNLOCK_TEST_SNAPSHOT_KEY });
    } catch (cause) {
      setErrorMessage(describeError(cause));
    } finally {
      setPluginTriggering(false);
    }
  }, [activePluginTask, pluginTriggering, queryClient]);

  const pluginStatus = snapshotQuery.isLoading
    ? "检查中…"
    : snapshot
      ? "已就绪"
      : "未安装（可选）";

  const lastUpdatedText =
    themeSettings.unlockProbeLastRunAt > 0
      ? formatUnlockUpdatedAt(themeSettings.unlockProbeLastRunAt)
      : formatUnlockUpdatedAt(snapshot?.updatedAt);

  return (
    <InstancePanel
      kicker={
        <>
          <span className="instance-panel-kicker-num">12</span>解锁
        </>
      }
      title="IP 解锁（IPv4 + IPv6 双栈）"
      description="自动分别通过 IPv4 与 IPv6 独立检测流媒体与 AI 解锁状态（支持 YouTube 送中识别、Netflix 完整/仅自制剧区分与慢节点自动重试）。卡片单行以绿色完整解锁 / 琥珀单栈或仅自制 / 红色受限区分，并支持点击行首 4/6 切换视图。"
      aside={<Clapperboard size={16} />}
    >
      <div className="flex flex-col gap-4">
        <div className="surface-inset flex flex-col gap-3 px-4 py-4">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[12px] text-[var(--text-secondary)]">
            <span>
              已记录节点：
              {allClients.length > 0
                ? `${recordedNodeCount} / ${allClients.length} 台`
                : `${recordedNodeCount} 台`}
            </span>
            <span>上次检测：{lastUpdatedText}</span>
            <span>外置插件：{pluginStatus}</span>
            {activePluginTask && (
              <span>
                插件探测中：{activePluginTask.finishedCount} / {activePluginTask.totalCount}
              </span>
            )}
          </div>

          {platformSummary.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {platformSummary.map((item) => (
                <span
                  key={item.id}
                  className="unlock-badge"
                  title={`${item.name}：${item.count} 台已解锁`}
                >
                  <span className="unlock-badge-dot" aria-hidden />
                  <span>
                    {item.label} {item.count}
                  </span>
                </span>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void handleNativeProbe()}
              disabled={probing || probeTargetClients.length === 0}
              className="theme-manage-button is-primary is-compact"
            >
              <RefreshCw
                size={13}
                className={probing && !probingUuid ? "animate-spin" : ""}
              />
              <span>
                {probing && !probingUuid
                  ? probeProgress
                    ? `检测中 ${probeProgress.finished}/${probeProgress.total}…`
                    : "检测中…"
                  : probeTargetClients.length > 0
                    ? `一键检测解锁（${probeTargetClients.length} 台）`
                    : "暂无可检测节点"}
              </span>
            </button>

            {snapshot && (
              <>
                <button
                  type="button"
                  onClick={() => void handlePluginProbe()}
                  disabled={pluginTriggering || Boolean(activePluginTask)}
                  className="theme-manage-button is-compact"
                >
                  {activePluginTask
                    ? "插件探测中…"
                    : pluginTriggering
                      ? "提交中…"
                      : "触发插件探测"}
                </button>
                <button
                  type="button"
                  onClick={() => void snapshotQuery.refetch()}
                  disabled={snapshotQuery.isFetching}
                  className="theme-manage-button is-compact"
                >
                  刷新插件快照
                </button>
              </>
            )}

            <label className="flex items-center gap-2 text-[12px] text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={themeSettings.enableUnlockBadges}
                onChange={(event) => {
                  persistOption({ enableUnlockBadges: event.target.checked });
                }}
                className="h-4 w-4 accent-[var(--accent-500)]"
              />
              在节点卡片上显示解锁徽标
            </label>

            <label className="flex items-center gap-2 text-[12px] text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={includeMainland}
                disabled={probing}
                onChange={(event) => setIncludeMainland(event.target.checked)}
                className="h-4 w-4 accent-[var(--accent-500)]"
              />
              检测时包含中国大陆节点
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
                onClick={() => void handleNativeProbe()}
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

          <div className="flex flex-col gap-2 border-t border-[var(--border-subtle)] pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
              <span className="font-medium text-[var(--text-secondary)]">
                卡片展示与检测平台（点击切换）
              </span>
              <button
                type="button"
                onClick={() =>
                  persistOption({ unlockBadgePlatforms: [...DEFAULT_UNLOCK_PLATFORMS] })
                }
                className="text-[11px] text-[var(--text-tertiary)] underline-offset-2 hover:text-[var(--text-primary)] hover:underline"
              >
                恢复默认 6 项（YT / NF / D+ / GPT / TT / PV）
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {UNLOCK_PLATFORMS.map((platform) => {
                const selected = themeSettings.unlockBadgePlatforms.includes(platform.id);
                return (
                  <button
                    key={platform.id}
                    type="button"
                    aria-pressed={selected}
                    title={`${platform.name}（${selected ? "已启用" : "未启用"}）`}
                    onClick={() => handleTogglePlatformFilter(platform.id)}
                    className={`unlock-badge cursor-pointer transition-opacity ${
                      selected ? "" : "is-muted opacity-70 hover:opacity-100"
                    }`}
                  >
                    <span className="unlock-badge-dot" aria-hidden />
                    <span>{platform.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="border-t border-[var(--border-subtle)] pt-3">
            <button
              type="button"
              onClick={() => setEditorExpanded((value) => !value)}
              className="flex items-center gap-1.5 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              {editorExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              按节点手动配置 / 单节点重测（{allClients.length} 台）
            </button>

            {editorExpanded && (
              <div className="mt-3 flex flex-col gap-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elev)] p-0.5 text-[11px]">
                    {([4, 6] as const).map((fam) => {
                      const active = editFamily === fam;
                      return (
                        <button
                          key={fam}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setEditFamily(fam)}
                          className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                            active
                              ? "bg-[var(--progress-cpu)]/15 text-[var(--progress-cpu)]"
                              : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                          }`}
                        >
                          IPv{fam}
                        </button>
                      );
                    })}
                  </div>
                  {allClients.length > 6 && (
                    <input
                      type="search"
                      value={nodeSearch}
                      onChange={(event) => setNodeSearch(event.target.value)}
                      placeholder="按节点名称、地区或 UUID 筛选…"
                      className="surface-inset w-full max-w-xs px-3 py-1.5 text-[12px] outline-none"
                    />
                  )}
                </div>
                {filteredClients.length === 0 ? (
                  <div className="text-[12px] text-[var(--text-tertiary)]">
                    没有匹配的节点。
                  </div>
                ) : (
                  <div className="flex max-h-[360px] flex-col gap-2 overflow-y-auto pr-1">
                    {filteredClients.map((client) => {
                      const resolved = resolvedByClient.get(client.uuid);
                      const hasStackSplit = Boolean(resolved?.v4 || resolved?.v6);
                      const stackEntries =
                        editFamily === 4
                          ? (resolved?.v4 ?? (!hasStackSplit && resolved ? resolved.entries : []))
                          : (resolved?.v6 ?? []);
                      const stackById = new Map(stackEntries.map((entry) => [entry.id, entry]));
                      const hasStored = Boolean(themeSettings.unlockResults[client.uuid]);
                      const sourceLabel = hasStored
                        ? resolved?.v4 && resolved?.v6
                          ? "双栈"
                          : resolved?.v6 && !resolved?.v4
                            ? "仅 V6"
                            : "已保存"
                        : resolved?.source === "tag"
                          ? "节点标签"
                          : resolved?.source === "plugin"
                            ? "插件快照"
                            : "未配置";

                      return (
                        <div
                          key={client.uuid}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-elev)] px-3 py-2"
                        >
                          <div className="flex min-w-[140px] items-center gap-2">
                            <Flag region={client.region} size={14} />
                            <span
                              className="max-w-[160px] truncate text-[12px] font-medium text-[var(--text-primary)]"
                              title={client.name}
                            >
                              {client.name}
                            </span>
                            <span className="text-[10px] text-[var(--text-tertiary)]">
                              {sourceLabel}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            {themeSettings.unlockBadgePlatforms.map((platformId) => {
                              const spec = UNLOCK_PLATFORMS.find((p) => p.id === platformId)!;
                              const entry = stackById.get(platformId);
                              const isUnlocked = entry?.status === "unlocked";
                              const isOriginals = entry?.status === "originals";
                              const regionSuffix = entry?.region ? ` ${entry.region}` : "";
                              const stateHint = isOriginals
                                ? "仅自制"
                                : isUnlocked
                                  ? "已解锁"
                                  : "未解锁";
                              return (
                                <button
                                  key={platformId}
                                  type="button"
                                  aria-pressed={isUnlocked || isOriginals}
                                  title={`点击切换 ${client.name} 的 IPv${editFamily} ${spec.name} 解锁状态（当前：${stateHint}${
                                    entry?.region ? ` · 地区 ${entry.region}` : ""
                                  }）`}
                                  onClick={() =>
                                    handleManualToggle(
                                      client.uuid,
                                      client.region,
                                      platformId,
                                      editFamily,
                                    )
                                  }
                                  className={`unlock-badge cursor-pointer transition-opacity ${
                                    isUnlocked
                                      ? ""
                                      : isOriginals
                                        ? "is-partial"
                                        : "is-blocked opacity-85 hover:opacity-100"
                                  }`}
                                >
                                  <span className="unlock-badge-dot" aria-hidden />
                                  <span>
                                    {spec.label}
                                    {regionSuffix && (
                                      <span className="unlock-badge-region">{regionSuffix}</span>
                                    )}
                                  </span>
                                </button>
                              );
                            })}

                            <button
                              type="button"
                              disabled={probing}
                              title={`通过 Komari 原生远程执行双栈重测 ${client.name}`}
                              onClick={() => void handleNativeProbe([client.uuid])}
                              className="ml-1 inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50"
                            >
                              <RefreshCw
                                size={11}
                                className={probingUuid === client.uuid ? "animate-spin" : ""}
                              />
                              <span>测</span>
                            </button>

                            {hasStored && (
                              <button
                                type="button"
                                title={`清空 ${client.name} 已保存的解锁记录`}
                                onClick={() => handleClearNodeUnlock(client.uuid)}
                                className="inline-flex items-center rounded-md border border-[var(--border-subtle)] px-1.5 py-1 text-[11px] text-[var(--text-tertiary)] hover:text-[var(--status-error)]"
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
            数据优先级：本页检测/手动保存 &gt; 节点标签（支持单栈{" "}
            <code>unlock:yt=US,nf=JP</code> 与双栈{" "}
            <code>unlock:v4:!yt=CN,nf=US|v6:yt=US,nf=US</code>）&gt; 外置 UnlockTest 插件快照。
          </p>
        </div>
      </div>
    </InstancePanel>
  );
}
