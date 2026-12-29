import { describe, expect, it } from "vitest";
import {
  buildProbeOperationSummaries,
  formatProbeAge,
} from "@/components/theme/ProbeOperationsPanel";
import {
  normalizeThemeSettings,
} from "@/utils/themeSettings";

function makeSettings(overrides: Record<string, unknown> = {}) {
  const normalized = normalizeThemeSettings(overrides);
  return {
    ...normalized,
    isReady: true,
    isLoading: false,
    isError: false,
    isPreviewDraft: false,
  } as ReturnType<typeof import("@/hooks/useThemeSettings").useThemeSettings>;
}

describe("probe operations center summaries", () => {
  it("counts coverage per probe type and marks stale runs", () => {
    const now = 1_700_000_000_000;
    const lastDay = 24 * 60 * 60 * 1000;
    const settings = makeSettings({
      routeProbeResults: {
        a: "transit-route:ct=4809.4809@1764050000",
        b: { beijing: "transit-route:ct=4809.4809@1764050000" },
        c: {},
      },
      routeProbeLastRunAt: now - 2 * lastDay,
      routeProbeAutoEnabled: false,
      outboundRouteResults: { a: { source: "outbound-route:x" } },
      outboundRouteSources: [{ uuid: "a", label: "Beijing" }],
      unlockResults: { a: "unlock:yt=1", b: "unlock:nf=0" },
      ipPurityResults: { a: { v4: { score: 80 } }, b: {} },
    });
    const summaries = buildProbeOperationSummaries({
      now,
      totalNodes: 4,
      settings,
    });
    const byKind = Object.fromEntries(summaries.map((item) => [item.kind, item]));

    expect(byKind.route).toMatchObject({ coveredNodes: 2, coveragePct: 50, stale: true });
    expect(byKind.route?.automatic).toBe(false);
    expect(byKind.outbound).toMatchObject({ coveredNodes: 1, stale: true });
    expect(byKind.outbound?.note).toContain("1 个探测源");
    expect(byKind.unlock).toMatchObject({ coveredNodes: 2, stale: true });
    expect(byKind.ipPurity).toMatchObject({ coveredNodes: 1 });
    expect(byKind.route?.href).toBe("#probe-panel-route");
  });

  it("formats relative ages and handles never-run probes", () => {
    const now = 1_700_000_000_000;
    expect(formatProbeAge(now, 0)).toBe("从未运行");
    expect(formatProbeAge(now, now - 30_000)).toBe("刚刚");
    expect(formatProbeAge(now, now - 5 * 60_000)).toBe("5 分钟前");
    expect(formatProbeAge(now, now - 2 * 3_600_000)).toBe("2 小时前");
    expect(formatProbeAge(now, now - 2 * 86_400_000)).toBe("2 天前");
  });
});
