import type { AttentionKey } from "@/utils/nodeAttention";

export type AlertKind =
  | "offline"
  | AttentionKey
  | "probeChange"
  | "probeFailure";

export const ALERT_KIND_SET: ReadonlySet<string> = new Set<AlertKind>([
  "offline",
  "cpu",
  "memory",
  "disk",
  "traffic",
  "expire",
  "stale",
  "probeChange",
  "probeFailure",
]);

export interface AlertCondition {
  uuid: string;
  nodeName: string;
  kind: AlertKind;
  message: string;
}

export interface AlertEvent extends AlertCondition {
  id: string;
  startedAt: number;
  resolvedAt: number | null;
  acknowledgedAt: number | null;
}

/** 免打扰时段（本地时间，HH:mm）：支持跨零点，start === end 视为未启用。 */
export interface AlertQuietHours {
  start: string;
  end: string;
}

export type AlertTransientInput = AlertCondition;

const STORAGE_KEY = "luminapp:alert-center:events:v1";
const NOTIFY_STORAGE_KEY = "luminapp:alert-center:notify:v1";
const SOUND_STORAGE_KEY = "luminapp:alert-center:sound:v1";
const QUIET_STORAGE_KEY = "luminapp:alert-center:quiet:v1";
const CHANNEL_NAME = "luminapp-alert-center";
const MAX_EVENTS = 200;
const TRANSIENT_DEDUPE_MS = 10 * 60 * 1000;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

let loaded = false;
let events: AlertEvent[] = [];
let notifyEnabled = false;
let soundEnabled = true;
let quietHours: AlertQuietHours | null = null;
let lastEventsRaw: string | null = null;
let eventSequence = 0;
let crossTabAttached = false;
let channel: BroadcastChannel | null = null;
const TAB_ID = `${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`;
const listeners = new Set<() => void>();

function isFiniteTimestamp(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function parseStoredEvent(value: unknown): AlertEvent | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (
    typeof raw.id !== "string" ||
    typeof raw.uuid !== "string" ||
    typeof raw.nodeName !== "string" ||
    typeof raw.message !== "string" ||
    typeof raw.kind !== "string" ||
    !ALERT_KIND_SET.has(raw.kind) ||
    !isFiniteTimestamp(raw.startedAt)
  ) {
    return null;
  }
  return {
    id: raw.id,
    uuid: raw.uuid,
    nodeName: raw.nodeName,
    kind: raw.kind as AlertKind,
    message: raw.message,
    startedAt: raw.startedAt,
    resolvedAt: isFiniteTimestamp(raw.resolvedAt) ? raw.resolvedAt : null,
    acknowledgedAt: isFiniteTimestamp(raw.acknowledgedAt) ? raw.acknowledgedAt : null,
  };
}

function parseEventList(value: unknown): AlertEvent[] | null {
  if (!Array.isArray(value)) return null;
  return value
    .map(parseStoredEvent)
    .filter((event): event is AlertEvent => event !== null)
    .sort((left, right) => right.startedAt - left.startedAt)
    .slice(0, MAX_EVENTS);
}

function normalizeQuietHours(value: unknown): AlertQuietHours | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const start = typeof raw.start === "string" ? raw.start.trim() : "";
  const end = typeof raw.end === "string" ? raw.end.trim() : "";
  if (!TIME_PATTERN.test(start) || !TIME_PATTERN.test(end)) return null;
  if (start === end) return null;
  return { start, end };
}

export function isQuietTime(quiet: AlertQuietHours | null, nowMs: number): boolean {
  if (!quiet) return false;
  const date = new Date(nowMs);
  const current = date.getHours() * 60 + date.getMinutes();
  const [startHour, startMinute] = quiet.start.split(":").map(Number);
  const [endHour, endMinute] = quiet.end.split(":").map(Number);
  const start = startHour! * 60 + startMinute!;
  const end = endHour! * 60 + endMinute!;
  if (start === end) return false;
  if (start < end) return current >= start && current < end;
  return current >= start || current < end;
}

function getStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function readPreferencesFromStorage() {
  const storage = getStorage();
  if (!storage) return;
  try {
    notifyEnabled = storage.getItem(NOTIFY_STORAGE_KEY) === "1";
    soundEnabled = storage.getItem(SOUND_STORAGE_KEY) !== "0";
    const quietRaw = storage.getItem(QUIET_STORAGE_KEY);
    quietHours = quietRaw ? normalizeQuietHours(JSON.parse(quietRaw)) : null;
  } catch {
    quietHours = null;
  }
}

