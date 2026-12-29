/**
 * 回程 / 去程探测结果的时效文案。
 *
 * 时效等级由解析器决定；这里只负责把「多久以前」和可能已经失真的提醒
 * 说清楚，避免触屏用户只能看到被降低透明度的徽标却不知道数据已过期。
 */
import type { TransitFreshness } from "@/utils/transitRoute";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const FRESHNESS_LABELS: Record<TransitFreshness, string> = {
  fresh: "24 小时内",
  delayed: "超过 24 小时",
  stale: "超过 7 天",
  unknown: "时间未知",
};

const FRESHNESS_HINTS: Record<TransitFreshness, string> = {
  fresh: "数据采集于 24 小时内，结果较新。",
  delayed: "数据采集已超过 24 小时，线路可能发生变化。",
  stale: "数据采集已超过 7 天，仅供参考，建议重新检测。",
  unknown: "结果没有记录探测时间，暂时无法判断数据是否过期。",
};

/** 返回适合紧凑信息行展示的相对时间；没有时间戳时不猜测。 */
export function formatRouteAge(measuredAt: number | null, now: number = Date.now()): string {
  if (measuredAt === null || !Number.isFinite(measuredAt) || measuredAt <= 0) {
    return "时间未知";
  }
  const age = now - measuredAt;
  if (age < MINUTE) return "刚刚";
  if (age < HOUR) return `${Math.floor(age / MINUTE)} 分钟前`;
  if (age < DAY) return `${Math.floor(age / HOUR)} 小时前`;
  return `${Math.floor(age / DAY)} 天前`;
}

export function getRouteFreshnessLabel(freshness: TransitFreshness): string {
  return FRESHNESS_LABELS[freshness];
}

export function getRouteFreshnessHint(freshness: TransitFreshness): string {
  return FRESHNESS_HINTS[freshness];
}
