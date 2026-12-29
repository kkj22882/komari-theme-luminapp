import { describe, expect, it } from "vitest";
import { formatUnlockUpdatedAt } from "@/components/theme/UnlockTestPanel";

describe("formatUnlockUpdatedAt", () => {
  it("returns placeholder when timestamp is missing or zero", () => {
    expect(formatUnlockUpdatedAt(undefined)).toBe("尚未检测");
    expect(formatUnlockUpdatedAt("")).toBe("尚未检测");
    expect(formatUnlockUpdatedAt("   ")).toBe("尚未检测");
    expect(formatUnlockUpdatedAt(0)).toBe("尚未检测");
  });

  it("does not throw RangeError when backend returns an invalid date string", () => {
    expect(() => formatUnlockUpdatedAt("not-a-date")).not.toThrow();
    expect(formatUnlockUpdatedAt("not-a-date")).toBe("时间未知");
  });

  it("formats valid ISO strings and epoch timestamps", () => {
    const formattedIso = formatUnlockUpdatedAt("2026-08-07T08:30:00+08:00");
    expect(formattedIso).not.toBe("尚未检测");
    expect(formattedIso).not.toBe("时间未知");
    expect(formattedIso).toContain(":");

    const formattedEpoch = formatUnlockUpdatedAt(Date.parse("2026-08-07T08:30:00+08:00"));
    expect(formattedEpoch).toBe(formattedIso);
  });
});
