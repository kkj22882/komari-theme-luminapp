import type { QueryClient } from "@tanstack/react-query";
import type { NodeInfo, NodeMetrics, PublicConfig } from "@/types/komari";
import type { ResolvedThemeSettings } from "@/utils/themeSettings";
import { normalizeThemeSettings } from "@/utils/themeSettings";
import { parseUnlockTag } from "@/utils/unlockBadges";
import { mergeIpPurityResults } from "@/utils/ipPurity";
import {
  mergeOutboundRouteResults,
  parseOutboundRouteTag,
  type OutboundRouteSource,
} from "@/utils/outboundRoute";
import { isPublicIpv4 } from "@/utils/publicIpv4";
import { saveLatestThemeSettingsPatch } from "@/services/themeSettingsWriter";
import {
  EXEC_DISABLED_REASON,
  isClientExecDisabled,
  isServerExecUnsupported,
  pruneExpiredExecAvailability,
} from "@/services/komariExec";

/**
 * 可自动运行的探测：回程 / 去程 / 流媒体解锁 / IP 纯净度中的后三类。
 * 回程仍由首页 useAutoRouteProbe 负责（需要可见性门控），这里只调度其余三类。
 * 所有运行都只面向「当前在线」的节点，且结果以串行 patch 写回主题设置。
 */
export type ProbeRunKind = "outbound" | "unlock" | "ipPurity";

export const AUTO_PROBE_KINDS: readonly ProbeRunKind[] = ["outbound", "unlock", "ipPurity"];

const HOUR_MS = 60 * 60 * 1000;

export interface ProbeRunContext {
  settings: ResolvedThemeSettings;
  nodes: readonly NodeInfo[];
  metrics: Readonly<Record<string, NodeMetrics>>;
  queryClient: QueryClient;
  fallbackConfig?: PublicConfig;
  mode?: "auto" | "manual";
  /** 手动「重测过期项」：只测结果缺失或超过当前间隔的节点/线路。 */
  staleOnly?: boolean;
  twoFactorCode?: string;
  signal?: AbortSignal;
}

export interface ProbeRunOutcome {
  ok: boolean;
  updatedCount: number;
  error?: string;
  skippedReason?: string;
  twoFactorRequired?: boolean;
}

export interface ProbePendingSummary {
  total: number;
  pending: number;
}

/* -------------------------------------------------------------------------- */
/* 调度状态（上次尝试、失败退避）                                               */
/* -------------------------------------------------------------------------- */

export interface ProbeSchedulerKindStatus {
  lastAttemptAt: number;
  failedCount: number;
  nextRetryAt: number;
  lastError: string | null;
  skipReason: string | null;
}

export type ProbeSchedulerStatus = Partial<Record<ProbeRunKind, ProbeSchedulerKindStatus>>;

const STATUS_KEY = "luminapp:probe-auto-status:v1";

const statusListeners = new Set<() => void>();
let statusCache: ProbeSchedulerStatus | null = null;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function sanitizeKindStatus(value: unknown): ProbeSchedulerKindStatus | null {
  if (!isRecord(value)) return null;
  const numberOrZero = (input: unknown) =>
    typeof input === "number" && Number.isFinite(input) && input > 0 ? input : 0;
  return {
    lastAttemptAt: numberOrZero(value.lastAttemptAt),
    failedCount:
      typeof value.failedCount === "number" && Number.isFinite(value.failedCount)
        ? Math.max(0, Math.floor(value.failedCount))
        : 0,
    nextRetryAt: numberOrZero(value.nextRetryAt),
    lastError: typeof value.lastError === "string" ? value.lastError : null,
    skipReason: typeof value.skipReason === "string" ? value.skipReason : null,
  };
}

function loadSchedulerStatus(): ProbeSchedulerStatus {
  if (statusCache) return statusCache;
  statusCache = {};
  if (typeof window === "undefined") return statusCache;
  try {
    const raw = window.localStorage.getItem(STATUS_KEY);
    if (!raw) return statusCache;
    const parsed = JSON.parse(raw) as unknown;
    if (!isRecord(parsed)) return statusCache;
    for (const kind of AUTO_PROBE_KINDS) {
      const sanitized = sanitizeKindStatus(parsed[kind]);
      if (sanitized) statusCache[kind] = sanitized;
    }
  } catch {
    statusCache = {};
  }
  return statusCache;
}