function attachCrossTabSync() {
  if (crossTabAttached || typeof window === "undefined") return;
  crossTabAttached = true;
  try {
    const BroadcastChannelCtor = (
      window as unknown as { BroadcastChannel?: typeof BroadcastChannel }
    ).BroadcastChannel;
    if (typeof BroadcastChannelCtor === "function") {
      channel = new BroadcastChannelCtor(CHANNEL_NAME);
      channel.onmessage = (message: MessageEvent) => {
        const data = message.data as
          | {
              source?: string;
              type?: string;
              events?: unknown;
              notifyEnabled?: boolean;
              soundEnabled?: boolean;
              quietHours?: unknown;
            }
          | null;
        if (!data || data.source === TAB_ID) return;
        if (data.type === "events") {
          const next = parseEventList(data.events);
          if (next) {
            events = next;
            lastEventsRaw = JSON.stringify(next);
            emit();
          }
        } else if (data.type === "prefs") {
          notifyEnabled = data.notifyEnabled === true;
          soundEnabled = data.soundEnabled !== false;
          quietHours = normalizeQuietHours(data.quietHours);
          emit();
        }
      };
    }
  } catch {
    channel = null;
  }
  try {
    if (typeof window.addEventListener === "function") {
      window.addEventListener("storage", (event: StorageEvent) => {
        if (!loaded) return;
        if (event.key === STORAGE_KEY) {
          refreshEventsFromStorage();
          emit();
        } else if (
          event.key === NOTIFY_STORAGE_KEY ||
          event.key === SOUND_STORAGE_KEY ||
          event.key === QUIET_STORAGE_KEY ||
          event.key === null
        ) {
          readPreferencesFromStorage();
          emit();
        }
      });
    }
  } catch {
    // 测试环境或受限窗口可能没有事件 API；同标签页内仍正常。
  }
}

/** 其他标签页刚写入的新事件先并入，避免本标签页用旧内存快照覆盖。 */
function refreshEventsFromStorage(): boolean {
  const storage = getStorage();
  if (!storage) return false;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (raw === lastEventsRaw) return false;
    lastEventsRaw = raw;
    if (!raw) {
      if (events.length === 0) return false;
      events = [];
      return true;
    }
    const next = parseEventList(JSON.parse(raw) as unknown);
    if (!next) return false;
    events = next;
    return true;
  } catch {
    return false;
  }
}

function load() {
  if (loaded) return;
  loaded = true;
  readPreferencesFromStorage();
  attachCrossTabSync();
  if (typeof window === "undefined") return;
  const storage = getStorage();
  if (!storage) return;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    lastEventsRaw = raw;
    if (raw) {
      const parsed = parseEventList(JSON.parse(raw) as unknown);
      if (parsed) events = parsed;
    }
  } catch {
    events = [];
  }
}

function persistEvents() {
  const storage = getStorage();
  if (!storage) return;
  try {
    const serialized = JSON.stringify(events);
    storage.setItem(STORAGE_KEY, serialized);
    lastEventsRaw = serialized;
  } catch {
    // 隐私模式或配额不足时只保留内存事件。
  }
  try {
    channel?.postMessage({ type: "events", source: TAB_ID, events });
  } catch {
    // 跨标签页通道断开时仍由 storage 事件兜底。
  }
}

function persistPreferences() {
  const storage = getStorage();
  if (!storage) return;
  try {
    if (notifyEnabled) storage.setItem(NOTIFY_STORAGE_KEY, "1");
    else storage.removeItem(NOTIFY_STORAGE_KEY);
    if (soundEnabled) storage.removeItem(SOUND_STORAGE_KEY);
    else storage.setItem(SOUND_STORAGE_KEY, "0");
    if (quietHours) storage.setItem(QUIET_STORAGE_KEY, JSON.stringify(quietHours));
    else storage.removeItem(QUIET_STORAGE_KEY);
  } catch {
    // 浏览器偏好无法持久化时仍保留本次会话内的选择。
  }
  try {
    channel?.postMessage({
      type: "prefs",
      source: TAB_ID,
      notifyEnabled,
      soundEnabled,
      quietHours,
    });
  } catch {
    // 同上。
  }
}

function emit() {
  for (const listener of listeners) listener();
}

function eventKey(event: Pick<AlertEvent, "uuid" | "kind">) {
  return `${event.uuid}:${event.kind}`;
}

