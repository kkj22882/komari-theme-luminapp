import { useEffect, useMemo, type ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import { useNodeMeta, useNodeMetrics } from "@/hooks/useNode";
import { useLoadRecords } from "@/hooks/useRecords";
import { useMinuteClock } from "@/hooks/useClock";
import { useTodayTrafficStats } from "@/hooks/useTodayTrafficStats";
import { InstanceSwitcher } from "./InstanceSwitcher";
import {
  formatTodayPeakValue,
  formatTodayTrafficValue,
} from "./instanceTodayTrafficFormat";
import {
  formatBytes,
  formatUptimeDays,
} from "@/utils/format";
import { resolveTrafficUsage } from "@/utils/traffic";
import { InstancePanel } from "./InstancePanel";
import type { LoadRecord } from "@/types/komari";

// Intl.DateTimeFormat 构造开销大，复用一个实例，别每次 metrics 更新都重建
const TIME_FORMATTER = new Intl.DateTimeFormat("zh-CN", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

function formatTemperature(value: number) {
  return `${value.toFixed(1)} °C`;
}

function latestLoadRecord(records: LoadRecord[] | undefined): LoadRecord | undefined {
  let latest: LoadRecord | undefined;
  let latestMs = Number.NEGATIVE_INFINITY;
  for (const record of records ?? []) {
    const ms = Date.parse(String(record.time));
    if (!Number.isFinite(ms)) {
      latest ??= record;
      continue;
    }
    if (ms >= latestMs) {
      latest = record;
      latestMs = ms;
    }
  }
  return latest;
}

export function shouldFetchInstanceLoadFallback(
  isReady: boolean,
  loadFallbackEnabled: boolean,
) {
  return isReady && loadFallbackEnabled;
}

export function InstanceDetails({
  uuid,
  loadHours = 0,
  loadFallbackEnabled = true,
  onNodeReady,
}: {
  uuid: string;
  /** 与负载图表共用同一个时间档位，命中同一条 query 缓存，不额外发请求。 */
  loadHours?: number;
  /** 关闭历史记录保存或切出负载页签时停止触发新的负载回落查询，仍保留已有缓存。 */
  loadFallbackEnabled?: boolean;
  onNodeReady?: () => (() => void) | void;
}) {
  const now = useMinuteClock();
  const meta = useNodeMeta(uuid);
  const metrics = useNodeMetrics(uuid);
  const isReady = Boolean(meta && metrics);
  const trafficQuery = useTodayTrafficStats([uuid], now, "summary");
  const todayStat = trafficQuery.data?.rows.find((row) => row.uuid === uuid);
  const loadQuery = useLoadRecords(
    uuid,
    loadHours === 0 ? 1 : loadHours,
    shouldFetchInstanceLoadFallback(isReady, loadFallbackEnabled),
  );
  const latestLoad = useMemo(
    () => latestLoadRecord(loadQuery.data?.records),
    [loadQuery.data],
  );

  useEffect(() => {
    if (!isReady) return;
    return onNodeReady?.();
  }, [isReady, onNodeReady, uuid]);

  if (!meta || !metrics) return null;

  const isOnline = metrics.online;
  // 实时帧只有部分后端会带温度 / GPU（新版 WS 返回结构不含这些字段），
  // 缺失时回落到负载历史的最新一条采样，保证指标始终可见。
  const gpuUsage = metrics.gpuUsage > 0 ? metrics.gpuUsage : latestLoad?.gpu ?? 0;
  const systemTemp = metrics.temp > 0 ? metrics.temp : latestLoad?.temp ?? 0;
  const gpuTemp = metrics.gpuTemp > 0 ? metrics.gpuTemp : latestLoad?.gpu_temp ?? 0;
  const agentMessage = metrics.message.trim();
  const uptime = formatUptimeDays(metrics.uptime);
  // 按 traffic_limit_type (max/sum/up/down/min) 归并上下行，和卡片、后端保持一致——
  // 对非 "sum" 节点直接把上下行相加是错的。
  const trafficUsage = resolveTrafficUsage(
    meta.traffic_limit_type,
    metrics.trafficUp,
    metrics.trafficDown,
    meta.traffic_limit,
  );
  const lastUpdated =
    metrics.updatedAt > 0 ? TIME_FORMATTER.format(metrics.updatedAt) : "—";
  const trimmedName = meta.name?.trim();
  const panelTitle = trimmedName ? `${trimmedName} 信息` : "实例信息";

  return (
    <InstancePanel
      title={panelTitle}
      titleAction={<InstanceSwitcher currentUuid={uuid} />}
      description={
        isOnline ? undefined : "节点当前离线，以下展示最近一次上报的缓存数据。"
      }
    >
      <div className="instance-info-groups">
        <div className="instance-info-group">
          <div className="instance-info-group-title">系统</div>
          <InfoRow label="状态" value={isOnline ? "在线" : "离线"} />
          <InfoRow
            label="CPU"
            value={`${meta.cpu_name || "—"}${meta.cpu_cores > 0 ? ` (x${meta.cpu_cores})` : ""}`}
          />
          <InfoRow label="架构" value={meta.arch || "—"} />
          <InfoRow label="虚拟化" value={meta.virtualization || "—"} />
          <InfoRow label="显卡" value={meta.gpu_name || "—"} />
          {gpuUsage > 0 && (
            <InfoRow label="GPU 使用率" value={`${gpuUsage.toFixed(1)}%`} />
          )}
          {gpuTemp > 0 && (
            <InfoRow label="显卡温度" value={formatTemperature(gpuTemp)} />
          )}
          {systemTemp > 0 && (
            <InfoRow label="温度" value={formatTemperature(systemTemp)} />
          )}
          <InfoRow label="操作系统" value={meta.os || "—"} />
          {agentMessage && (
            <div className="instance-info-item is-stack">
              <span className="instance-info-label">节点消息</span>
              <div className="instance-info-value" title={agentMessage}>
                {agentMessage}
              </div>
            </div>
          )}
        </div>

        <div className="instance-info-group">
          <div className="instance-info-group-title">资源</div>
          <InfoRow label="内存" value={`${formatBytes(metrics.ramUsed)} / ${formatBytes(metrics.ramTotal)}`} />
          <InfoRow
            label="Swap"
            value={
              metrics.swapTotal > 0
                ? `${formatBytes(metrics.swapUsed)} / ${formatBytes(metrics.swapTotal)}`
                : "无"
            }
          />
          <InfoRow label="磁盘" value={`${formatBytes(metrics.diskUsed)} / ${formatBytes(metrics.diskTotal)}`} />
          <InfoRow
            label="负载"
            value={`${metrics.load1.toFixed(2)} | ${metrics.load5.toFixed(2)} | ${metrics.load15.toFixed(2)}`}
          />
          <InfoRow
            label="运行时长"
            value={uptime.unit ? `${uptime.value} ${uptime.unit}` : uptime.value}
          />
        </div>

        <div className="instance-info-group">
          <div className="instance-info-group-title">网络</div>
          <InfoRow
            label={isOnline ? "实时网络" : "缓存网络"}
            value={`↑ ${formatBytes(metrics.netUp)}/s · ↓ ${formatBytes(metrics.netDown)}/s`}
          />
          <InfoRow label={isOnline ? "最近更新" : "最后上报"} value={lastUpdated} />
          <InfoRow
            label="今日流量"
            value={
              <span className="instance-info-inline-value">
                <span>
                  {formatTodayTrafficValue(
                    todayStat,
                    trafficQuery.isPending,
                    trafficQuery.isError,
                  )}
                </span>
                <button
                  type="button"
                  className={`instance-info-refresh${trafficQuery.isFetching ? " is-spinning" : ""}`}
                  onClick={() => void trafficQuery.refetch()}
                  disabled={trafficQuery.isFetching}
                  aria-busy={trafficQuery.isFetching}
                  aria-label="刷新今日流量"
                  title="刷新今日流量"
                >
                  <RefreshCw size={13} strokeWidth={2.2} />
                </button>
              </span>
            }
          />
          <InfoRow
            label="峰值速度"
            value={formatTodayPeakValue(todayStat, trafficQuery.isPending)}
          />
          <div className="instance-info-item is-stack">
            <span className="instance-info-label">总流量</span>
            <div className="instance-info-traffic">
              <span className="instance-info-value">{`↑ ${formatBytes(metrics.trafficUp)} · ↓ ${formatBytes(metrics.trafficDown)}`}</span>
              <div
                className={`instance-progress-track${trafficUsage.unlimited ? " is-unlimited" : ""}`}
                aria-hidden
              >
                {!trafficUsage.unlimited && (
                  <span
                    className="instance-progress-fill"
                    style={{ width: `${trafficUsage.fraction * 100}%` }}
                  />
                )}
              </div>
              <span className="instance-info-note">
                {trafficUsage.unlimited
                  ? `${formatBytes(trafficUsage.used)} / ∞`
                  : `${formatBytes(trafficUsage.used)} / ${formatBytes(trafficUsage.limit)}`}
              </span>
            </div>
          </div>
        </div>
      </div>
    </InstancePanel>
  );
}

function InfoRow({
  label,
  value,
}: {
  label: string;
  value: ReactNode;
}) {
  return (
    <div className="instance-info-item">
      <span className="instance-info-label">{label}</span>
      <div className="instance-info-value">{value}</div>
    </div>
  );
}
