import { memo, useMemo } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown } from "lucide-react";
import { clsx } from "clsx";
import type { PingRecord } from "@/types/komari";
import {
  detectPingAnomalyEvents,
  pickTopPingAnomalyEvents,
} from "@/utils/pingEvents";
import {
  formatDisplayDateTime,
  type DisplayTimeZone,
} from "@/utils/timeDisplay";

function formatDurationLabel(durationSec: number): string {
  if (durationSec < 60) return "单点波动";
  const mins = Math.round(durationSec / 60);
  if (mins < 60) return `持续约 ${mins} 分钟`;
  const hours = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `持续约 ${hours} 小时 ${rem} 分钟` : `持续约 ${hours} 小时`;
}

export const PingEvents = memo(function PingEvents({
  records,
  taskLabels,
  visibleTaskIds,
  timeZone,
}: {
  records: readonly PingRecord[];
  taskLabels: ReadonlyMap<number, string>;
  visibleTaskIds: ReadonlySet<number>;
  timeZone: DisplayTimeZone;
}) {
  const allEvents = useMemo(
    () => detectPingAnomalyEvents(records, taskLabels, { visibleTaskIds }),
    [records, taskLabels, visibleTaskIds],
  );
  const topEvents = useMemo(() => pickTopPingAnomalyEvents(allEvents, 3), [allEvents]);

  const formatTime = (sec: number) =>
    formatDisplayDateTime(sec * 1000, timeZone, {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });

  const formatClock = (sec: number) =>
    formatDisplayDateTime(sec * 1000, timeZone, {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });

  return (
    <section className="ping-events-section" aria-label="Ping 异常时段摘要">
      <header className="ping-events-header">
        <div className="ping-events-title">
          {allEvents.length > 0 ? (
            <AlertTriangle size={15} className="text-[var(--status-warning)]" aria-hidden />
          ) : (
            <CheckCircle2 size={15} className="text-[var(--status-success)]" aria-hidden />
          )}
          <span>异常时段摘要</span>
        </div>
        <span className="ping-events-subtitle">
          {allEvents.length > 0
            ? `共检测到 ${allEvents.length} 个丢包或延迟突增区间`
            : "所选时间范围内未检测到明显丢包或延迟突增"}
        </span>
      </header>

      {topEvents.length > 0 && (
        <div className="ping-events-grid">
          {topEvents.map((event) => {
            const samePoint = event.endSec - event.startSec < 60;
            const rangeText = samePoint
              ? formatTime(event.startSec)
              : `${formatTime(event.startSec)} – ${formatClock(event.endSec)}`;
            return (
              <article
                key={`${event.startSec}-${event.endSec}`}
                className={clsx(
                  "ping-event-card",
                  event.severity === "critical" ? "is-critical" : "is-warning",
                )}
              >
                <div className="ping-event-card-top">
                  <strong className="ping-event-time tabular">{rangeText}</strong>
                  <span className="ping-event-badge">
                    {event.severity === "critical"
                      ? "高丢包"
                      : event.kind === "loss"
                        ? "轻度丢包"
                        : "延迟突增"}
                  </span>
                </div>
                <div className="ping-event-metrics tabular">
                  <span>丢包 {event.lossPct.toFixed(1)}%</span>
                  {event.peakMs != null && <span>峰值 {event.peakMs.toFixed(0)} ms</span>}
                  <span>{formatDurationLabel(event.durationSec)}</span>
                </div>
                {event.affectedTaskNames.length > 0 && (
                  <div className="ping-event-tasks" title={event.affectedTaskNames.join(" / ")}>
                    涉及线路：{event.affectedTaskNames.slice(0, 3).join("、")}
                    {event.affectedTaskNames.length > 3
                      ? ` 等 ${event.affectedTaskNames.length} 条`
                      : ""}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {allEvents.length > 3 && (
        <details className="ping-events-details">
          <summary>
            <span>展开全部异常时段（{allEvents.length}）</span>
            <ChevronDown size={13} aria-hidden />
          </summary>
          <ol className="ping-events-list tabular">
            {allEvents.map((event) => (
              <li key={`${event.startSec}-${event.endSec}`}>
                <span>
                  {formatTime(event.startSec)} – {formatClock(event.endSec)}
                </span>
                <span>
                  丢包 {event.lossPct.toFixed(1)}%
                  {event.peakMs != null ? ` · 峰值 ${event.peakMs.toFixed(0)} ms` : ""}
                </span>
              </li>
            ))}
          </ol>
        </details>
      )}
    </section>
  );
});
