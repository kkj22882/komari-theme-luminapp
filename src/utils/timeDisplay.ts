/**
 * 自定义显示时区工具：
 * - 支持 "system"（跟随浏览器默认时区）或任意合法 IANA 时区（如 "Asia/Shanghai"、"UTC"）。
 * - 所有时间格式化入口均可透传 displayTimeZone，确保跨时区巡检口径一致。
 */

export const SYSTEM_DISPLAY_TIME_ZONE = "system" as const;

export type DisplayTimeZone = typeof SYSTEM_DISPLAY_TIME_ZONE | (string & {});

export interface TimeZonePreset {
  value: DisplayTimeZone;
  label: string;
}

export const COMMON_TIME_ZONE_PRESETS: readonly TimeZonePreset[] = [
  { value: SYSTEM_DISPLAY_TIME_ZONE, label: "跟随浏览器" },
  { value: "Asia/Shanghai", label: "中国标准时间 (Asia/Shanghai)" },
  { value: "Asia/Tokyo", label: "东京 (Asia/Tokyo)" },
  { value: "Asia/Singapore", label: "新加坡 (Asia/Singapore)" },
  { value: "UTC", label: "协调世界时 (UTC)" },
  { value: "Europe/London", label: "伦敦 (Europe/London)" },
  { value: "Europe/Berlin", label: "法兰克福 / 柏林 (Europe/Berlin)" },
  { value: "America/Los_Angeles", label: "美西 (America/Los_Angeles)" },
  { value: "America/New_York", label: "美东 (America/New_York)" },
];

const validTimeZoneCache = new Map<string, boolean>();

export function isValidIanaTimeZone(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 64) return false;
  const cached = validTimeZoneCache.get(trimmed);
  if (cached !== undefined) return cached;
  try {
    new Intl.DateTimeFormat("zh-CN", { timeZone: trimmed });
    validTimeZoneCache.set(trimmed, true);
    return true;
  } catch {
    validTimeZoneCache.set(trimmed, false);
    return false;
  }
}

export function normalizeDisplayTimeZone(value: unknown): DisplayTimeZone {
  if (typeof value !== "string") return SYSTEM_DISPLAY_TIME_ZONE;
  const trimmed = value.trim();
  if (!trimmed || trimmed.toLowerCase() === SYSTEM_DISPLAY_TIME_ZONE) {
    return SYSTEM_DISPLAY_TIME_ZONE;
  }
  return isValidIanaTimeZone(trimmed) ? trimmed : SYSTEM_DISPLAY_TIME_ZONE;
}

export function resolveIntlTimeZone(value: DisplayTimeZone | undefined): string | undefined {
  if (!value || value === SYSTEM_DISPLAY_TIME_ZONE) return undefined;
  return isValidIanaTimeZone(value) ? value : undefined;
}

export function describeDisplayTimeZone(value: DisplayTimeZone | undefined): string {
  const normalized = normalizeDisplayTimeZone(value);
  if (normalized === SYSTEM_DISPLAY_TIME_ZONE) {
    try {
      const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      return localZone ? `浏览器时区 (${localZone})` : "浏览器时区";
    } catch {
      return "浏览器时区";
    }
  }
  return normalized;
}

const DEFAULT_DATE_TIME_OPTIONS: Intl.DateTimeFormatOptions = {
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
};

const formatterCache = new Map<string, Intl.DateTimeFormat>();
const MAX_FORMATTER_CACHE = 64;

function getCachedFormatter(
  timeZone: string | undefined,
  options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
  const key = `${timeZone ?? "sys"}|${options.year ?? ""}|${options.month ?? ""}|${options.day ?? ""}|${options.hour ?? ""}|${options.minute ?? ""}|${options.second ?? ""}|${options.hourCycle ?? ""}|${options.hour12 ?? ""}`;
  const cached = formatterCache.get(key);
  if (cached) return cached;
  const formatter = new Intl.DateTimeFormat("zh-CN", {
    ...options,
    ...(timeZone ? { timeZone } : {}),
  });
  if (formatterCache.size >= MAX_FORMATTER_CACHE) {
    const oldest = formatterCache.keys().next().value;
    if (oldest !== undefined) formatterCache.delete(oldest);
  }
  formatterCache.set(key, formatter);
  return formatter;
}

export function formatDisplayDateTime(
  timestampMs: number,
  timeZone: DisplayTimeZone | undefined = SYSTEM_DISPLAY_TIME_ZONE,
  options: Intl.DateTimeFormatOptions = DEFAULT_DATE_TIME_OPTIONS,
): string {
  if (!Number.isFinite(timestampMs)) return "—";
  const tz = resolveIntlTimeZone(timeZone);
  try {
    return getCachedFormatter(tz, options).format(timestampMs);
  } catch {
    return getCachedFormatter(undefined, options).format(timestampMs);
  }
}
