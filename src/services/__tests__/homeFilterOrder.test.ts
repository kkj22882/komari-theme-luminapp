import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiRequestError, saveThemeSettings } from "@/services/api";
import { buildHomeFilterOrderSettings, persistHomeFilterOrder } from "@/services/homeFilterOrder";
import { PublicConfigSchema } from "@/types/komari";

vi.mock("@/services/api", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/services/api")>(),
  saveThemeSettings: vi.fn(),
}));

describe("saving home filter order", () => {
  beforeEach(() => { vi.resetAllMocks(); });

  it("keeps unshown regions in their default slots on the first edit within a group", () => {
    const settings = buildHomeFilterOrderSettings(undefined, {
      field: "homeRegionOrder", visibleOrder: ["US", "JP"],
      availableOrder: ["HK", "SG", "JP", "US", "DE"],
    });
    expect(settings.homeRegionOrder).toEqual(["HK", "SG", "US", "JP", "DE"]);
  });

  it("retains temporarily absent groups and settings outside the edited field", () => {
    const previous = {
      homeGroupOrder: ["生产", "旧分组", "备份"], homeRegionOrder: ["JP", "US"],
      showRegionBar: false, customSetting: { nested: true },
    };
    expect(buildHomeFilterOrderSettings(previous, {
      field: "homeGroupOrder", visibleOrder: ["备份", "生产", "新分组"],
      availableOrder: ["生产", "备份", "新分组"],
    })).toEqual({ ...previous, homeGroupOrder: ["备份", "旧分组", "生产", "新分组"] });
    expect(previous.homeGroupOrder).toEqual(["生产", "旧分组", "备份"]);
  });

  it("merges a drop with the latest server settings before posting the whole configuration", async () => {
    const latest = {
      homeGroupOrder: ["生产", "备份"], homeRegionOrder: ["HK", "JP", "US"],
      surfaceOpacity: 85, showCostsToGuests: false, futureSetting: "preserved",
    };
    const config = PublicConfigSchema.parse({
      theme: "LuminaPP", theme_settings: latest,
    });
    const queryClient = new QueryClient();
    queryClient.setQueryData(["public"], config);
    vi.mocked(saveThemeSettings).mockResolvedValue(undefined);
    await expect(persistHomeFilterOrder(queryClient, config, {
      field: "homeRegionOrder", visibleOrder: ["US", "HK", "JP"],
      availableOrder: ["HK", "JP", "US"],
    })).resolves.toEqual(["US", "HK", "JP"]);
    expect(saveThemeSettings).toHaveBeenCalledWith("LuminaPP", {
      ...latest, homeRegionOrder: ["US", "HK", "JP"],
    });
  });

  it("does not write to an old theme after the active theme changes", async () => {
    const config = PublicConfigSchema.parse({ theme: "LuminaPP" });
    const queryClient = new QueryClient();
    queryClient.setQueryData(
      ["public"],
      PublicConfigSchema.parse({ theme: "OtherTheme", theme_settings: { surfaceOpacity: 50 } }),
    );
    await expect(persistHomeFilterOrder(queryClient, config, {
      field: "homeGroupOrder", visibleOrder: ["备份", "生产"], availableOrder: ["生产", "备份"],
    })).rejects.toThrow("站点主题已切换");
    expect(saveThemeSettings).not.toHaveBeenCalled();
  });

  it("does not overwrite settings if no usable theme configuration exists", async () => {
    const config = PublicConfigSchema.parse({ theme: "" });
    const queryClient = new QueryClient();
    await expect(persistHomeFilterOrder(queryClient, config, {
      field: "homeRegionOrder", visibleOrder: ["US", "JP"], availableOrder: ["JP", "US"],
    })).rejects.toThrow("当前主题配置不可用");
    expect(saveThemeSettings).not.toHaveBeenCalled();
  });

  it("propagates a rejected admin write so the optimistic order can be rolled back", async () => {
    const config = PublicConfigSchema.parse({ theme: "LuminaPP", theme_settings: {} });
    const queryClient = new QueryClient();
    queryClient.setQueryData(["public"], config);
    const error = new ApiRequestError("Unauthorized", 401, "/api/admin/theme/settings");
    vi.mocked(saveThemeSettings).mockRejectedValue(error);
    await expect(persistHomeFilterOrder(queryClient, config, {
      field: "homeGroupOrder", visibleOrder: ["备份", "生产"], availableOrder: ["生产", "备份"],
    })).rejects.toBe(error);
  });
});