function emitSchedulerStatus() {
  for (const listener of statusListeners) listener();
}

function writeSchedulerStatus(next: ProbeSchedulerStatus) {
  statusCache = next;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STATUS_KEY, JSON.stringify(next));
    } catch {
      // 忽略配额错误，保留内存状态。
    }
  }
  emitSchedulerStatus();
}

export function subscribeProbeSchedulerStatus(listener: () => void): () => void {
  loadSchedulerStatus();
  statusListeners.add(listener);
  return () => {
    statusListeners.delete(listener);
  };
}

export function getProbeSchedulerStatusSnapshot(): ProbeSchedulerStatus {
  return loadSchedulerStatus();
}

export function setProbeSchedulerKindStatus(
  kind: ProbeRunKind,
  next: ProbeSchedulerKindStatus,
) {
  writeSchedulerStatus({ ...loadSchedulerStatus(), [kind]: next });
}

export function __resetProbeSchedulerStatusForTests() {
  statusCache = null;
  statusListeners.clear();
}

/** 连续失败退避：10 分钟 → 20 → 40 → 80 → 120 分钟封顶；成功后清零。 */
export function computeNextRetryAt(now: number, failedCount: number): number {
  const exponent = Math.max(0, Math.min(10, failedCount - 1));
  return now + Math.min(2 * HOUR_MS, 10 * 60 * 1000 * 2 ** exponent);
}

/* -------------------------------------------------------------------------- */
/* 目标选择与过期判断                                                           */
/* -------------------------------------------------------------------------- */

function isOnline(
  metrics: Readonly<Record<string, NodeMetrics>>,
  uuid: string,
): boolean {
  return metrics[uuid]?.online === true;
}

/** 在线且未被标记为“已禁用远程执行”的节点才参与原生探测。 */
function isProbeEligible(
  metrics: Readonly<Record<string, NodeMetrics>>,
  uuid: string,
): boolean {
  return isOnline(metrics, uuid) && !isClientExecDisabled(uuid);
}

function noOnlineSkipReason(
  nodes: readonly NodeInfo[],
  metrics: Readonly<Record<string, NodeMetrics>>,
): string {
  const onlineCount = nodes.filter((node) => isOnline(metrics, node.uuid)).length;
  return onlineCount > 0 ? "在线节点均已禁用远程执行，已跳过" : "当前没有在线节点";
}

function probeIntervalMs(settings: ResolvedThemeSettings, kind: ProbeRunKind): number {
  const hours = settings.probeAutoIntervalHours[kind];
  return (Number.isFinite(hours) && hours > 0 ? hours : 24) * HOUR_MS;
}

function idleAnchorMs(settings: ResolvedThemeSettings, kind: ProbeRunKind): number {
  const lastRun =
    kind === "unlock"
      ? settings.unlockProbeLastRunAt
      : kind === "ipPurity"
        ? settings.ipPurityProbeLastRunAt
        : settings.outboundRouteProbeLastRunAt;
  return Number.isFinite(lastRun) ? lastRun : 0;
}

/**
 * 自动探测是否到期：
 * - 功能开关必须打开；
 * - 处于失败/2FA 退避期（nextRetryAt > 0）时只在退避到点且冷却结束后重试一次，不等完整间隔；
 * - 正常节奏以「上次成功运行 / 上次被跳过的尝试」为锚点等待间隔；
 * - 任何情况下两次尝试之间都要经过冷却期。
 */
export function isProbeAutoDue(
  kind: ProbeRunKind,
  settings: ResolvedThemeSettings,
  now = Date.now(),
): boolean {
  if (!settings.probeAutoEnabled[kind]) return false;
  const status = loadSchedulerStatus()[kind];
  const cooldownMs = settings.probeAutoCooldownMinutes * 60_000;
  if (status && status.nextRetryAt > 0) {
    return now >= status.nextRetryAt && now - status.lastAttemptAt >= cooldownMs;
  }
  const anchor = Math.max(
    idleAnchorMs(settings, kind),
    // 上次尝试被跳过（没有可测目标 / 无在线节点）时，间隔从那次尝试算起，避免每分钟反复空转。
    status && status.failedCount === 0 ? status.lastAttemptAt : 0,
  );
  if (anchor > 0 && now - anchor < probeIntervalMs(settings, kind)) return false;
  if (status && now - status.lastAttemptAt < cooldownMs) return false;
  return true;
}

