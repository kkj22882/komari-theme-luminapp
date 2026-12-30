import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Activity, AlertTriangle, CheckCircle2, Clock3, RefreshCw, Trash2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { InstancePanel } from "@/components/instance/InstancePanel";
import { useMinuteClock } from "@/hooks/useClock";
import { useAllNodeMeta, useAllNodeMetrics, useNodeStoreStatus } from "@/hooks/useNode";
import {
  PROBE_RUN_KIND_LABELS,
  useProbeRunner,
  useProbeSchedulerStatus,
} from "@/hooks/useAutoProbeScheduler";
import { useThemeSettings } from "@/hooks/useThemeSettings";
import { saveLatestThemeSettingsPatch, usePublicConfig } from "@/hooks/usePublicConfig";
import {
  countStaleProbeResults,
  getProbePendingSummary,
  isProbeAutoDue,
  msUntilProbeAutoDue,
  pruneStaleProbeResults,
  type ProbeRunKind,
} from "@/services/probeAutomation";
import { normalizeThemeSettings } from "@/utils/themeSettings";
import {
  PROBE_HISTORY_KINDS,
  diffProbeItems,
  formatProbeChangeMessage,
  getProbeHistory,
  getProbeHistoryVersion,
  subscribeProbeHistory,
  type ProbeHistoryKind,
} from "@/services/probeHistory";
import { parseTransitRoute } from "@/utils/transitRoute";

export type ProbeOperationKind = "route" | "outbound" | "unlock" | "ipPurity";

export interface ProbeOperationSummary {
  kind: ProbeOperationKind;
  label: string;
  description: string;
  href: string;
  lastRunAt: number;
  coveredNodes: number;
  coveragePct: number;
  stale: boolean;
  automatic: boolean;
  note: string;
}

interface ProbeRunLogEntry {
  kind: ProbeOperationKind;
  at: number;
  coveredNodes: number;
}

const PROBE_LOG_STORAGE_KEY = "luminapp:probe-operations:log:v1";
const PROBE_LOG_LIMIT = 40;
const STALE_AFTER_MS = 24 * 60 * 60 * 1000;

const PROBE_LABELS: Record<ProbeOperationKind, string> = {
  route: "三网回程",
  outbound: "去程路由",
  unlock: "流媒体 / AI 解锁",
  ipPurity: "IP 纯净度",
};

const PROBE_DESCRIPTIONS: Record<ProbeOperationKind, string> = {
  route: "每个节点按北京 / 上海 / 广东探测三网回程线路。",
  outbound: "从已配置的大陆探测源向目标节点发起去程路由检测。",
  unlock: "检测流媒体与 AI 服务的 IPv4 / IPv6 解锁状态。",
  ipPurity: "检测 IP 类型、风险信号、DNSBL 与纯净度评分。",
};

const PROBE_HREFS: Record<ProbeOperationKind, string> = {
  route: "#probe-panel-route",
  outbound: "#probe-panel-outbound",
  unlock: "#probe-panel-unlock",
  ipPurity: "#probe-panel-ip-purity",
};

function hasRouteResult(
  value: string | Partial<Record<"beijing" | "shanghai" | "guangzhou", string>> | undefined,
) {
  if (typeof value === "string") return Boolean(parseTransitRoute(value));
  if (!value || typeof value !== "object") return false;
  return Object.values(value).some((tag) => Boolean(tag && parseTransitRoute(tag)));
}

function readProbeRunLog(): ProbeRunLogEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(PROBE_LOG_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is ProbeRunLogEntry =>
          Boolean(item) &&
          typeof item === "object" &&
          typeof (item as ProbeRunLogEntry).kind === "string" &&
          (item as ProbeRunLogEntry).kind in PROBE_LABELS &&
          Number.isFinite((item as ProbeRunLogEntry).at) &&
          Number.isFinite((item as ProbeRunLogEntry).coveredNodes),
      )
      .slice(0, PROBE_LOG_LIMIT);
  } catch {
    return [];
  }
}

function writeProbeRunLog(entries: ProbeRunLogEntry[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      PROBE_LOG_STORAGE_KEY,
      JSON.stringify(entries.slice(0, PROBE_LOG_LIMIT)),
    );
  } catch {
    // 隐私模式或配额不足时仅保留组件内状态。
  }
}

