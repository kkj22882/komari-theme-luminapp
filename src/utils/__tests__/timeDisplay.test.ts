import { describe, expect, it } from "vitest";
import {
  formatDisplayDateTime,
  isValidIanaTimeZone,
  normalizeDisplayTimeZone,
  SYSTEM_DISPLAY_TIME_ZONE,
} from "@/utils/timeDisplay";

describe("timeDisplay", () => {
  it("规范化合法 IANA 时区并在非法值时回退到 system", () => {
    expect(normalizeDisplayTimeZone("Asia/Shanghai")).toBe("Asia/Shanghai");
    expect(normalizeDisplayTimeZone("UTC")).toBe("UTC");
    expect(normalizeDisplayTimeZone("system")).toBe(SYSTEM_DISPLAY_TIME_ZONE);
    expect(normalizeDisplayTimeZone("Invalid/Zone_XYZ")).toBe(SYSTEM_DISPLAY_TIME_ZONE);
    expect(normalizeDisplayTimeZone(null)).toBe(SYSTEM_DISPLAY_TIME_ZONE);
    expect(isValidIanaTimeZone("Asia/Tokyo")).toBe(true);
    expect(isValidIanaTimeZone("Mars/Olympus")).toBe(false);
  });

  it("按指定时区输出稳定格式化时间", () => {
    // 2026-01-15T00:00:00Z → UTC 00:00，Asia/Shanghai 08:00
    const ts = Date.UTC(2026, 0, 15, 0, 0, 0);
    const utcStr = formatDisplayDateTime(ts, "UTC", {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    const cnStr = formatDisplayDateTime(ts, "Asia/Shanghai", {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    expect(utcStr).toBe("00:00");
    expect(cnStr).toBe("08:00");
  });
});