/** 距下次自动执行的大致时间（毫秒；已到期为 0）。退避中的精确重试时间由 nextRetryAt 决定。 */
export function msUntilProbeAutoDue(
  kind: ProbeRunKind,
  settings: ResolvedThemeSettings,
  now = Date.now(),
): number {
  if (!settings.probeAutoEnabled[kind]) return 0;
  const status = loadSchedulerStatus()[kind];
  const cooldownMs = settings.probeAutoCooldownMinutes * 60_000;
  let dueAt: number;
  if (status && status.nextRetryAt > 0) {
    dueAt = Math.max(status.nextRetryAt, status.lastAttemptAt + cooldownMs);
  } else {
    const anchor = Math.max(
      idleAnchorMs(settings, kind),
      status && status.failedCount === 0 ? status.lastAttemptAt : 0,
    );
    dueAt = anchor > 0 ? anchor + probeIntervalMs(settings, kind) : 0;
    if (status) dueAt = Math.max(dueAt, status.lastAttemptAt + cooldownMs);
  }
  return Math.max(0, dueAt - now);
}

function hasText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function unlockMeasuredAt(raw: unknown): number | null {
  if (!hasText(raw)) return null;
  const parsed = parseUnlockTag(raw);
  return parsed?.measuredAt && parsed.measuredAt > 0 ? parsed.measuredAt : null;
}

function isUnlockStale(settings: ResolvedThemeSettings, uuid: string, now: number): boolean {
  const raw = settings.unlockResults[uuid];
  if (!hasText(raw)) return true;
  const measuredAt = unlockMeasuredAt(raw);
  if (!measuredAt) return true;
  return now - measuredAt >= probeIntervalMs(settings, "unlock");
}

function ipPurityMeasuredAt(record: unknown): number | null {
  if (!isRecord(record)) return null;
  let latest = 0;
  for (const family of ["v4", "v6"] as const) {
    const entry = record[family];
    if (isRecord(entry) && typeof entry.measuredAt === "number" && Number.isFinite(entry.measuredAt)) {
      latest = Math.max(latest, entry.measuredAt);
    }
  }
  return latest > 0 ? latest : null;
}

function isIpPurityStale(settings: ResolvedThemeSettings, uuid: string, now: number): boolean {
  const record = settings.ipPurityResults[uuid];
  const measuredAt = ipPurityMeasuredAt(record);
  if (!measuredAt) return true;
  return now - measuredAt >= probeIntervalMs(settings, "ipPurity");
}

function outboundMeasuredAt(
  source: OutboundRouteSource,
  raw: unknown,
): number | null {
  if (!hasText(raw)) return null;
  const entry = parseOutboundRouteTag(raw, source);
  return entry?.measuredAt && entry.measuredAt > 0 ? entry.measuredAt : null;
}

function isOutboundStale(
  settings: ResolvedThemeSettings,
  source: OutboundRouteSource,
  raw: unknown,
  now: number,
): boolean {
  const measuredAt = outboundMeasuredAt(source, raw);
  if (!measuredAt) return true;
  return now - measuredAt >= probeIntervalMs(settings, "outbound");
}

/** 面板用：在线目标总数与其中结果缺失/已过期（需要重测）的数量。 */
export function getProbePendingSummary(
  kind: ProbeRunKind,
  settings: ResolvedThemeSettings,
  nodes: readonly NodeInfo[],
  metrics: Readonly<Record<string, NodeMetrics>>,
  now = Date.now(),
): ProbePendingSummary {
  const onlineNodes = nodes.filter((node) => isProbeEligible(metrics, node.uuid));
  if (kind === "unlock") {
    return {
      total: onlineNodes.length,
      pending: onlineNodes.filter((node) => isUnlockStale(settings, node.uuid, now)).length,
    };
  }
  if (kind === "ipPurity") {
    return {
      total: onlineNodes.length,
      pending: onlineNodes.filter((node) => isIpPurityStale(settings, node.uuid, now)).length,
    };
  }
  const onlineUuids = new Set(onlineNodes.map((node) => node.uuid));
  const targets = onlineNodes.filter((node) => isPublicIpv4(node.ipv4));
  const sources = settings.outboundRouteSources.filter((source) => onlineUuids.has(source.uuid));
  let total = 0;
  let pending = 0;
  for (const source of sources) {
    const byTarget = settings.outboundRouteResults[source.uuid] ?? {};
    for (const target of targets) {
      if (target.uuid === source.uuid) continue;
      total += 1;
      if (isOutboundStale(settings, source, byTarget[target.uuid], now)) pending += 1;
    }
  }
  return { total, pending };
}