export function formatProbeAge(now: number, timestamp: number): string {
  if (!timestamp || !Number.isFinite(timestamp)) return "从未运行";
  const diff = Math.max(0, now - timestamp);
  if (diff < 60_000) return "刚刚";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  return `${Math.floor(diff / 86_400_000)} 天前`;
}

function formatExactTime(timestamp: number): string {
  if (!timestamp) return "尚未记录";
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(timestamp);
}

function formatShortClock(timestamp: number): string {
  return new Intl.DateTimeFormat("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(timestamp);
}

export interface RecentProbeHistoryEntry {
  at: number;
  kind: ProbeHistoryKind;
  summary: string;
}

/** 把本机快照历史还原为最近的「变化」列表（相邻快照逐项 diff，按时间倒序）。 */
export function collectRecentProbeHistory(limit = 20): RecentProbeHistoryEntry[] {
  const entries: RecentProbeHistoryEntry[] = [];
  for (const kind of PROBE_HISTORY_KINDS) {
    const snapshots = getProbeHistory(kind);
    for (let index = 1; index < snapshots.length; index += 1) {
      const previous = snapshots[index - 1];
      const current = snapshots[index];
      if (!previous || !current) continue;
      const changes = diffProbeItems(kind, previous.items, current.items);
      for (const change of changes) {
        entries.push({
          at: current.at,
          kind,
          summary: formatProbeChangeMessage(change),
        });
      }
    }
  }
  return entries.sort((left, right) => right.at - left.at).slice(0, limit);
}

const PROBE_HISTORY_KIND_LABELS: Record<ProbeHistoryKind, string> = {
  route: "回程",
  outbound: "去程",
  unlock: "解锁",
  ipPurity: "纯净度",
};

export function buildProbeOperationSummaries({
  now,
  totalNodes,
  nodeUuids,
  settings,
}: {
  now: number;
  totalNodes: number;
  nodeUuids?: readonly string[];
  settings: ReturnType<typeof useThemeSettings>;
}): ProbeOperationSummary[] {
  const allowedUuids = nodeUuids ? new Set(nodeUuids) : null;
  const countFor = <T,>(
    entries: Record<string, T>,
    predicate: (value: T) => boolean,
  ) =>
    Object.entries(entries).filter(
      ([uuid, value]) => (!allowedUuids || allowedUuids.has(uuid)) && predicate(value),
    ).length;
  const routeCovered = countFor(settings.routeProbeResults, hasRouteResult);
  const outboundCovered = countFor(
    settings.outboundRouteResults,
    (entry) =>
      Boolean(entry) &&
      typeof entry === "object" &&
      Object.keys(entry as Record<string, unknown>).length > 0,
  );
  const unlockCovered = countFor(settings.unlockResults, (value) => Boolean(value));
  const purityCovered = countFor(
    settings.ipPurityResults,
    (entry) => {
      if (!entry || typeof entry !== "object") return false;
      const item = entry as { v4?: unknown; v6?: unknown };
      return Boolean(item.v4 || item.v6);
    },
  );
  const routeAutomatic = settings.routeProbeAutoEnabled;
  const rows: Array<{
    kind: ProbeOperationKind;
    lastRunAt: number;
    coveredNodes: number;
    automatic: boolean;
    note: string;
  }> = [
    {
      kind: "route",
      lastRunAt: settings.routeProbeLastRunAt,
      coveredNodes: routeCovered,
      automatic: routeAutomatic,
      note: routeAutomatic
        ? `管理员打开首页时按 ${settings.probeAutoIntervalHours.route} 小时间隔自动补测${
            settings.probeAutoMissingOnly.route ? "缺失" : "过期"
          }节点（${settings.probeAutoCooldownMinutes} 分钟冷却）`
        : "自动补测已关闭，仅手动检测",
    },
    {
      kind: "outbound",
      lastRunAt: settings.outboundRouteProbeLastRunAt,
      coveredNodes: outboundCovered,
      automatic: settings.probeAutoEnabled.outbound,
      note:
        settings.outboundRouteSources.length > 0
          ? `已配置 ${settings.outboundRouteSources.length} 个探测源，${
              settings.probeAutoEnabled.outbound
                ? `每 ${settings.probeAutoIntervalHours.outbound} 小时自动检测（仅在线节点）`
                : "仅手动检测"
            }`
          : "尚未配置去程探测源，请先到去程路由面板添加",
    },
    {
      kind: "unlock",
      lastRunAt: settings.unlockProbeLastRunAt,
      coveredNodes: unlockCovered,
      automatic: settings.probeAutoEnabled.unlock,
      note: settings.probeAutoEnabled.unlock
        ? `每 ${settings.probeAutoIntervalHours.unlock} 小时自动检测在线节点${
            settings.probeAutoMissingOnly.unlock ? "（仅补缺失结果）" : ""
          }；结果变化会产生提醒`
        : "仅手动检测；不会在后台自动发起解锁探测",
    },
    {
      kind: "ipPurity",
      lastRunAt: settings.ipPurityProbeLastRunAt,
      coveredNodes: purityCovered,
      automatic: settings.probeAutoEnabled.ipPurity,
      note: settings.probeAutoEnabled.ipPurity
        ? `每 ${settings.probeAutoIntervalHours.ipPurity} 小时自动检测在线节点${
            settings.probeAutoMissingOnly.ipPurity ? "（仅补缺失结果）" : ""
          }；可选 API Key 只在当前页面内存中保留`
        : "仅手动检测；可选第三方 API Key 只在当前页面内存中保留",
    },
  ];

  return rows.map((row) => ({
    kind: row.kind,
    label: PROBE_LABELS[row.kind],
    description: PROBE_DESCRIPTIONS[row.kind],
    href: PROBE_HREFS[row.kind],
    lastRunAt: row.lastRunAt,
    coveredNodes: row.coveredNodes,
    coveragePct: totalNodes > 0 ? Math.round((row.coveredNodes / totalNodes) * 100) : 0,
    stale:
      row.lastRunAt > 0
        ? now - row.lastRunAt >= STALE_AFTER_MS
        : row.coveredNodes > 0,
    automatic: row.automatic,
    note: row.note,
  }));
}

function ProbeStatusIcon({ stale, covered }: { stale: boolean; covered: number }) {
  if (covered === 0) {
    return <Clock3 size={16} className="text-[var(--text-tertiary)]" aria-hidden />;
  }
  if (stale) {
    return <AlertTriangle size={16} className="text-[var(--status-warning)]" aria-hidden />;
  }
  return <CheckCircle2 size={16} className="text-[var(--status-success)]" aria-hidden />;
}

export function ProbeOperationsPanel({ nodeUuids }: { nodeUuids: readonly string[] }) {
  const settings = useThemeSettings();
  const now = useMinuteClock(true);
  const allMeta = useAllNodeMeta();
  const allMetrics = useAllNodeMetrics();
  const runProbe = useProbeRunner();
  const schedulerStatus = useProbeSchedulerStatus();
  const historyVersion = useSyncExternalStore(
    subscribeProbeHistory,
    getProbeHistoryVersion,
    getProbeHistoryVersion,
  );
  const [running, setRunning] = useState<ProbeRunKind | "all" | null>(null);
  const queryClient = useQueryClient();
  const { data: publicConfig } = usePublicConfig();
  const { hydrated: nodeStoreHydrated } = useNodeStoreStatus();
  const [cleaningStale, setCleaningStale] = useState(false);
  const [confirmingCleanStale, setConfirmingCleanStale] = useState(false);
  const [twoFactorCode, setTwoFactorCode] = useState("");
  const knownUuids = useMemo(() => new Set(allMeta.map((node) => node.uuid)), [allMeta]);
  const staleResultSummary = useMemo(
    () => countStaleProbeResults(settings, knownUuids),
    [settings, knownUuids],
  );
  // 节点列表尚未 hydrated 时 allMeta 为空，knownUuids 也是空集合——
  // 此时绝不能提供“清理”，否则会把全部节点的结果都当成失效数据删掉。
  const canCleanStaleResults =
    nodeStoreHydrated && knownUuids.size > 0 && staleResultSummary.total > 0;
  const [operationNote, setOperationNote] = useState<{
    tone: "ok" | "error" | "info";
    text: string;
  } | null>(null);
  const pendingByKind = useMemo(
    () => ({
      outbound: getProbePendingSummary("outbound", settings, allMeta, allMetrics, now),
      unlock: getProbePendingSummary("unlock", settings, allMeta, allMetrics, now),
      ipPurity: getProbePendingSummary("ipPurity", settings, allMeta, allMetrics, now),
    }),
    [allMeta, allMetrics, now, settings],
  );
  // historyVersion 来自外部 store 订阅；版本变化会触发重渲染，此处直接读取最新快照。
  void historyVersion;
  const recentHistory = collectRecentProbeHistory(20);
  const summaries = useMemo(
    () =>
      buildProbeOperationSummaries({
        now,
        totalNodes: nodeUuids.length,
        nodeUuids,
        settings,
      }),
    [nodeUuids, now, settings],
  );
  const totalNodes = nodeUuids.length;
  const [runLog, setRunLog] = useState<ProbeRunLogEntry[]>(() => readProbeRunLog());
  const previousRunAtRef = useRef<Record<ProbeOperationKind, number>>({
    route: settings.routeProbeLastRunAt,
    outbound: settings.outboundRouteProbeLastRunAt,
    unlock: settings.unlockProbeLastRunAt,
    ipPurity: settings.ipPurityProbeLastRunAt,
  });

  useEffect(() => {
    const previous = previousRunAtRef.current;
    const next: Record<ProbeOperationKind, number> = {
      route: settings.routeProbeLastRunAt,
      outbound: settings.outboundRouteProbeLastRunAt,
      unlock: settings.unlockProbeLastRunAt,
      ipPurity: settings.ipPurityProbeLastRunAt,
    };
    const entries: ProbeRunLogEntry[] = [];
    for (const summary of summaries) {
      const lastRunAt = next[summary.kind];
      if (lastRunAt > previous[summary.kind] && lastRunAt > 0) {
        entries.push({
          kind: summary.kind,
          at: lastRunAt,
          coveredNodes: summary.coveredNodes,
        });
      }
    }
    previousRunAtRef.current = next;
    if (entries.length === 0) return;
    const merged = [...entries, ...readProbeRunLog()]
      .sort((left, right) => right.at - left.at)
      .slice(0, PROBE_LOG_LIMIT);
    writeProbeRunLog(merged);
    setRunLog(merged);
  }, [settings, summaries]);

  const staleCount = summaries.filter((item) => item.coveredNodes > 0 && item.stale).length;
  const emptyCount = summaries.filter((item) => item.coveredNodes === 0).length;
  const totalPending = pendingByKind.outbound.pending + pendingByKind.unlock.pending + pendingByKind.ipPurity.pending;

  const runOneKind = async (kind: ProbeRunKind, staleOnly: boolean) => {
    if (running) return;
    setRunning(kind);
    setOperationNote(null);
    try {
      const outcome = await runProbe(kind, {
        staleOnly,
        twoFactorCode: twoFactorCode.trim() || undefined,
      });
      const label = PROBE_RUN_KIND_LABELS[kind];
      if (outcome.twoFactorRequired) {
        setOperationNote({
          tone: "info",
          text: `${label}：后台开启了 2FA，请在上方输入 6 位动态验证码后重新点击重测。`,
        });
        return;
      }
      if (outcome.ok) {
        setOperationNote({
          tone: "ok",
          text:
            outcome.updatedCount > 0
              ? `${label}：已更新 ${outcome.updatedCount} 条结果${outcome.skippedReason ? `；${outcome.skippedReason}` : ""}`
              : `${label}：${outcome.skippedReason ?? "没有需要更新的结果"}`,
        });
      } else {
        setOperationNote({
          tone: "error",
          text: `${label}：${outcome.error ?? "执行失败"}${
            outcome.twoFactorRequired ? "（后台开启了 2FA，请到该面板的 2FA 输入框手动执行）" : ""
          }`,
        });
      }
    } catch (cause) {
      setOperationNote({
        tone: "error",
        text: `${PROBE_RUN_KIND_LABELS[kind]}：${cause instanceof Error ? cause.message : "执行失败"}`,
      });
    } finally {
      setRunning(null);
    }
  };

  const runAllStale = async () => {
    if (running) return;
    const kinds = (["outbound", "unlock", "ipPurity"] as const).filter(
      (kind) => pendingByKind[kind].pending > 0,
    );
    if (kinds.length === 0) {
      setOperationNote({ tone: "info", text: "没有过期或缺失的结果需要重测。" });
      return;
    }
    setRunning("all");
    setOperationNote(null);
    const messages: string[] = [];
    let failed = false;
    for (const kind of kinds) {
      const label = PROBE_RUN_KIND_LABELS[kind];
      try {
        const outcome = await runProbe(kind, {
          staleOnly: true,
          twoFactorCode: twoFactorCode.trim() || undefined,
        });
        if (outcome.twoFactorRequired) {
          setOperationNote({
            tone: "info",
            text: "后台开启了 2FA：过期项未重测。请在上方输入 6 位动态验证码后重新点击重测。",
          });
          setRunning(null);
          return;
        }
        if (outcome.ok) {
          messages.push(`${label}更新 ${outcome.updatedCount} 条`);
        } else {
          failed = true;
          messages.push(`${label}失败：${outcome.error ?? "未知错误"}`);
        }
      } catch (cause) {
        failed = true;
        messages.push(`${label}失败：${cause instanceof Error ? cause.message : "未知错误"}`);
      }
    }
    setOperationNote({
      tone: failed ? "error" : "ok",
      text: `过期项重测完成：${messages.join("；")}`,
    });
    setRunning(null);
  };

  const cleanStaleResults = async () => {
    if (cleaningStale || staleResultSummary.total === 0) return;
    if (!nodeStoreHydrated || knownUuids.size === 0) {
      setConfirmingCleanStale(false);
      setOperationNote({
        tone: "info",
        text: "节点列表尚未加载完成，暂时无法判断哪些结果已失效，请稍后重试。",
      });
      return;
    }
    setConfirmingCleanStale(false);
    setCleaningStale(true);
    setOperationNote(null);
    try {
      await saveLatestThemeSettingsPatch(queryClient, publicConfig, (current) => {
        const normalized = normalizeThemeSettings(current);
        return pruneStaleProbeResults(normalized, knownUuids);
      });
      setOperationNote({
        tone: "ok",
        text: `已清理 ${staleResultSummary.total} 条失效节点探测数据（当前节点已不存在）。`,
      });
    } catch (cause) {
      setOperationNote({
        tone: "error",
        text: `清理失效节点数据失败：${cause instanceof Error ? cause.message : "未知错误"}`,
      });
    } finally {
      setCleaningStale(false);
    }
  };

  const renderCardExtras = (summary: ProbeOperationSummary) => {
    if (summary.kind === "route") {
      return (
        <div className="mt-auto flex flex-col gap-1.5">
          <p className="text-[10px] leading-relaxed text-[var(--text-tertiary)]">
            {settings.routeProbeAutoEnabled
              ? "首页自动补测：仅管理员打开首页且标签页可见时运行（24 小时间隔 / 30 分钟冷却）。"
              : "自动补测已关闭，可在首页手动检测回程。"}
          </p>
          <a
            href={summary.href}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent-500)] hover:underline"
          >
            前往检测 / 查看详细数据
          </a>
        </div>
      );
    }
    const kind = summary.kind as ProbeRunKind;
    const pending = pendingByKind[kind];
    const status = schedulerStatus[kind];
    const enabled = settings.probeAutoEnabled[kind];
    const dueNow = enabled && isProbeAutoDue(kind, settings, now);
    const until = msUntilProbeAutoDue(kind, settings, now);
    const statusText = !enabled
      ? "自动检测未开启"
      : dueNow
        ? "已到期，等待自动执行"
        : until > 0
          ? `约 ${formatExactTime(now + until)} 自动检测`
          : "等待自动执行";
    const retrying = Boolean(status && status.nextRetryAt > now);
    return (
      <div className="mt-auto flex flex-col gap-1.5">
        <p className="text-[10px] leading-relaxed text-[var(--text-tertiary)]">
          {statusText}
          {pending.pending > 0 ? ` · 过期/缺失 ${pending.pending} / ${pending.total}` : ""}
        </p>
        {enabled && status?.skipReason && (
          <p className="text-[10px] leading-relaxed text-[var(--text-tertiary)]">
            上次自动：{status.skipReason}
          </p>
        )}
        {enabled && retrying && (
          <p className="rounded-md bg-[color-mix(in_srgb,var(--status-danger)_10%,transparent)] px-2 py-1 text-[10px] leading-relaxed text-[var(--status-danger)]">
            自动探测失败（{status?.lastError ?? "未知错误"}），已退避；约{" "}
            {formatShortClock(status!.nextRetryAt)} 重试。
          </p>
        )}
        {enabled && !retrying && status?.lastError && (
          <p className="text-[10px] leading-relaxed text-[var(--status-danger)]">
            上次失败：{status.lastError}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void runOneKind(kind, true)}
            disabled={running !== null || pending.pending === 0}
            className="control-button inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw
              size={12}
              aria-hidden
              className={running === kind ? "animate-spin" : undefined}
            />
            {running === kind
              ? "检测中…"
              : pending.pending > 0
                ? `重测过期项（${pending.pending}）`
                : "无过期项"}
          </button>
          {retrying && (
            <button
              type="button"
              onClick={() => void runOneKind(kind, false)}
              disabled={running !== null}
              className="control-button px-2 py-1 text-[11px] font-medium disabled:opacity-50"
            >
              重试失败项
            </button>
          )}
        </div>
        <a
          href={summary.href}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent-500)] hover:underline"
        >
          前往检测 / 查看详细数据
        </a>
      </div>
    );
  };

  return (
    <InstancePanel
      title="探针运营中心"
      description="统一查看回程、去程、解锁与 IP 纯净度的覆盖率和数据新鲜度；详细检测仍由下方各面板执行。"
      aside={<Activity size={16} />}
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-tertiary)]">
          <span>共 {totalNodes} 台节点</span>
          {staleCount > 0 && (
            <span className="rounded-full bg-[color-mix(in_srgb,var(--status-warning)_14%,transparent)] px-2 py-0.5 text-[var(--status-warning)]">
              {staleCount} 类探测超过 24 小时未更新
            </span>
          )}
          {emptyCount > 0 && (
            <span className="rounded-full border border-[var(--border-subtle)] px-2 py-0.5">
              {emptyCount} 类尚无结果
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void runAllStale()}
            disabled={running !== null || totalPending === 0}
            className="control-button inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw
              size={13}
              aria-hidden
              className={running === "all" ? "animate-spin" : undefined}
            />
            {running === "all"
              ? "正在重测过期项…"
              : totalPending > 0
                ? `一键重测过期项（${totalPending} 条在线目标）`
                : "在线目标均无过期结果"}
          </button>
          <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-tertiary)]">
            2FA 验证码
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={twoFactorCode}
              onChange={(event) => setTwoFactorCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
              placeholder="已开启时填 6 位"
              className="w-24 rounded-md border border-[var(--border-subtle)] bg-transparent px-2 py-1 text-[12px] text-[var(--text-primary)] outline-none focus:border-[var(--accent-500)]"
              aria-label="2FA 验证码（已开启两步验证时填写）"
            />
          </label>
          {canCleanStaleResults &&
            (confirmingCleanStale ? (
              <span className="inline-flex flex-wrap items-center gap-2">
                <span className="text-[11px] text-[var(--status-warning)]">
                  确认删除这 {staleResultSummary.total} 条已不在节点列表中的探测结果？
                </span>
                <button
                  type="button"
                  onClick={() => void cleanStaleResults()}
                  disabled={cleaningStale || running !== null}
                  className="control-button inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Trash2 size={13} aria-hidden />
                  {cleaningStale ? "正在清理…" : "确认清理"}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmingCleanStale(false)}
                  disabled={cleaningStale}
                  className="control-button inline-flex items-center px-3 py-1.5 text-[12px] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  取消
                </button>
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmingCleanStale(true)}
                disabled={cleaningStale || running !== null}
                className="control-button inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium disabled:cursor-not-allowed disabled:opacity-50"
                title="删除已不在节点列表中的探测结果条目，减小 theme_settings 体积"
              >
                <Trash2 size={13} aria-hidden />
                清理失效节点数据（{staleResultSummary.total} 条）
              </button>
            ))}
          <span className="text-[11px] text-[var(--text-tertiary)]">
            仅重测结果缺失或超过对应间隔的在线节点；回程由首页自动补测。
          </span>
        </div>
        {operationNote && (
          <p
            role="status"
            className={
              operationNote.tone === "error"
                ? "rounded-lg border border-[var(--status-danger)] px-3 py-2 text-[11px] text-[var(--status-danger)]"
                : operationNote.tone === "ok"
                  ? "rounded-lg border border-[var(--status-success)] px-3 py-2 text-[11px] text-[var(--status-success)]"
                  : "rounded-lg border border-[var(--border-subtle)] px-3 py-2 text-[11px] text-[var(--text-secondary)]"
            }
          >
            {operationNote.text}
          </p>
        )}

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {summaries.map((summary) => (
            <section
              key={summary.kind}
              className="surface-inset flex min-w-0 flex-col gap-2 px-3 py-3"
              aria-label={`${summary.label}探针状态`}
            >
              <div className="flex items-center gap-2">
                <ProbeStatusIcon
                  stale={summary.stale}
                  covered={summary.coveredNodes}
                />
                <strong className="text-[13px] text-[var(--text-primary)]">
                  {summary.label}
                </strong>
                <span className="ml-auto rounded-full border border-[var(--border-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--text-tertiary)]">
                  {summary.automatic ? "自动补测" : "手动"}
                </span>
              </div>
              <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
                {summary.description}
              </p>
              <div className="grid grid-cols-2 gap-1 text-[11px]">
                <span className="text-[var(--text-tertiary)]">结果覆盖</span>
                <strong className="text-right tabular text-[var(--text-primary)]">
                  {summary.coveredNodes} / {totalNodes} 台（{summary.coveragePct}%）
                </strong>
                <span className="text-[var(--text-tertiary)]">最近运行</span>
                <strong className="text-right text-[var(--text-primary)]">
                  {formatProbeAge(now, summary.lastRunAt)}
                </strong>
                <span className="text-[var(--text-tertiary)]">当前状态</span>
                <strong
                  className={
                    summary.coveredNodes === 0
                      ? "text-right text-[var(--text-tertiary)]"
                      : summary.stale
                        ? "text-right text-[var(--status-warning)]"
                        : "text-right text-[var(--status-success)]"
                  }
                >
                  {summary.coveredNodes === 0
                    ? "尚无结果"
                    : summary.stale
                      ? "数据可能过期"
                      : "数据较新"}
                </strong>
              </div>
              <p className="text-[10px] leading-relaxed text-[var(--text-tertiary)]">
                {summary.note}
              </p>
              {renderCardExtras(summary)}
            </section>
          ))}
        </div>

        <details className="rounded-lg border border-[var(--border-subtle)] px-3 py-2">
          <summary className="cursor-pointer select-none text-[12px] text-[var(--text-secondary)]">
            探测结果变化记录（本机 · 最近 {recentHistory.length} 条）
            <span className="ml-2 text-[10px] text-[var(--text-tertiary)]">
              仅记录结果变化，不含每次重复探测；首次建立基线不产生变化
            </span>
          </summary>
          {recentHistory.length > 0 ? (
            <ul className="mt-2 flex max-h-56 flex-col gap-1 overflow-y-auto text-[11px] text-[var(--text-secondary)]">
              {recentHistory.map((entry, index) => (
                <li
                  key={`${entry.kind}:${entry.at}:${index}`}
                  className="flex items-start gap-2"
                >
                  <span className="w-28 shrink-0 whitespace-nowrap tabular text-[var(--text-tertiary)]">
                    {formatExactTime(entry.at)}
                  </span>
                  <span className="shrink-0 rounded-full border border-[var(--border-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--text-tertiary)]">
                    {PROBE_HISTORY_KIND_LABELS[entry.kind]}
                  </span>
                  <span className="min-w-0 break-words">{entry.summary}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-[11px] text-[var(--text-tertiary)]">
              尚未记录到结果变化。管理员登录且节点数据加载后会自动建立基线；之后结果变化会写入本机历史并产生「探测变化」告警。
            </p>
          )}
        </details>

        <details className="rounded-lg border border-[var(--border-subtle)] px-3 py-2">
          <summary className="cursor-pointer select-none text-[12px] text-[var(--text-secondary)]">
            本次浏览器运行记录（{runLog.length}）
            <span className="ml-2 text-[10px] text-[var(--text-tertiary)]">
              在设置页观察到探测时间更新时自动记录
            </span>
          </summary>
          {runLog.length > 0 ? (
            <ul className="mt-2 flex flex-col gap-1 text-[11px] text-[var(--text-secondary)]">
              {runLog.slice(0, 12).map((entry) => (
                <li key={`${entry.kind}:${entry.at}`} className="flex items-center gap-2">
                  <span className="w-28 shrink-0">{PROBE_LABELS[entry.kind]}</span>
                  <span className="tabular text-[var(--text-tertiary)]">
                    {formatExactTime(entry.at)}
                  </span>
                  <span>覆盖 {entry.coveredNodes} 台</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-[11px] text-[var(--text-tertiary)]">
              还没有观察到新的探测运行。在上方任意面板完成检测后，这里会出现记录。
            </p>
          )}
        </details>
      </div>
    </InstancePanel>
  );
}
