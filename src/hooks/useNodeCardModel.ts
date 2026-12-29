import { useEffect, useMemo, useRef, useState } from "react";
import { useFakePingFallback } from "@/hooks/useFakePing";
import { useHourlyClock, useMinuteClock } from "@/hooks/useClock";
import { useNodeCardSnapshots } from "@/hooks/useNode";
import {
  buildPingBuckets,
  summarizePingWindow,
  useNodePingOverview,
  useNodePingOverviewLines,
  usePingBuckets,
} from "@/hooks/usePingOverview";
import { useThemeSettings } from "@/hooks/useThemeSettings";
import type { HomepagePingDisplayLine, HomepagePingLine } from "@/types/komari";
import { formatRenewalPrice } from "@/utils/billing";
import { getExpireTextColor } from "@/utils/expireStatus";
import { getTrafficResetDisplay } from "@/utils/trafficReset";
import {
  formatBytes,
  formatByteRate,
  formatExpireDays,
  formatUptimeDays,
  joinDisplayParts,
  parseTags,
} from "@/utils/format";
import {
  latencyHeatColor,
  lossHeatColor,
  trafficUsageColor,
} from "@/utils/metricTone";
import {
  equalAttention,
  evaluateNodeAttention,
  formatLastSeen,
  NO_ATTENTION,
  resolveExpireDays,
  STALE_REPORT_MS,
  type AttentionResult,
} from "@/utils/nodeAttention";
import { isTransitRouteTag } from "@/utils/transitRoute";
import { isUnlockTag } from "@/utils/unlockBadges";
import { resolveTrafficUsage, trafficTypeLabel, type TrafficDisplay } from "@/utils/traffic";
import { resolveOsInfo } from "@/components/ui/OsLogo";
import { buildFakeHomepagePingLine } from "@/utils/fakePing";
import {
  hasHomepagePingTaskBinding,
  HOMEPAGE_MULTI_PING_MIN_LINES,
  resolveHomepageMultiPingTaskIds,
} from "@/utils/pingTasks";

interface NodeCardModelOptions {
  pingBucketCount?: number;
  multiPingBucketCount?: number;
  includeMultiPing?: boolean;
}

/**
 * 仅在在线节点接近/超过 3 分钟未上报时才安排定时检查：
 * - 正常每 2 秒心跳的在线节点不断重置定时器，零额外重渲；
 * - 真正停滞满 STALE_REPORT_MS 的假在线节点才会触发一次状态更新并按分钟刷新分钟数。
 */