/* -------------------------------------------------------------------------- */
/* 运行                                                                        */
/* -------------------------------------------------------------------------- */

function describeError(cause: unknown): string {
  if (cause instanceof Error) return cause.message || cause.name || "未知错误";
  if (typeof cause === "string" && cause.trim()) return cause.trim();
  return "未知错误";
}

function isTwoFactorError(cause: unknown): boolean {
  return (
    cause instanceof Error &&
    (cause.name === "KomariExecTwoFactorError" ||
      /2FA|二次验证|two.?factor/i.test(cause.message))
  );
}

function twoFactorOutcome(cause: unknown): ProbeRunOutcome {
  return {
    ok: false,
    updatedCount: 0,
    twoFactorRequired: true,
    error: describeError(cause) || "后台开启了 2FA，自动探测已跳过。",
  };
}

function firstOutcomeError(
  outcomes: ReadonlyArray<{ error?: string | null }> | undefined,
): string | undefined {
  if (!outcomes) return undefined;
  const first = outcomes.find((outcome) => hasText(outcome.error));
  return first?.error ?? undefined;
}

/** 本轮所有目标都因节点禁用远程执行而失败：按“跳过”处理，不推失败告警。 */
function allOutcomesExecDisabled(
  outcomes: ReadonlyArray<{ error?: string | null }> | undefined,
): boolean {
  if (!outcomes || outcomes.length === 0) return false;
  return outcomes.every((outcome) => outcome.error === EXEC_DISABLED_REASON);
}

async function runUnlock(ctx: ProbeRunContext, now: number): Promise<ProbeRunOutcome> {
  const { settings, nodes, metrics } = ctx;
  const onlineNodes = nodes.filter((node) => isProbeEligible(metrics, node.uuid));
  if (onlineNodes.length === 0) {
    return { ok: true, updatedCount: 0, skippedReason: noOnlineSkipReason(nodes, metrics) };
  }
  const missingOnly = ctx.mode === "auto" && settings.probeAutoMissingOnly.unlock;
  let targets: string[];
  if (ctx.mode === "manual" && ctx.staleOnly) {
    targets = onlineNodes.filter((node) => isUnlockStale(settings, node.uuid, now)).map((node) => node.uuid);
    if (targets.length === 0) return { ok: true, updatedCount: 0, skippedReason: "没有过期或缺失的结果需要重测" };
  } else if (missingOnly) {
    targets = onlineNodes
      .filter((node) => !hasText(settings.unlockResults[node.uuid]))
      .map((node) => node.uuid);
    if (targets.length === 0) return { ok: true, updatedCount: 0, skippedReason: "在线节点均已有解锁结果" };
  } else {
    targets = onlineNodes.map((node) => node.uuid);
  }

  try {
    const { runNativeUnlockProbe } = await import("@/services/unlockTest");
    const report = await runNativeUnlockProbe(targets, { signal: ctx.signal });
    const updated = report?.updatedResults ?? {};
    const count = Object.keys(updated).length;
    if (count > 0) {
      await saveLatestThemeSettingsPatch(ctx.queryClient, ctx.fallbackConfig, (current) => {
        const normalized = normalizeThemeSettings(current);
        return {
          unlockResults: { ...normalized.unlockResults, ...updated },
          unlockProbeLastRunAt: report.measuredAt || Date.now(),
        };
      });
      return { ok: true, updatedCount: count };
    }
    const outcomes = report?.outcomes as ReadonlyArray<{ error?: string | null }> | undefined;
    if (allOutcomesExecDisabled(outcomes)) {
      return { ok: true, updatedCount: 0, skippedReason: "目标节点均已禁用远程执行，已跳过" };
    }
    const detail = firstOutcomeError(outcomes);
    return {
      ok: false,
      updatedCount: 0,
      error: detail ? `本轮没有节点返回有效结果：${detail}` : "本轮没有节点返回有效结果（可能全部离线或命令超时）",
    };
  } catch (cause) {
    if (isTwoFactorError(cause)) return twoFactorOutcome(cause);
    return { ok: false, updatedCount: 0, error: describeError(cause) };
  }
}

