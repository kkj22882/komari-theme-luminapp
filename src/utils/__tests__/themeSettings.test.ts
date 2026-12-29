import { describe, expect, it } from "vitest";
import {
  DEFAULT_THEME_SETTINGS,
  canViewCosts,
  normalizeThemeSettings,
  shouldShowAdminEntry,
} from "@/utils/themeSettings";
import { DEFAULT_BACKGROUND_VIDEO_URL } from "@/utils/background";

describe("normalizeThemeSettings", () => {
  it("keeps merchant links hidden by default and normalizes per-node settings", () => {
    const defaults = normalizeThemeSettings({});
    expect(defaults.showMerchantLinks).toBe(false);
    expect(defaults.nodeMerchantLinks).toEqual({});

    expect(
      normalizeThemeSettings({
        showMerchantLinks: true,
        nodeMerchantLinks: {
          " node-a ": {
            url: " https://merchant.example.com ",
            iconUrl: " https://cdn.example.com/logo.png ",
          },
          empty: { url: " ", iconUrl: " " },
        },
      }),
    ).toMatchObject({
      showMerchantLinks: true,
      nodeMerchantLinks: {
        "node-a": {
          url: "https://merchant.example.com",
          iconUrl: "https://cdn.example.com/logo.png",
        },
      },
    });
  });

  it("uses only theme traffic reset overrides, ignoring backend reset fields", () => {
    expect(normalizeThemeSettings({}).trafficResetDays).toEqual({});
    expect(normalizeThemeSettings({ traffic_reset_day: 20 }).trafficResetDays).toEqual({});
    expect(normalizeThemeSettings({
      traffic_reset_day: 20,
      trafficResetDays: { node: 15, invalid: 32 },
    }).trafficResetDays).toEqual({ node: 15 });
  });

  it("defaults region order to automatic and preserves custom order while the bar is disabled", () => {
    expect(normalizeThemeSettings({}).homeRegionOrder).toEqual([]);
    expect(normalizeThemeSettings({
      showRegionBar: false,
      homeRegionOrder: [" us ", "JP", "US", "ZZ", "UN"],
    })).toMatchObject({
      showRegionBar: false,
      homeRegionOrder: ["US", "JP", "UN"],
    });
  });

  it("defaults to image mode with the bundled desktop video ready to enable", () => {
    const settings = normalizeThemeSettings({});

    expect(settings.backgroundMediaType).toBe("image");
    expect(settings.backgroundVideo).toBe(DEFAULT_BACKGROUND_VIDEO_URL);
    expect(settings.backgroundVideoDark).toBe("");
    expect(settings.backgroundMediaType).toBe(DEFAULT_THEME_SETTINGS.backgroundMediaType);
    expect(settings.backgroundVideo).toBe(DEFAULT_THEME_SETTINGS.backgroundVideo);
    expect(normalizeThemeSettings({ backgroundVideo: "" }).backgroundVideo).toBe(
      DEFAULT_BACKGROUND_VIDEO_URL,
    );
  });

  it("keeps ambient effects opt-in and normalizes the selected preset", () => {
    const defaults = normalizeThemeSettings({});
    expect(defaults.enableAmbientEffect).toBe(false);
    expect(defaults.ambientEffect).toBe("sakura");

    expect(
      normalizeThemeSettings({
        enableAmbientEffect: true,
        ambientEffect: "leaves",
      }),
    ).toMatchObject({
      enableAmbientEffect: true,
      ambientEffect: "leaves",
    });
    expect(normalizeThemeSettings({ ambientEffect: "unknown" } as never).ambientEffect).toBe(
      "sakura",
    );
    expect(normalizeThemeSettings({ ambientEffect: "fireflies" } as never).ambientEffect).toBe(
      "sakura",
    );
    expect(normalizeThemeSettings({ enableAmbientEffect: "yes" } as never).enableAmbientEffect).toBe(
      false,
    );
  });

  it("normalizes the light and dark video fields independently", () => {
    const light = "https://cdn.example/day.mp4?Policy=a(b)&Signature=x%2By%3D";
    const dark = "/media/night%20sky.mp4?token=a%7Cb";
    const settings = normalizeThemeSettings({
      backgroundMediaType: "video",
      backgroundVideo: `  ${light}  `,
      backgroundVideoDark: `  ${dark}  `,
    });

    expect(settings.backgroundMediaType).toBe("video");
    expect(settings.backgroundVideo).toBe(light);
    expect(settings.backgroundVideoDark).toBe(dark);
  });

  it("does not migrate a pipe-delimited video value", () => {
    const settings = normalizeThemeSettings({
      backgroundVideo: "/light.mp4|/dark.mp4",
      backgroundVideoDark: "/night.mp4",
    });

    expect(settings.backgroundVideo).toBe(DEFAULT_BACKGROUND_VIDEO_URL);
    expect(settings.backgroundVideoDark).toBe("/night.mp4");
  });

  it("falls unknown media types back to image and rejects unsafe video URLs", () => {
    const settings = normalizeThemeSettings({
      backgroundMediaType: "animation",
      backgroundVideo: "javascript:alert(1)",
    } as never);

    expect(settings.backgroundMediaType).toBe("image");
    expect(settings.backgroundVideo).toBe(DEFAULT_BACKGROUND_VIDEO_URL);
    expect(settings.backgroundVideoDark).toBe("");
  });

  it("keeps mini and falls unknown saved view modes back to compact", () => {
    const settings = normalizeThemeSettings({
      desktopNodeViewMode: "retired-view",
      mobileNodeViewMode: "retired-view",
    } as never);

    expect(settings.desktopNodeViewMode).toBe("compact");
    expect(settings.mobileNodeViewMode).toBe("compact");
    expect(normalizeThemeSettings({ desktopNodeViewMode: "mini" }).desktopNodeViewMode).toBe(
      "mini",
    );
    expect(normalizeThemeSettings({ mobileNodeViewMode: "mini" }).mobileNodeViewMode).toBe("mini");
    expect(normalizeThemeSettings({ mobileNodeViewMode: "list" }).mobileNodeViewMode).toBe(
      "compact",
    );
  });

  it("defaults overview ratings on unless explicitly disabled", () => {
    expect(normalizeThemeSettings({}).showOverviewRatings).toBe(true);
    expect(normalizeThemeSettings({ showOverviewRatings: false }).showOverviewRatings).toBe(false);
  });

  it("normalizes homepage multi-ping lines while preserving an enabled draft for repair", () => {
    expect(normalizeThemeSettings({}).enableHomepageMultiPing).toBe(false);
    expect(normalizeThemeSettings({}).homepageMultiPingLines).toEqual([]);
    expect(
      normalizeThemeSettings({
        enableHomepageMultiPing: true,
        homepageMultiPingTaskIds: [3, 1],
      }).enableHomepageMultiPing,
    ).toBe(true);

    // 旧版纯 ID 数组升格为全部启用的线路,不再被截断为三项。
    const legacy = normalizeThemeSettings({
      enableHomepageMultiPing: true,
      homepageMultiPingTaskIds: [3, 1, 3, 2, 4],
    });
    expect(legacy.enableHomepageMultiPing).toBe(true);
    expect(legacy.homepageMultiPingLines).toEqual([
      { taskId: 3, enabled: true },
      { taskId: 1, enabled: true },
      { taskId: 2, enabled: true },
      { taskId: 4, enabled: true },
    ]);
    expect(legacy.homepageMultiPingTaskIds).toEqual([3, 1, 2, 4]);

    // 新版线路列表优先,只有启用的线路会进入首页消费字段。
    const lines = normalizeThemeSettings({
      enableHomepageMultiPing: true,
      homepageMultiPingLines: [
        { taskId: 9, enabled: false },
        { taskId: 8, enabled: true },
      ],
      homepageMultiPingTaskIds: [1, 2, 3],
    });
    expect(lines.homepageMultiPingLines).toEqual([
      { taskId: 9, enabled: false },
      { taskId: 8, enabled: true },
    ]);
    expect(lines.homepageMultiPingTaskIds).toEqual([8]);
  });

  it("normalizes non-empty per-node multi-ping overrides and drops malformed entries", () => {
    const resolved = normalizeThemeSettings({
      homepageMultiPingNodeTaskIds: {
        "node-a": [4, 2, 3],
        "node-b": [1, 1, 2],
        "node-c": [],
      },
    });

    expect(resolved.homepageMultiPingNodeTaskIds).toEqual({
      "node-a": [4, 2, 3],
      "node-b": [1, 2],
    });
    expect(normalizeThemeSettings({}).homepageMultiPingNodeTaskIds).toEqual({});
  });

  it("defaults home sort to weight ascending and falls back to a field's natural direction", () => {
    const base = normalizeThemeSettings({});
    expect(base.enableHomeSort).toBe(true);
    expect(base.homeSortField).toBe("default");
    expect(base.homeSortDirection).toBe("asc");

    // 指定字段但缺省方向 → 回落该字段自然方向(网速为降序)。
    expect(normalizeThemeSettings({ homeSortField: "speed" } as never).homeSortDirection).toBe("desc");
    // 非法字段回落 default。
    expect(normalizeThemeSettings({ homeSortField: "nope" } as never).homeSortField).toBe("default");
  });

  it("keeps fake ping off unless explicitly enabled", () => {
    expect(normalizeThemeSettings({}).fakePingForUnbound).toBe(false);
    expect(normalizeThemeSettings({ fakePingForUnbound: true }).fakePingForUnbound).toBe(true);
    // 非布尔真值不算显式开启。
    expect(
      normalizeThemeSettings({ fakePingForUnbound: "yes" } as never).fakePingForUnbound,
    ).toBe(false);
  });

  it("keeps timed home header hiding opt-in and normalizes its duration", () => {
    const defaults = normalizeThemeSettings({});
    expect(defaults.enableHomeHeaderAutoHide).toBe(false);
    expect(defaults.homeHeaderVisibleSeconds).toBe(10);

    expect(
      normalizeThemeSettings({
        enableHomeHeaderAutoHide: true,
        homeHeaderVisibleSeconds: 12.6,
      }),
    ).toMatchObject({
      enableHomeHeaderAutoHide: true,
      homeHeaderVisibleSeconds: 13,
    });
    expect(normalizeThemeSettings({ homeHeaderVisibleSeconds: 0 }).homeHeaderVisibleSeconds).toBe(1);
    expect(
      normalizeThemeSettings({ homeHeaderVisibleSeconds: 9999 }).homeHeaderVisibleSeconds,
    ).toBe(3600);
  });

  it("hides the admin entry only from logged-out visitors when explicitly enabled", () => {
    const defaults = normalizeThemeSettings({});
    expect(defaults.hideAdminEntryWhenLoggedOut).toBe(false);
    expect(shouldShowAdminEntry(defaults, false)).toBe(true);

    const visitorHidden = normalizeThemeSettings({
      hideAdminEntryWhenLoggedOut: true,
    });
    expect(shouldShowAdminEntry(visitorHidden, false)).toBe(false);
    expect(shouldShowAdminEntry(visitorHidden, true)).toBe(true);

    // 旧字段继续作为全局总开关，避免改变存量手工配置的行为。
    const legacyDisabled = normalizeThemeSettings({ enableAdminButton: false });
    expect(shouldShowAdminEntry(legacyDisabled, false)).toBe(false);
    expect(shouldShowAdminEntry(legacyDisabled, true)).toBe(false);
  });

  it("can hide costs from guests without affecting logged-in administrators", () => {
    const defaults = normalizeThemeSettings({});
    expect(defaults.showCostsToGuests).toBe(true);
    expect(canViewCosts(defaults, false)).toBe(true);

    const privateCosts = normalizeThemeSettings({ showCostsToGuests: false });
    expect(canViewCosts(privateCosts, false)).toBe(false);
    expect(canViewCosts(privateCosts, true)).toBe(true);
  });

  it("parses hiddenNodes from a delimited string and dedupes", () => {
    expect(normalizeThemeSettings({}).hiddenNodes).toEqual([]);
    expect(
      normalizeThemeSettings({ hiddenNodes: "节点A, 节点A\nuuid-1；节点B" } as never).hiddenNodes,
    ).toEqual(["节点A", "uuid-1", "节点B"]);
  });

  it("normalizes route probe automation settings", () => {
    const defaults = normalizeThemeSettings({});
    expect(defaults.routeProbeAutoEnabled).toBe(true);
    expect(defaults.routeProbeCity).toBe("beijing");
    expect(defaults.routeProbeLastRunAt).toBe(0);

    const custom = normalizeThemeSettings({
      routeProbeAutoEnabled: false,
      routeProbeCity: "shanghai",
      routeProbeLastRunAt: 1234.7,
    } as never);
    expect(custom.routeProbeAutoEnabled).toBe(false);
    expect(custom.routeProbeCity).toBe("shanghai");
    expect(custom.routeProbeLastRunAt).toBe(1234);

    expect(
      normalizeThemeSettings({ routeProbeCity: "mars" } as never).routeProbeCity,
    ).toBe("beijing");
  });

  it("keeps only valid route probe results and migrates the legacy single-tag format", () => {
    expect(normalizeThemeSettings({}).routeProbeResults).toEqual({});

    const results = normalizeThemeSettings({
      routeProbeResults: {
        " node-a ": "transit-route:ct=4809.4837@1700000000",
        "node-b": "not-a-route",
        "node-c": 123,
        "node-d": "transit-route:",
        "": "transit-route:ct=4809",
      },
    } as never).routeProbeResults;

    expect(results).toEqual({
      "node-a": { beijing: "transit-route:ct=4809.4837@1700000000" },
    });

    const perCity = normalizeThemeSettings({
      routeProbeResults: {
        "node-e": {
          beijing: "transit-route:ct=4809.4809@1700000000",
          shanghai: "not-a-route",
          guangzhou: "transit-route:ct=4837.4837@1700000000",
          shenzhen: "transit-route:ct=4809",
        },
        "node-f": { shanghai: "transit-route:ct=4809@1700000000" },
        "node-g": {},
      },
    } as never).routeProbeResults;

    expect(perCity).toEqual({
      "node-e": {
        beijing: "transit-route:ct=4809.4809@1700000000",
        guangzhou: "transit-route:ct=4837.4837@1700000000",
      },
      "node-f": { shanghai: "transit-route:ct=4809@1700000000" },
    });

    // 旧格式归到默认显示城市。
    expect(
      normalizeThemeSettings({
        routeProbeCity: "guangzhou",
        routeProbeResults: { "node-h": "transit-route:ct=4809@1700000000" },
      } as never).routeProbeResults,
    ).toEqual({ "node-h": { guangzhou: "transit-route:ct=4809@1700000000" } });
  });
});


