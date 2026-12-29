import { useCallback, useEffect, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { useMinuteClock } from "@/hooks/useClock";
import { useAllNodeMeta, useAllNodeMetrics, useNodeStoreStatus } from "@/hooks/useNode";
import { usePublicConfig } from "@/hooks/usePublicConfig";
import { useThemeSettings } from "@/hooks/useThemeSettings";
import { pushTransientAlert } from "@/services/alertCenter";
import {
  AUTO_PROBE_KINDS,
  computeNextRetryAt,
  getProbeSchedulerStatusSnapshot,
  isProbeAutoDue,
  runProbeKind,
  setProbeSchedulerKindStatus,
  subscribeProbeSchedulerStatus,
  type ProbeRunKind,
  type ProbeRunOutcome,
} from "@/services/probeAutomation";
import {
  buildProbeFactItems,
  formatProbeChangeMessage,
  observeProbeResults,
  type ProbeHistoryKind,
} from "@/services/probeHistory";

export const PROBE_RUN_KIND_LABELS: Record<ProbeRunKind, string> = {
  outbound: "去程路由",
  unlock: "流媒体解锁",
  ipPurity: "IP 纯净度",
};

const RECORDED_HISTORY_KINDS: readonly ProbeHistoryKind[] = [
  "route",
  "outbound",
  "unlock",
  "ipPurity",
];

/** 同一页面内已经发起、尚未结算的自动探测，避免定时器或 StrictMode 重复触发。 */
const inFlightKinds = new Set<ProbeRunKind>();

function describeUnknownError(cause: unknown): string {
  if (cause instanceof Error) return cause.message || cause.name || "未知错误";
  if (typeof cause === "string" && cause.trim()) return cause.trim();
  return "未知错误";
}

function formatClock(timestamp: number): string {
  return new Intl.DateTimeFormat("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(timestamp);
}

/** 手动触发一次探测（面板的「立即检测 / 重测过期项」按钮共用）。 */
export function useProbeRunner() {
  const themeSettings = useThemeSettings();
  const allMeta = useAllNodeMeta();
  const allMetrics = useAllNodeMetrics();
  const queryClient = useQueryClient();
  const publicConfig = usePublicConfig();
  const fallbackConfig = publicConfig.data;
  return useCallback(
    (
      kind: ProbeRunKind,
      options: { staleOnly?: boolean; twoFactorCode?: string } = {},
    ): Promise<ProbeRunOutcome> =>
      runProbeKind(kind, {
        settings: themeSettings,
        nodes: allMeta,
        metrics: allMetrics,
        queryClient,
        fallbackConfig,
        mode: "manual",
        staleOnly: options.staleOnly,
        twoFactorCode: options.twoFactorCode,
      }),
    [themeSettings, allMeta, allMetrics, queryClient, fallbackConfig],
  );
}

export function useProbeSchedulerStatus() {
  return useSyncExternalStore(
    subscribeProbeSchedulerStatus,
    getProbeSchedulerStatusSnapshot,
    getProbeSchedulerStatusSnapshot,
  );
}

/**
 * 后台自动探测调度（仅管理员登录且应用标签页处于可见状态时运行）：
 * - 去程 / 解锁 / 纯净度各自按开启状态与间隔到期触发，同一页面内不会并发重复；
 * - 仅处理在线节点；「仅补缺失结果」时只补无结果的目标；
 * - 失败按 10 → 20 → 40 → 80 → 120 分钟退避，并产生一条「探测失败」告警；
 * - 需要 2FA 的后台直接跳过自动探测，不反复尝试；
 * - 成功时结果写入 theme settings，设置变更再触发结果变化记录与「探测变化」告警。
 */
export function useAutoProbeScheduler() {
  const themeSettings = useThemeSettings();
  const auth = useAuth();
  const allMeta = useAllNodeMeta();
  const allMetrics = useAllNodeMetrics();
  const queryClient = useQueryClient();
  const publicConfig = usePublicConfig();
  const fallbackConfig = publicConfig.data;
  const { hydrated } = useNodeStoreStatus();
  const minuteNow = useMinuteClock(true);
  const loggedIn = auth.data?.logged_in === true;

  useEffect(() => {
    if (!hydrated || !themeSettings.isReady || !loggedIn) return;
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    if (allMeta.length === 0) return;
    const now = Math.max(Date.now(), minuteNow);
    for (const kind of AUTO_PROBE_KINDS) {
      if (inFlightKinds.has(kind)) continue;
      if (!isProbeAutoDue(kind, themeSettings, now)) continue;
      const settingsSnapshot = themeSettings;
      inFlightKinds.add(kind);
      void (async () => {
        let outcome: ProbeRunOutcome;
        try {
          outcome = await runProbeKind(kind, {
            settings: settingsSnapshot,
            nodes: allMeta,
            metrics: allMetrics,
            queryClient,
            fallbackConfig,
            mode: "auto",
          });
        } catch (cause) {
          outcome = { ok: false, updatedCount: 0, error: describeUnknownError(cause) };
        } finally {
          inFlightKinds.delete(kind);
        }
        const at = Date.now();
        const previous = getProbeSchedulerStatusSnapshot()[kind];
        if (outcome.ok) {
          setProbeSchedulerKindStatus(kind, {
            lastAttemptAt: at,
            failedCount: 0,
            nextRetryAt: 0,
            lastError: null,
            skipReason: outcome.skippedReason ?? null,
          });
          return;
        }
        if (outcome.twoFactorRequired) {
          const failedCount = (previous?.failedCount ?? 0) + 1;
          setProbeSchedulerKindStatus(kind, {
            lastAttemptAt: at,
            failedCount,
            nextRetryAt: computeNextRetryAt(at, failedCount),
            lastError: null,
            skipReason: "后台开启了 2FA，自动探测已跳过；请到对应面板手动检测",
          });
          return;
        }
        const failedCount = (previous?.failedCount ?? 0) + 1;
        const nextRetryAt = computeNextRetryAt(at, failedCount);
        setProbeSchedulerKindStatus(kind, {
          lastAttemptAt: at,
          failedCount,
          nextRetryAt,
          lastError: outcome.error ?? "自动探测失败",
          skipReason: null,
        });
        pushTransientAlert(
          {
            uuid: "system",
            nodeName: PROBE_RUN_KIND_LABELS[kind],
            kind: "probeFailure",
            message: `自动探测失败（连续第 ${failedCount} 次）：${outcome.error ?? "未知错误"}；将于 ${formatClock(nextRetryAt)} 重试。`,
          },
          at,
        );
      })();
    }
  }, [
    allMeta,
    allMetrics,
    fallbackConfig,
    hydrated,
    loggedIn,
    minuteNow,
    queryClient,
    themeSettings,
  ]);
}

/**
 * 结果变化记录器（仅管理员登录且节点 store 已水合时运行）：
 * 把当前四类探测结果解析成「事实快照」写入 localStorage，和历史比较后：
 * - 首次只建立基线，不刷屏；
 * - 有变化时写入快照，并为每个变化目标产生一条「探测变化」告警；
 * - 仅时间戳刷新、结果相同不会产生告警。
 */
export function useProbeChangeRecorder() {
  const themeSettings = useThemeSettings();
  const auth = useAuth();
  const allMeta = useAllNodeMeta();
  const { hydrated } = useNodeStoreStatus();
  const loggedIn = auth.data?.logged_in === true;

  useEffect(() => {
    if (!hydrated || !themeSettings.isReady || !loggedIn) return;
    const names: Record<string, string> = {};
    for (const meta of allMeta) names[meta.uuid] = meta.name;
    for (const kind of RECORDED_HISTORY_KINDS) {
      const items = buildProbeFactItems(kind, themeSettings, names);
      if (Object.keys(items).length === 0) continue;
      const changes = observeProbeResults(kind, items);
      for (const change of changes) {
        if (change.status === "removed") continue;
        pushTransientAlert({
          uuid: change.nodeUuid,
          nodeName: change.label,
          kind: "probeChange",
          message: formatProbeChangeMessage(change),
        });
      }
    }
  }, [
    allMeta,
    hydrated,
    loggedIn,
    themeSettings,
  ]);
}