async function runIpPurity(ctx: ProbeRunContext, now: number): Promise<ProbeRunOutcome> {
  const { settings, nodes, metrics } = ctx;
  const onlineNodes = nodes.filter((node) => isProbeEligible(metrics, node.uuid));
  if (onlineNodes.length === 0) {
    return { ok: true, updatedCount: 0, skippedReason: noOnlineSkipReason(nodes, metrics) };
  }
  const missingOnly = ctx.mode === "auto" && settings.probeAutoMissingOnly.ipPurity;
  let targets: string[];
  if (ctx.mode === "manual" && ctx.staleOnly) {
    targets = onlineNodes.filter((node) => isIpPurityStale(settings, node.uuid, now)).map((node) => node.uuid);
    if (targets.length === 0) return { ok: true, updatedCount: 0, skippedReason: "没有过期或缺失的纯净度结果需要重测" };
  } else if (missingOnly) {
    targets = onlineNodes
      .filter((node) => ipPurityMeasuredAt(settings.ipPurityResults[node.uuid]) === null)
      .map((node) => node.uuid);
    if (targets.length === 0) return { ok: true, updatedCount: 0, skippedReason: "在线节点均已有纯净度结果" };
  } else {
    targets = onlineNodes.map((node) => node.uuid);
  }

  try {
    const { runNativeIpPurityProbe } = await import("@/services/ipPurityProbe");
    const report = await runNativeIpPurityProbe({ clients: targets, signal: ctx.signal });
    const updated = report?.updatedResults ?? {};
    const count = Object.keys(updated).length;
    if (count > 0) {
      await saveLatestThemeSettingsPatch(ctx.queryClient, ctx.fallbackConfig, (current) => {
        const normalized = normalizeThemeSettings(current);
        return {
          ipPurityResults: mergeIpPurityResults(normalized.ipPurityResults, updated),
          ipPurityProbeLastRunAt: report.measuredAt || Date.now(),
        };
      });
      return { ok: true, updatedCount: count };
    }
    const outcomes = report?.outcomes as ReadonlyArray<{ error?: string | null }> | undefined;
    if (allOutcomesExecDisabled(outcomes)) {
      return { ok: true, updatedCount: 0, skippedReason: "目标节点均已禁用远程执行，已跳过" };
    }
    const detail = firstOutcomeError(outcomes);
    return {
      ok: false,
      updatedCount: 0,
      error: detail ? `本轮没有节点返回有效纯净度结果：${detail}` : "本轮没有节点返回有效纯净度结果（可能全部离线或命令超时）",
    };
  } catch (cause) {
    if (isTwoFactorError(cause)) return twoFactorOutcome(cause);
    return { ok: false, updatedCount: 0, error: describeError(cause) };
  }
}

