import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Bell,
  BellOff,
  CheckCheck,
  CircleAlert,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { clsx } from "clsx";
import {
  useAlertEvents,
  useAlertNotificationEnabled,
  useAlertQuietHours,
  useAlertSoundEnabled,
} from "@/hooks/useAlertEvents";
import { useMinuteClock } from "@/hooks/useClock";
import {
  acknowledgeAlertEvent,
  acknowledgeAllAlertEvents,
  clearResolvedAlertEvents,
  setAlertNotificationEnabled,
  setAlertQuietHours,
  setAlertSoundEnabled,
  type AlertEvent,
  type AlertKind,
} from "@/services/alertCenter";
import { trapModalTabKey } from "@/utils/modalFocusTrap";

const KIND_LABELS: Record<AlertKind, string> = {
  offline: "离线",
  cpu: "CPU",
  memory: "内存",
  disk: "磁盘",
  traffic: "流量",
  expire: "到期",
  stale: "上报停滞",
  probeChange: "探测变化",
  probeFailure: "探测失败",
};

const KIND_FILTER_GROUPS: ReadonlyArray<{ id: string; label: string; kinds: AlertKind[] }> = [
  {
    id: "all",
    label: "全部类型",
    kinds: [
      "offline",
      "cpu",
      "memory",
      "disk",
      "traffic",
      "expire",
      "stale",
      "probeChange",
      "probeFailure",
    ],
  },
  { id: "offline", label: "离线", kinds: ["offline"] },
  { id: "resource", label: "资源 / 上报", kinds: ["cpu", "memory", "disk", "stale"] },
  { id: "traffic", label: "流量 / 到期", kinds: ["traffic", "expire"] },
  { id: "probe", label: "探测结果", kinds: ["probeChange", "probeFailure"] },
];