function useStaleReportCheckNow(
  isOnline: boolean,
  updatedAt: number | undefined,
): number {
  const [tickNow, setTickNow] = useState(0);

  useEffect(() => {
    if (!isOnline || !updatedAt || !Number.isFinite(updatedAt) || updatedAt <= 0) {
      return;
    }
    const nowMs = Date.now();
    const age = nowMs - updatedAt;
    if (age < STALE_REPORT_MS) {
      const waitMs = Math.max(1_000, STALE_REPORT_MS - age + 500);
      const timer = window.setTimeout(() => setTickNow(Date.now()), waitMs);
      return () => window.clearTimeout(timer);
    }
    // 已进入停滞状态，每分钟推进一次提示文案
    const timer = window.setInterval(() => setTickNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, [isOnline, updatedAt]);

  return tickNow > 0 ? tickNow : Date.now();
}

export function shouldRenderHomepagePingBars(
  hasRealHomepagePingBinding: boolean,
  pingIsAssigned: boolean,
) {
  return hasRealHomepagePingBinding || pingIsAssigned;
}

export function useNodeCardModel(
  uuid: string,
  {
    pingBucketCount,
    multiPingBucketCount,
    includeMultiPing = false,
  }: NodeCardModelOptions = {},
) {
  const { meta, metrics, trafficTrend } = useNodeCardSnapshots(uuid);
  const {
    showCardGroup,
    trafficResetDays,
    fakePingForUnbound,
    homepagePingBindings,
    enableHomepageMultiPing,
    homepageMultiPingTaskIds,
    homepageMultiPingNodeTaskIds,
  } = useThemeSettings();
  const effectiveMultiPingTaskIds = useMemo(
    () =>
      resolveHomepageMultiPingTaskIds(
        uuid,
        homepageMultiPingTaskIds,
        homepageMultiPingNodeTaskIds,
      ),
    [homepageMultiPingNodeTaskIds, homepageMultiPingTaskIds, uuid],
  );
  const multiPingActive =
    includeMultiPing &&
    enableHomepageMultiPing &&
    effectiveMultiPingTaskIds.length >= HOMEPAGE_MULTI_PING_MIN_LINES;
  const realPing = useNodePingOverview(uuid, !multiPingActive);
  const realPingLines = useNodePingOverviewLines(uuid, multiPingActive);
  const hasRealHomepagePingBinding = useMemo(
    () =>
      multiPingActive || hasHomepagePingTaskBinding(uuid, homepagePingBindings),
    [homepagePingBindings, multiPingActive, uuid],
  );
  const now = useHourlyClock();
  const rawPing = useFakePingFallback(
    uuid,
    realPing,
    metrics?.online === true,
    fakePingForUnbound && !multiPingActive,
    homepagePingBindings,
  );
  // 与 usePingBuckets 同理:窗口按分钟前移,不依赖数据刷新才滑动。
  const bucketNow = useMinuteClock(
    multiPingActive || hasRealHomepagePingBinding || rawPing.isAssigned,
  );
  const ping = useMemo(() => {
    if (multiPingActive || rawPing.samples.length === 0) return rawPing;
    const summary = summarizePingWindow(rawPing, bucketNow);
    return {
      ...rawPing,
      lastValue: summary.lastValue,
      loss: summary.loss,
      max: summary.max,
    };
  }, [bucketNow, multiPingActive, rawPing]);
  // 状态跟随每条任务数据进入 Store,不再订阅全局 isRefreshing。这样后台轮询开始/结束
  // 时不会让所有节点卡片仅因一个布尔值变化而重渲染。
  const pingLoading =
    hasRealHomepagePingBinding && (ping.loadState ?? "pending") === "pending";
  const pingError =
    hasRealHomepagePingBinding && ping.loadState === "error";
  const shouldRenderPingBars = shouldRenderHomepagePingBars(
    hasRealHomepagePingBinding,
    ping.isAssigned,
  );
  const pingBuckets = usePingBuckets(
    ping,
    pingBucketCount,
    !multiPingActive,
  );
  // 离线节点的「最后在线 X 分钟前」按分钟推进；在线节点走按需停滞定时器，正常心跳零额外重渲。
  const lastSeenNow = useMinuteClock(metrics?.online === false);
  const staleCheckNow = useStaleReportCheckNow(metrics?.online === true, metrics?.updatedAt);
  const previousAttentionRef = useRef<AttentionResult>(NO_ATTENTION);
  const homepagePingLines = useMemo<HomepagePingDisplayLine[]>(() => {
    if (
      !multiPingActive
    ) {
      return [];
    }
    return effectiveMultiPingTaskIds.map((taskId) => {
      const loaded = realPingLines.find((line) => line.taskId === taskId);
      const sourceLine: HomepagePingLine =
        loaded ?? {
          taskId,
          taskName: `任务 #${taskId}`,
          client: uuid,
          isAssigned: true,
          loadState: "pending",
          lastValue: null,
          samples: [],
          max: 1,
          loss: null,
        };
      const line =
        fakePingForUnbound &&
        metrics?.online === true &&
        sourceLine.isAssigned === false
          ? buildFakeHomepagePingLine(
              sourceLine,
              Math.floor(bucketNow / 60_000),
            )
          : sourceLine;
      const summary =
        line.samples.length > 0
          ? summarizePingWindow(line, bucketNow)
          : { lastValue: line.lastValue, loss: line.loss, max: line.max };
      return {
        ...line,
        lastValue: summary.lastValue,
        loss: summary.loss,
        max: summary.max,
        buckets: buildPingBuckets(
          line,
          multiPingBucketCount ?? pingBucketCount,
          bucketNow,
        ),
      };
    });
  }, [
    bucketNow,
    effectiveMultiPingTaskIds,
    fakePingForUnbound,
    metrics?.online,
    multiPingActive,
    multiPingBucketCount,
    pingBucketCount,
    realPingLines,
    uuid,
  ]);

  const metaModel = useMemo(() => {
    if (!meta) return null;
    const tags = parseTags(meta.tags).filter(
      (tag) => !isTransitRouteTag(tag.label) && !isUnlockTag(tag.label),
    );
    const group = showCardGroup ? meta.group : undefined;
    const subtitleParts = [group, meta.public_remark]
      .map((part) => part?.trim())
      .filter((part): part is string => Boolean(part));
    const subtitleLabels = new Set(subtitleParts.map((part) => part.toLowerCase()));
    const compactFooterTags = tags.filter(
      (tag) => !subtitleLabels.has(tag.label.trim().toLowerCase()),
    );
    const fallbackFooterTags =
      tags.length > 0
        ? tags
        : group
          ? [{ label: group, color: "gray" }]
          : [];
    return {
      tags,
      footerTags: fallbackFooterTags,
      compactFooterTags,
      subtitle: joinDisplayParts(subtitleParts),
      expire: formatExpireDays(meta.expired_at, now),
      expireColor: getExpireTextColor(meta.expired_at, now),
      trafficReset: getTrafficResetDisplay(meta.expired_at, now, trafficResetDays[uuid]),
      renewalPrice: formatRenewalPrice(meta),
      osName: resolveOsInfo(meta.os).name,
      loadBaseline: meta.cpu_cores > 0 ? meta.cpu_cores : 4,
    };
  }, [meta, now, showCardGroup, trafficResetDays, uuid]);

  // ping 派生的颜色只在 ping item 变化时才变。
  const pingModel = useMemo(
    () => ({
      latencyColor: latencyHeatColor(ping.lastValue),
      lossColor: lossHeatColor(ping.loss),
      hasRealHomepagePingBinding,
      // 保留旧字段供外部模型消费者兼容；它表示真实配置状态。
      hasHomepagePingBinding: hasRealHomepagePingBinding,
      shouldRenderPingBars,
      pingLoading,
      pingError,
    }),
    [
      hasRealHomepagePingBinding,
      ping,
      pingError,
      pingLoading,
      shouldRenderPingBars,
    ],
  );

  const trafficUsage = useMemo(() => {
    if (!meta || !metrics) return null;
    return resolveTrafficUsage(
      meta.traffic_limit_type,
      metrics.trafficUp,
      metrics.trafficDown,
      meta.traffic_limit,
    );
  }, [meta, metrics]);

  const attention = useMemo<AttentionResult>(() => {
    if (!meta || !metrics || !trafficUsage) return NO_ATTENTION;
    const candidate = evaluateNodeAttention(
      {
        online: metrics.online,
        cpuPct: metrics.cpuPct,
        ramPct: metrics.ramPct,
        diskPct: metrics.diskPct,
        trafficFraction: trafficUsage.unlimited ? null : trafficUsage.fraction,
        expireDays: resolveExpireDays(meta.expired_at, now),
        updatedAtMs: metrics.updatedAt,
        nowMs: staleCheckNow,
      },
      previousAttentionRef.current.hits,
    );
    return equalAttention(previousAttentionRef.current, candidate)
      ? previousAttentionRef.current
      : candidate;
  }, [meta, metrics, now, staleCheckNow, trafficUsage]);

  useEffect(() => {
    previousAttentionRef.current = attention;
  }, [attention]);

  const lastSeen = useMemo(
    () =>
      metrics?.online === false
        ? formatLastSeen(metrics.updatedAt, lastSeenNow)
        : null,
    [lastSeenNow, metrics?.online, metrics?.updatedAt],
  );

  return useMemo(() => {
    if (!meta || !metrics || !metaModel || !trafficUsage) {
      return {
        node: undefined,
        trafficTrend,
        ping,
        pingBuckets,
        homepagePingLines,
        attention: NO_ATTENTION,
        lastSeen: null,
      };
    }

    const { loadBaseline } = metaModel;

    // 流量配额：按节点的 traffic_limit_type（与后端一致）把累计上/下行算成"已用"，
    // 在这里一次性算出剩余和使用占比，让两种卡片布局共用这套计算。
    const trafficUsedLabel = formatBytes(trafficUsage.used);
    // 不限量时渲染成 ∞，让剩余值和"已用/上限"那行与限量情况保持一致
    //（"剩余 ∞" + "2.73 GB / ∞"）。
    const trafficLimitLabel = trafficUsage.unlimited ? "∞" : formatBytes(trafficUsage.limit);
    const trafficColor = trafficUsage.unlimited
      ? "var(--status-success)"
      : trafficUsageColor(trafficUsage.fraction);
    const traffic: TrafficDisplay = {
      fraction: trafficUsage.fraction,
      color: trafficColor,
      remainingLabel: trafficUsage.unlimited ? "∞" : formatBytes(trafficUsage.remaining),
      detail: `${trafficUsedLabel} / ${trafficLimitLabel}`,
      typeLabel: trafficTypeLabel(meta.traffic_limit_type),
    };

    return {
      node: { ...meta, ...metrics },
      trafficTrend,
      ping,
      pingBuckets,
      homepagePingLines,
      traffic,
      attention,
      lastSeen,
      ...metaModel,
      ...pingModel,
      uptime: formatUptimeDays(metrics.uptime),
      loadFraction: Math.max(0, Math.min(1, metrics.load1 / loadBaseline)),
      upRate: formatByteRate(metrics.netUp),
      downRate: formatByteRate(metrics.netDown),
      isOnline: metrics.online === true,
      isOffline: metrics.online === false,
    };
  }, [
    attention,
    homepagePingLines,
    lastSeen,
    meta,
    metrics,
    metaModel,
    pingModel,
    ping,
    pingBuckets,
    trafficTrend,
    trafficUsage,
  ]);
}
