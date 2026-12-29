import { describe, expect, it } from "vitest";
import {
  formatRouteAge,
  getRouteFreshnessHint,
  getRouteFreshnessLabel,
} from "@/utils/routeFreshness";

const NOW = 1_700_000_000_000;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe("route freshness copy", () => {
  it("formats relative probe age without inventing a time for missing timestamps", () => {
    expect(formatRouteAge(null, NOW)).toBe("时间未知");
    expect(formatRouteAge(NOW + MINUTE, NOW)).toBe("刚刚");
    expect(formatRouteAge(NOW - 30_000, NOW)).toBe("刚刚");
    expect(formatRouteAge(NOW - 59 * MINUTE, NOW)).toBe("59 分钟前");
    expect(formatRouteAge(NOW - 2 * HOUR, NOW)).toBe("2 小时前");
    expect(formatRouteAge(NOW - 3 * DAY, NOW)).toBe("3 天前");
  });

  it("gives every freshness state both a visible label and an actionable hint", () => {
    expect(getRouteFreshnessLabel("fresh")).toBe("24 小时内");
    expect(getRouteFreshnessLabel("delayed")).toBe("超过 24 小时");
    expect(getRouteFreshnessLabel("stale")).toBe("超过 7 天");
    expect(getRouteFreshnessLabel("unknown")).toBe("时间未知");

    expect(getRouteFreshnessHint("stale")).toContain("重新检测");
    expect(getRouteFreshnessHint("delayed")).toContain("可能发生变化");
    expect(getRouteFreshnessHint("unknown")).toContain("无法判断");
    expect(getRouteFreshnessHint("fresh")).toContain("24 小时内");
  });
});