async function runOutbound(ctx: ProbeRunContext, now: number): Promise<ProbeRunOutcome> {
  const { settings, nodes, metrics } = ctx;
  const sources = settings.outboundRouteSources;
  if (sources.length === 0) {
    return { ok: true, updatedCount: 0, skippedReason: "尚未配置去程探测源" };
  }
  const onlineUuids = new Set(nodes.filter((node) => isProbeEligible(metrics, node.uuid)).map((node) => node.uuid));
  const targetsAll = nodes
    .filter((node) => onlineUuids.has(node.uuid) && isPublicIpv4(node.ipv4))
    .map((node) => ({ uuid: node.uuid, ip: node.ipv4 }));
  if (targetsAll.length === 0) {
    const anyOnline = nodes.some((node) => isOnline(metrics, node.uuid));
    return {
      ok: true,
      updatedCount: 0,
      skippedReason: anyOnline && onlineUuids.size === 0
        ? "在线节点均已禁用远程执行，已跳过"
        : "没有在线且具备公网 IPv4 的探测目标",
    };
  }
  const onlineSources = sources.filter((source) => onlineUuids.has(source.uuid));
  if (onlineSources.length === 0) {
    return { ok: true, updatedCount: 0, skippedReason: "去程探测源均不在线" };
  }

  const missingOnly = ctx.mode === "auto" && settings.probeAutoMissingOnly.outbound;
  const staleOnly = ctx.mode === "manual" && ctx.staleOnly === true;

  interface PlannedSource {
    source: OutboundRouteSource;
    targets: Array<{ uuid: string; ip: string }>;
  }
  const plan: PlannedSource[] = [];
  for (const source of onlineSources) {
    const byTarget = settings.outboundRouteResults[source.uuid] ?? {};
    let targets = targetsAll.filter((target) => target.uuid !== source.uuid);
    if (staleOnly) {
      targets = targets.filter((target) => isOutboundStale(settings, source, byTarget[target.uuid], now));
    } else if (missingOnly) {
      targets = targets.filter((target) => !hasText(byTarget[target.uuid]));
    }
    if (targets.length > 0) plan.push({ source, targets });
  }
  if (plan.length === 0) {
    return {
      ok: true,
      updatedCount: 0,
      skippedReason: staleOnly
        ? "没有过期或缺失的去程线路需要重测"
        : missingOnly
          ? "在线源到可用目标的去程结果均已存在"
          : "没有可测的去程线路（探测源无其他公网 IPv4 目标）",
    };
  }

  let probeModule: typeof import("@/services/outboundRouteProbe");
  try {
    probeModule = await import("@/services/outboundRouteProbe");
  } catch (cause) {
    return { ok: false, updatedCount: 0, error: describeError(cause) };
  }

  const updatedBySource: Record<string, Record<string, string>> = {};
  const errors: string[] = [];
  let updatedTotal = 0;
  let latestMeasuredAt = 0;
  let twoFactor: unknown = null;
  let execDisabledSources = 0;

  for (const { source, targets } of plan) {
    const label = source.label || source.uuid;
    try {
      const report = await probeModule.runNativeOutboundRouteProbe({
        sourceUuid: source.uuid,
        targets,
        twoFactorCode: ctx.twoFactorCode,
        signal: ctx.signal,
      });
      if (report.status === "updated") {
        const entries = report.updatedByTarget ?? {};
        updatedBySource[source.uuid] = {
          ...(updatedBySource[source.uuid] ?? {}),
          ...entries,
        };
        updatedTotal += Object.keys(entries).length;
        latestMeasuredAt = Math.max(latestMeasuredAt, report.measuredAt || 0);
      } else if (report.status === "failed" && report.error === EXEC_DISABLED_REASON) {
        // 该探测源禁用了远程执行：计为跳过，不堆进错误列表。
        execDisabledSources += 1;
      } else {
        const reason =
          report.error ||
          (report.status === "no-tool"
            ? "节点上没有可用的测速工具"
            : report.status === "timeout"
              ? "探测超时"
              : "探测失败");
        errors.push(`${label}：${reason}`);
      }
    } catch (cause) {
      if (isTwoFactorError(cause)) {
        twoFactor = cause;
        break;
      }
      errors.push(`${label}：${describeError(cause)}`);
    }
  }

  if (updatedTotal > 0) {
    try {
      await saveLatestThemeSettingsPatch(ctx.queryClient, ctx.fallbackConfig, (current) => {
        const normalized = normalizeThemeSettings(current);
        let merged = normalized.outboundRouteResults;
        for (const [sourceUuid, entries] of Object.entries(updatedBySource)) {
          merged = mergeOutboundRouteResults(merged, sourceUuid, entries);
        }
        return {
          outboundRouteResults: merged,
          outboundRouteProbeLastRunAt: latestMeasuredAt || Date.now(),
        };
      });
    } catch (cause) {
      errors.push(`保存结果失败：${describeError(cause)}`);
    }
  }

  if (twoFactor) {
    return {
      ok: false,
      updatedCount: updatedTotal,
      twoFactorRequired: true,
      error: describeError(twoFactor) || "后台开启了 2FA，自动探测已跳过。",
    };
  }
  if (updatedTotal === 0) {
    if (errors.length === 0 && execDisabledSources > 0) {
      return { ok: true, updatedCount: 0, skippedReason: "去程探测源均已禁用远程执行，已跳过" };
    }
    return {
      ok: false,
      updatedCount: 0,
      error: errors.length > 0
        ? `本轮没有更新任何去程线路：${errors.join("；")}`
        : "本轮没有更新任何去程线路（节点可能离线或不支持测速）",
    };
  }
  return {
    ok: true,
    updatedCount: updatedTotal,
    ...(errors.length > 0 ? { error: `部分线路未更新：${errors.join("；")}` } : {}),
  };
}