export function subscribeAlertCenter(listener: () => void): () => void {
  load();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getAlertEventsSnapshot(): AlertEvent[] {
  load();
  return events;
}

export function getAlertNotificationEnabled(): boolean {
  load();
  return notifyEnabled;
}

export function getAlertSoundEnabled(): boolean {
  load();
  return soundEnabled;
}

export function getAlertQuietHours(): AlertQuietHours | null {
  load();
  return quietHours;
}

export function setAlertNotificationEnabled(enabled: boolean) {
  load();
  if (notifyEnabled === enabled) return;
  notifyEnabled = enabled;
  persistPreferences();
  emit();
}

export function setAlertSoundEnabled(enabled: boolean) {
  load();
  if (soundEnabled === enabled) return;
  soundEnabled = enabled;
  persistPreferences();
  emit();
}

export function setAlertQuietHours(next: AlertQuietHours | null) {
  load();
  const normalized = normalizeQuietHours(next);
  if (
    (normalized === null && quietHours === null) ||
    (normalized !== null &&
      quietHours !== null &&
      normalized.start === quietHours.start &&
      normalized.end === quietHours.end)
  ) {
    return;
  }
  quietHours = normalized;
  persistPreferences();
  emit();
}

function canNotify(nowMs: number): boolean {
  if (!notifyEnabled || typeof Notification === "undefined") return false;
  if (Notification.permission !== "granted") return false;
  return !isQuietTime(quietHours, nowMs);
}

function notificationTitle(event: AlertEvent, recovered: boolean): string {
  if (recovered) return `节点已恢复 · ${event.nodeName}`;
  if (event.kind === "probeChange") return `探测结果变化 · ${event.nodeName}`;
  if (event.kind === "probeFailure") return `自动探测失败 · ${event.nodeName}`;
  return `节点监控告警 · ${event.nodeName}`;
}

function showBrowserNotification(event: AlertEvent, recovered: boolean) {
  try {
    const notification = new Notification(notificationTitle(event, recovered), {
      body: recovered ? `${event.message} · 已恢复` : event.message,
      tag: recovered ? `${event.id}-resolved` : event.id,
      icon: "/favicon.svg",
    });
    notification.onclick = () => {
      try {
        window.focus();
        // 系统级事件（如自动探测失败）没有对应实例页，只聚焦应用，不跳转到不存在的实例。
        if (event.uuid !== "system") {
          const path = `/instance/${encodeURIComponent(event.uuid)}`;
          if (window.location.pathname !== path) window.location.assign(path);
        }
      } catch {
        // 无法聚焦/跳转时静默忽略。
      }
      try {
        notification.close();
      } catch {
        // 忽略。
      }
    };
  } catch {
    // 部分浏览器需要 Service Worker 才能显示通知；失败不影响事件记录。
  }
}

function notifyAlertEvents(
  newEvents: readonly AlertEvent[],
  recoveredEvents: readonly AlertEvent[],
  nowMs: number,
) {
  const quiet = isQuietTime(quietHours, nowMs);
  if (notifyEnabled && !quiet && typeof Notification !== "undefined" && Notification.permission === "granted") {
    for (const event of newEvents.slice(0, 3)) showBrowserNotification(event, false);
    for (const event of recoveredEvents.slice(0, 3)) showBrowserNotification(event, true);
  }
  if (soundEnabled && !quiet && (newEvents.length > 0 || recoveredEvents.length > 0)) {
    playAlertTone();
  }
}

function playAlertTone() {
  if (typeof window === "undefined") return;
  try {
    const audioWindow = window as unknown as {
      AudioContext?: typeof AudioContext;
      webkitAudioContext?: typeof AudioContext;
    };
    const AudioCtor = audioWindow.AudioContext ?? audioWindow.webkitAudioContext;
    if (!AudioCtor) return;
    const context = new AudioCtor();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = 880;
    const startAt = context.currentTime;
    gain.gain.setValueAtTime(0.0001, startAt);
    gain.gain.exponentialRampToValueAtTime(0.06, startAt + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.35);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(startAt);
    oscillator.stop(startAt + 0.36);
    oscillator.onended = () => {
      try {
        void context.close();
      } catch {
        // 忽略。
      }
    };
  } catch {
    // 浏览器自动播放策略或环境不支持时静默跳过。
  }
}

/**
 * 将当前所有节点的“命中条件”快照写入事件中心：
 * - 新出现的条件创建一条未恢复事件；
 * - 已不存在的活动条件标记为已恢复（并触发恢复通知）；
 * - 条件持续存在时不会重复生成事件。
 */
export function ingestAlertConditions(
  conditions: readonly AlertCondition[],
  now = Date.now(),
): AlertEvent[] {
  load();
  refreshEventsFromStorage();
  const current = new Map<string, AlertCondition>();
  for (const condition of conditions) {
    if (!condition.uuid || !ALERT_KIND_SET.has(condition.kind)) continue;
    current.set(eventKey(condition), condition);
  }
  const active = new Map<string, AlertEvent>();
  for (const event of events) {
    if (event.resolvedAt === null) active.set(eventKey(event), event);
  }

  const next = [...events];
  const newEvents: AlertEvent[] = [];
  const recoveredEvents: AlertEvent[] = [];
  let changed = false;
  for (const [key, condition] of current) {
    if (active.has(key)) continue;
    const event: AlertEvent = {
      id: `${now}-${++eventSequence}-${key}`,
      uuid: condition.uuid,
      nodeName: condition.nodeName,
      kind: condition.kind,
      message: condition.message,
      startedAt: now,
      resolvedAt: null,
      acknowledgedAt: null,
    };
    active.set(key, event);
    next.push(event);
    newEvents.push(event);
    changed = true;
  }

  for (const [key, event] of active) {
    if (current.has(key)) continue;
    const index = next.findIndex((item) => item.id === event.id);
    if (index < 0) continue;
    const resolved: AlertEvent = { ...next[index]!, resolvedAt: now };
    next[index] = resolved;
    recoveredEvents.push(resolved);
    changed = true;
  }

  if (!changed) return [];

  const sorted = next.sort((left, right) => right.startedAt - left.startedAt);
  const activeEvents = sorted.filter((event) => event.resolvedAt === null);
  const resolvedEvents = sorted.filter((event) => event.resolvedAt !== null);
  events = [...activeEvents, ...resolvedEvents].slice(0, MAX_EVENTS);
  persistEvents();
  emit();
  notifyAlertEvents(newEvents, recoveredEvents, now);
  return newEvents;
}

/**
 * 写入一条瞬时事件（如探测结果变化、自动探测失败）：立即标记已恢复，进入历史列表。
 * 相同 uuid+kind+message 在 10 分钟内去重，避免设置保存造成的重复触发。
 */
export function pushTransientAlert(
  input: AlertTransientInput,
  now = Date.now(),
): AlertEvent | null {
  load();
  refreshEventsFromStorage();
  if (!input.uuid || !ALERT_KIND_SET.has(input.kind)) return null;
  const message = input.message.trim() || "需要关注";
  const duplicate = events.some(
    (event) =>
      event.uuid === input.uuid &&
      event.kind === input.kind &&
      event.message === message &&
      Math.abs(now - event.startedAt) < TRANSIENT_DEDUPE_MS,
  );
  if (duplicate) return null;
  const event: AlertEvent = {
    id: `${now}-${++eventSequence}-${input.uuid}:${input.kind}:transient`,
    uuid: input.uuid,
    nodeName: input.nodeName.trim() || input.uuid,
    kind: input.kind,
    message,
    startedAt: now,
    resolvedAt: now,
    acknowledgedAt: null,
  };
  const sorted = [event, ...events].sort((left, right) => right.startedAt - left.startedAt);
  const activeEvents = sorted.filter((item) => item.resolvedAt === null);
  const resolvedEvents = sorted.filter((item) => item.resolvedAt !== null);
  events = [...activeEvents, ...resolvedEvents].slice(0, MAX_EVENTS);
  persistEvents();
  emit();
  notifyAlertEvents([event], [], now);
  return event;
}

export function acknowledgeAlertEvent(eventId: string, now = Date.now()) {
  load();
  refreshEventsFromStorage();
  let changed = false;
  events = events.map((event) => {
    if (event.id !== eventId || event.acknowledgedAt !== null) return event;
    changed = true;
    return { ...event, acknowledgedAt: now };
  });
  if (changed) {
    persistEvents();
    emit();
  }
}

export function acknowledgeAllAlertEvents(now = Date.now()) {
  load();
  refreshEventsFromStorage();
  let changed = false;
  events = events.map((event) => {
    if (event.resolvedAt !== null || event.acknowledgedAt !== null) return event;
    changed = true;
    return { ...event, acknowledgedAt: now };
  });
  if (changed) {
    persistEvents();
    emit();
  }
}

export function clearResolvedAlertEvents() {
  load();
  refreshEventsFromStorage();
  const next = events.filter((event) => event.resolvedAt === null);
  if (next.length === events.length) return;
  events = next;
  persistEvents();
  emit();
}

/**
 * 测试辅助：清空跨标签页订阅并重置模块内已加载状态。
 * 生产代码不调用。
 */
export function __resetAlertCenterForTests() {
  loaded = false;
  events = [];
  notifyEnabled = false;
  soundEnabled = true;
  quietHours = null;
  lastEventsRaw = null;
  eventSequence = 0;
  crossTabAttached = false;
  try {
    channel?.close();
  } catch {
    // 忽略。
  }
  channel = null;
  listeners.clear();
}

export { canNotify as __canAlertNotifyForTests };
