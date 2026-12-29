import { useEffect, useRef } from "react";
import { useMinuteClock } from "@/hooks/useClock";
import { useAllNodeMetrics, useNodeStoreStatus } from "@/hooks/useNode";
import { useThemeSettings } from "@/hooks/useThemeSettings";
import { useVisibleNodes } from "@/hooks/useVisibleNodes";
import {
  ingestAlertConditions,
  type AlertCondition,
} from "@/services/alertCenter";
import {
  evaluateNodeAttention,
  resolveExpireDays,
  type AttentionKey,
} from "@/utils/nodeAttention";
import { isAlertMaintenanceNode, resolveAttentionThresholds } from "@/utils/alertSettings";
import { resolveTrafficUsage } from "@/utils/traffic";

/**
 * AppShell 挂载期间把实时指标归约为告警事件，持久化到当前浏览器（跨路由不息屏）。
 * 资源阈值复用首页“需要关注”的滞回判据，避免同一规则出现两套口径。
 */
export function useAlertEventRecorder() {
  const visibleNodes = useVisibleNodes();
  const allMetrics = useAllNodeMetrics();
  const { hydrated } = useNodeStoreStatus();
  const themeSettings = useThemeSettings();
  const now = useMinuteClock(true);
  const previousHitsRef = useRef<Map<string, AttentionKey[]>>(new Map());

  useEffect(() => {
    // 首次水合前列表为空，不能把“还没有数据”误当成全部告警已恢复。
    if (!hydrated || !themeSettings.isReady) return;
    const conditions: AlertCondition[] = [];
    const nextPreviousHits = new Map<string, AttentionKey[]>();
    for (const meta of visibleNodes) {
      const metrics = allMetrics[meta.uuid];
      if (!metrics) continue;
      // 维护中的节点不参与告警：跳过即让先前仍然活跃的事件自然恢复。
      if (isAlertMaintenanceNode(meta, themeSettings.alertMaintenanceNodes)) {
        nextPreviousHits.set(meta.uuid, []);
        continue;
      }
      const trafficUsage = resolveTrafficUsage(
        meta.traffic_limit_type,
        metrics.trafficUp,
        metrics.trafficDown,
        meta.traffic_limit,
      );
      const previousHits = previousHitsRef.current.get(meta.uuid) ?? [];
      const attention = evaluateNodeAttention(
        {
          online: metrics.online,
          cpuPct: metrics.cpuPct,
          ramPct: metrics.ramPct,
          diskPct: metrics.diskPct,
          trafficFraction: trafficUsage.unlimited ? null : trafficUsage.fraction,
          expireDays: resolveExpireDays(meta.expired_at, now),
          updatedAtMs: metrics.updatedAt,
          nowMs: now,
        },
        previousHits,
        resolveAttentionThresholds(themeSettings.alertThresholds, themeSettings.alertThresholdOverrides, {
          uuid: meta.uuid,
          group: meta.group,
        }),
      );
      nextPreviousHits.set(meta.uuid, attention.hits);
      const nodeName = meta.name?.trim() || meta.uuid;
      if (metrics.online === false) {
        conditions.push({
          uuid: meta.uuid,
          nodeName,
          kind: "offline",
          message: "节点离线",
        });
      }
      attention.hits.forEach((kind, index) => {
        conditions.push({
          uuid: meta.uuid,
          nodeName,
          kind,
          message: attention.reasons[index] ?? "需要关注",
        });
      });
    }
    previousHitsRef.current = nextPreviousHits;
    ingestAlertConditions(conditions);
  }, [
    allMetrics,
    hydrated,
    now,
    themeSettings.alertMaintenanceNodes,
    themeSettings.alertThresholdOverrides,
    themeSettings.alertThresholds,
    themeSettings.isReady,
    visibleNodes,
  ]);
}