const TIME_FORMATTER = new Intl.DateTimeFormat("zh-CN", {
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

export function formatAlertDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "刚刚";
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return "不到 1 分钟";
  if (minutes < 60) return `${minutes} 分钟`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时 ${minutes % 60} 分`;
  const days = Math.floor(hours / 24);
  return `${days} 天 ${hours % 24} 小时`;
}

function AlertRow({
  event,
  now,
}: {
  event: AlertEvent;
  now: number;
}) {
  const active = event.resolvedAt === null;
  return (
    <li className="surface-inset flex flex-col gap-1.5 px-3 py-2.5">
      <div className="flex min-w-0 items-center gap-2">
        <CircleAlert
          size={14}
          className={clsx(
            "shrink-0",
            active ? "text-[var(--status-error)]" : "text-[var(--status-success)]",
          )}
          aria-hidden
        />
        <strong className="truncate text-[13px] text-[var(--text-primary)]">
          {event.nodeName}
        </strong>
        <span className="rounded-full border border-[var(--border-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--text-tertiary)]">
          {KIND_LABELS[event.kind]}
        </span>
        {active && event.acknowledgedAt !== null && (
          <span className="text-[10px] text-[var(--text-tertiary)]">已确认</span>
        )}
        {!active && (
          <span className="text-[10px] text-[var(--status-success)]">已恢复</span>
        )}
        <span className="ml-auto shrink-0 text-[10px] tabular text-[var(--text-tertiary)]">
          {TIME_FORMATTER.format(event.startedAt)}
        </span>
      </div>
      <div className="text-[12px] text-[var(--text-secondary)]">{event.message}</div>
      <div className="flex flex-wrap items-center gap-2 text-[10px] text-[var(--text-tertiary)]">
        <span>
          {active
            ? `持续 ${formatAlertDuration(now - event.startedAt)}`
            : `持续 ${formatAlertDuration(event.resolvedAt! - event.startedAt)}`}
        </span>
        {active && event.acknowledgedAt === null && (
          <button
            type="button"
            onClick={() => acknowledgeAlertEvent(event.id)}
            className="home-search-pill !px-2 !py-0.5 !text-[10px]"
          >
            确认
          </button>
        )}
      </div>
    </li>
  );
}

/**
 * 事件与告警中心内容。事件记录由 AppShell 实时指标生成并保存在当前浏览器。
 */
export function AlertEventCenter({
  onClose,
}: {
  onClose?: () => void;
}) {
  const events = useAlertEvents();
  const notifyEnabled = useAlertNotificationEnabled();
  const soundEnabled = useAlertSoundEnabled();
  const quietHours = useAlertQuietHours();
  const now = useMinuteClock(true);
  const [kindFilter, setKindFilter] = useState("all");
  const [nodeFilter, setNodeFilter] = useState("all");
  const [permission, setPermission] = useState<NotificationPermission | null>(
    () => (typeof Notification !== "undefined" ? Notification.permission : null),
  );
  const [notificationError, setNotificationError] = useState<string | null>(null);
  const nodeOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const event of events) map.set(event.uuid, event.nodeName);
    return Array.from(map, ([uuid, nodeName]) => ({ uuid, nodeName })).sort((a, b) =>
      a.nodeName.localeCompare(b.nodeName, "zh-CN"),
    );
  }, [events]);
  const activeKindSet = useMemo(
    () => new Set(KIND_FILTER_GROUPS.find((group) => group.id === kindFilter)?.kinds ?? []),
    [kindFilter],
  );
  const visibleEvents = useMemo(
    () =>
      events.filter(
        (event) =>
          (kindFilter === "all" || activeKindSet.has(event.kind)) &&
          (nodeFilter === "all" || event.uuid === nodeFilter),
      ),
    [activeKindSet, events, kindFilter, nodeFilter],
  );
  const activeEvents = useMemo(
    () => visibleEvents.filter((event) => event.resolvedAt === null),
    [visibleEvents],
  );
  const resolvedEvents = useMemo(
    () => visibleEvents.filter((event) => event.resolvedAt !== null).slice(0, 30),
    [visibleEvents],
  );
  const unacknowledgedCount = activeEvents.filter(
    (event) => event.acknowledgedAt === null,
  ).length;
  const notificationActive =
    notifyEnabled && typeof Notification !== "undefined" && permission === "granted";

  const toggleNotifications = async () => {
    setNotificationError(null);
    if (notificationActive) {
      setAlertNotificationEnabled(false);
      return;
    }
    if (typeof Notification === "undefined") {
      setNotificationError("当前浏览器不支持桌面通知");
      return;
    }
    let nextPermission = Notification.permission;
    if (nextPermission === "default") {
      try {
        nextPermission = await Notification.requestPermission();
      } catch {
        setNotificationError("无法请求通知权限，请检查浏览器设置");
        return;
      }
    }
    setPermission(nextPermission);
    if (nextPermission === "granted") {
      setAlertNotificationEnabled(true);
    } else if (nextPermission === "denied") {
      setNotificationError("通知权限已被浏览器阻止，请在站点设置中重新允许");
    }
  };

  return (
    <section className="flex min-h-0 flex-col gap-3" aria-label="事件与告警中心">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-[15px] font-semibold text-[var(--text-primary)]">
            <Bell size={16} />
            事件与告警中心
            {unacknowledgedCount > 0 && (
              <span className="rounded-full bg-[color-mix(in_srgb,var(--status-error)_16%,transparent)] px-2 py-0.5 text-[10px] font-medium text-[var(--status-error)]">
                {unacknowledgedCount} 条待确认
              </span>
            )}
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-tertiary)]">
            应用打开期间（切换页面不会中断）按实时指标记录事件，保存在当前浏览器；关闭页面后不会继续监控。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setAlertSoundEnabled(!soundEnabled)}
            className="home-search-pill"
            title="出现新告警、恢复或探测变化时播放提示音（部分浏览器需先与页面交互）"
            aria-pressed={soundEnabled}
          >
            {soundEnabled ? <Volume2 size={12} /> : <VolumeX size={12} />}
            <span>{soundEnabled ? "提示音已开启" : "提示音已关闭"}</span>
          </button>
          <button
            type="button"
            onClick={() =>
              setAlertQuietHours(quietHours ? null : { start: "23:00", end: "07:00" })
            }
            className="home-search-pill"
            title="免打扰时段内不发送桌面通知、不播放提示音；事件仍会被记录"
            aria-pressed={quietHours !== null}
          >
            <span>{quietHours ? `免打扰 ${quietHours.start}–${quietHours.end}` : "设置免打扰"}</span>
          </button>
          {quietHours && (
            <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-tertiary)]">
              <input
                type="time"
                aria-label="免打扰开始时间"
                value={quietHours.start}
                onChange={(event) =>
                  setAlertQuietHours({
                    start: event.target.value || quietHours.start,
                    end: quietHours.end,
                  })
                }
                className="surface-inset px-1.5 py-1 text-[11px] outline-none"
              />
              <span>至</span>
              <input
                type="time"
                aria-label="免打扰结束时间"
                value={quietHours.end}
                onChange={(event) =>
                  setAlertQuietHours({
                    start: quietHours.start,
                    end: event.target.value || quietHours.end,
                  })
                }
                className="surface-inset px-1.5 py-1 text-[11px] outline-none"
              />
            </span>
          )}
          <button
            type="button"
            onClick={() => void toggleNotifications()}
            className="home-search-pill"
            title="每次新事件出现时发送浏览器桌面通知"
          >
            {notificationActive ? <Bell size={12} /> : <BellOff size={12} />}
            <span>
              {notificationActive
                ? "浏览器通知已开启"
                : permission === "denied"
                  ? "通知权限被阻止"
                  : "开启浏览器通知"}
            </span>
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="control-button grid h-8 w-8 place-items-center"
              aria-label="关闭事件与告警中心"
            >
              <X size={16} />
            </button>
          )}
        </div>
      </header>
      {notificationError && (
        <div className="text-[11px] text-[var(--status-error)]" role="alert">
          {notificationError}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="按告警类型筛选"
          value={kindFilter}
          onChange={(event) => setKindFilter(event.target.value)}
          className="surface-inset px-2 py-1 text-[11px] text-[var(--text-secondary)] outline-none"
        >
          {KIND_FILTER_GROUPS.map((group) => (
            <option key={group.id} value={group.id}>
              {group.label}
            </option>
          ))}
        </select>
        <select
          aria-label="按节点筛选"
          value={nodeFilter}
          onChange={(event) => setNodeFilter(event.target.value)}
          className="surface-inset max-w-[180px] px-2 py-1 text-[11px] text-[var(--text-secondary)] outline-none"
        >
          <option value="all">全部节点</option>
          {nodeOptions.map((option) => (
            <option key={option.uuid} value={option.uuid}>
              {option.nodeName}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={unacknowledgedCount === 0}
          onClick={() => acknowledgeAllAlertEvents()}
          className="home-search-pill disabled:opacity-40"
        >
          <CheckCheck size={12} />
          全部确认
        </button>
        <button
          type="button"
          disabled={resolvedEvents.length === 0}
          onClick={() => clearResolvedAlertEvents()}
          className="home-search-pill disabled:opacity-40"
        >
          <Trash2 size={12} />
          清除已恢复
        </button>
        <span className="text-[11px] text-[var(--text-tertiary)]">
          活动 {activeEvents.length} · 已恢复 {events.length - activeEvents.length}
        </span>
      </div>

      <div className="flex min-h-0 flex-col gap-3 overflow-y-auto pr-1">
        <section>
          <h3 className="mb-1.5 text-[12px] font-medium text-[var(--text-secondary)]">
            当前活动事件
          </h3>
          {activeEvents.length > 0 ? (
            <ul className="flex flex-col gap-2">
              {activeEvents.map((event) => (
                <AlertRow key={event.id} event={event} now={now} />
              ))}
            </ul>
          ) : (
            <div className="surface-inset px-3 py-3 text-[12px] text-[var(--text-tertiary)]">
              {kindFilter === "all" && nodeFilter === "all"
                ? "当前没有需要处理的活动事件。"
                : "没有匹配当前筛选条件的活动事件。"}
            </div>
          )}
        </section>

        {resolvedEvents.length > 0 && (
          <section>
            <h3 className="mb-1.5 text-[12px] font-medium text-[var(--text-secondary)]">
              最近已恢复
            </h3>
            <ul className="flex flex-col gap-2">
              {resolvedEvents.map((event) => (
                <AlertRow key={event.id} event={event} now={now} />
              ))}
            </ul>
          </section>
        )}
      </div>
    </section>
  );
}

export function AlertEventCenterModal({ onClose }: { onClose: () => void }) {
  const dialogRef = useRef<HTMLElement>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    previouslyFocusedRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
        return;
      }
      trapModalTabKey(event, dialogRef.current);
    };
    document.addEventListener("keydown", handleKeyDown);
    dialogRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
      const previous = previouslyFocusedRef.current;
      if (previous?.isConnected) previous.focus();
    };
  }, [onClose]);

  return createPortal(
    <div className="multi-ping-config-backdrop" onMouseDown={onClose}>
      <section
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="事件与告警中心"
        className="flex max-h-[85vh] w-[min(760px,calc(100vw-24px))] flex-col overflow-hidden rounded-[18px] border border-[var(--border)] bg-[var(--surface-a)] p-4 shadow-2xl outline-none"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <AlertEventCenter onClose={onClose} />
      </section>
    </div>,
    document.body,
  );
}