export async function runProbeKind(
  kind: ProbeRunKind,
  ctx: ProbeRunContext,
): Promise<ProbeRunOutcome> {
  const now = Date.now();
  // 先清理 6h 过期的禁用记录，避免长期打开的页面一直跳过已恢复的节点。
  pruneExpiredExecAvailability();
  // 服务端不支持远程执行接口时自动探测直接跳过；单个节点禁用远程执行则靠上面的目标过滤处理。
  if (ctx.mode === "auto" && isServerExecUnsupported()) {
    return {
      ok: true,
      updatedCount: 0,
      skippedReason: "服务端不支持 /api/admin/task/exec，已跳过自动探测",
    };
  }
  try {
    if (kind === "unlock") return await runUnlock(ctx, now);
    if (kind === "ipPurity") return await runIpPurity(ctx, now);
    return await runOutbound(ctx, now);
  } catch (cause) {
    return { ok: false, updatedCount: 0, error: describeError(cause) };
  }
}

/* -------------------------------------------------------------------------- */
/* 失效节点结果清理（theme_settings 里残留的已删除节点 uuid）                    */
/* -------------------------------------------------------------------------- */

export interface StaleProbeResultSummary {
  unlock: number;
  ipPurity: number;
  route: number;
  outbound: number;
  outboundTargets: number;
  total: number;
}

/** 统计四项探测结果里已经不在当前节点列表中的条目（用于设置页“清理失效节点数据”）。 */
export function countStaleProbeResults(
  settings: Pick<
    ResolvedThemeSettings,
    "unlockResults" | "ipPurityResults" | "routeProbeResults" | "outboundRouteResults"
  >,
  knownUuids: ReadonlySet<string>,
): StaleProbeResultSummary {
  const unlock = Object.keys(settings.unlockResults).filter((uuid) => !knownUuids.has(uuid)).length;
  const ipPurity = Object.keys(settings.ipPurityResults).filter((uuid) => !knownUuids.has(uuid)).length;
  const route = Object.keys(settings.routeProbeResults).filter((uuid) => !knownUuids.has(uuid)).length;
  let outbound = 0;
  let outboundTargets = 0;
  for (const [sourceUuid, targets] of Object.entries(settings.outboundRouteResults)) {
    if (!knownUuids.has(sourceUuid)) {
      outbound += 1;
      continue;
    }
    for (const targetUuid of Object.keys(targets ?? {})) {
      if (!knownUuids.has(targetUuid)) outboundTargets += 1;
    }
  }
  return {
    unlock,
    ipPurity,
    route,
    outbound,
    outboundTargets,
    total: unlock + ipPurity + route + outbound + outboundTargets,
  };
}

/** 生成清理补丁：只保留仍存在的节点 uuid（含去程源与其目标）。 */
export function pruneStaleProbeResults(
  settings: Pick<
    ResolvedThemeSettings,
    "unlockResults" | "ipPurityResults" | "routeProbeResults" | "outboundRouteResults"
  >,
  knownUuids: ReadonlySet<string>,
): Pick<
  ResolvedThemeSettings,
  "unlockResults" | "ipPurityResults" | "routeProbeResults" | "outboundRouteResults"
> {
  const keep = <T,>(map: Record<string, T>): Record<string, T> =>
    Object.fromEntries(Object.entries(map).filter(([uuid]) => knownUuids.has(uuid)));
  const outbound = Object.fromEntries(
    Object.entries(settings.outboundRouteResults)
      .filter(([sourceUuid]) => knownUuids.has(sourceUuid))
      .map(([sourceUuid, targets]) => [sourceUuid, keep(targets ?? {})]),
  );
  return {
    unlockResults: keep(settings.unlockResults),
    ipPurityResults: keep(settings.ipPurityResults),
    routeProbeResults: keep(settings.routeProbeResults),
    outboundRouteResults: outbound,
  };
}
