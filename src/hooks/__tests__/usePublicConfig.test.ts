import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicConfig } from "@/types/komari";

const saveThemeSettingsMock = vi.fn();

vi.mock("@/services/api", () => ({
  getPublic: vi.fn(),
  saveThemeSettings: (...args: unknown[]) => saveThemeSettingsMock(...args),
}));

import { saveLatestThemeSettingsPatch } from "@/hooks/usePublicConfig";

function makeConfig(
  theme: string,
  theme_settings: Record<string, unknown>,
): PublicConfig {
  return {
    sitename: "Lumina",
    description: "",
    theme,
    theme_settings,
    allow_cors: false,
    custom_head: "",
    custom_body: "",
    disable_password_login: false,
    oauth_enable: false,
    oauth_provider: "",
    ping_record_preserve_time: 72,
    private_site: false,
    record_enabled: true,
    record_preserve_time: 720,
    metric_retention_days: 30,
  };
}

describe("saveLatestThemeSettingsPatch", () => {
  beforeEach(() => {
    saveThemeSettingsMock.mockReset();
    saveThemeSettingsMock.mockResolvedValue(undefined);
  });

  it("merges against the latest cached public settings instead of a stale closure snapshot", async () => {
    const queryClient = new QueryClient();
    const staleFallback = makeConfig("LuminaPP", {
      routeProbeCity: "beijing",
      showPingChart: true,
    });
    queryClient.setQueryData(
      ["public"],
      makeConfig("LuminaPP", {
        routeProbeCity: "shanghai",
        showPingChart: false,
        enableUnlockBadges: true,
      }),
    );

    const saved = await saveLatestThemeSettingsPatch(
      queryClient,
      staleFallback,
      () => ({ routeProbeLastRunAt: 12345 }),
    );

    expect(saved).toBe(true);
    expect(saveThemeSettingsMock).toHaveBeenCalledWith("LuminaPP", {
      routeProbeCity: "shanghai",
      showPingChart: false,
      enableUnlockBadges: true,
      routeProbeLastRunAt: 12345,
    });
  });

  it("preserves sequential patches in cache before refetch settles", async () => {
    const queryClient = new QueryClient();
    const initial = makeConfig("LuminaPP", { routeProbeResults: {} });
    queryClient.setQueryData(["public"], initial);

    await saveLatestThemeSettingsPatch(queryClient, initial, () => ({
      routeProbeResults: { nodeA: { beijing: "CN2" } },
    }));
    await saveLatestThemeSettingsPatch(queryClient, initial, (current) => ({
      routeProbeResults: {
        ...(current.routeProbeResults as Record<string, Record<string, string>>),
        nodeA: {
          ...((current.routeProbeResults as Record<string, Record<string, string>>).nodeA ?? {}),
          shanghai: "9929",
        },
      },
    }));

    expect(saveThemeSettingsMock).toHaveBeenNthCalledWith(2, "LuminaPP", {
      routeProbeResults: {
        nodeA: { beijing: "CN2", shanghai: "9929" },
      },
    });
  });

  it("skips saving when resolved theme name is empty", async () => {
    const queryClient = new QueryClient();
    const saved = await saveLatestThemeSettingsPatch(
      queryClient,
      makeConfig("   ", {}),
      () => ({ enableUnlockBadges: false }),
    );

    expect(saved).toBe(false);
    expect(saveThemeSettingsMock).not.toHaveBeenCalled();
  });

  it("serializes concurrent patches so the second builder sees the first optimistic result", async () => {
    const queryClient = new QueryClient();
    const initial = makeConfig("LuminaPP", { counter: 0 });
    queryClient.setQueryData(["public"], initial);
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    saveThemeSettingsMock
      .mockImplementationOnce(() => firstGate)
      .mockResolvedValueOnce(undefined);

    const first = saveLatestThemeSettingsPatch(queryClient, initial, (current) => ({
      counter: Number(current.counter) + 1,
    }));
    const second = saveLatestThemeSettingsPatch(queryClient, initial, (current) => ({
      counter: Number(current.counter) + 1,
      secondPatch: true,
    }));

    await vi.waitFor(() => {
      expect(saveThemeSettingsMock).toHaveBeenCalledTimes(1);
    });
    expect(saveThemeSettingsMock.mock.calls[0]?.[1]).toEqual({ counter: 1 });

    releaseFirst();
    await expect(first).resolves.toBe(true);
    await expect(second).resolves.toBe(true);
    expect(saveThemeSettingsMock).toHaveBeenCalledTimes(2);
    expect(saveThemeSettingsMock.mock.calls[1]?.[1]).toEqual({
      counter: 2,
      secondPatch: true,
    });
    expect(
      queryClient.getQueryData<PublicConfig>(["public"])?.theme_settings,
    ).toEqual({ counter: 2, secondPatch: true });
  });

  it("rolls back the optimistic cache when a queued save fails", async () => {
    const queryClient = new QueryClient();
    const initial = makeConfig("LuminaPP", { keep: true, counter: 0 });
    queryClient.setQueryData(["public"], initial);
    const failure = new Error("forbidden");
    saveThemeSettingsMock.mockRejectedValueOnce(failure);

    await expect(
      saveLatestThemeSettingsPatch(queryClient, initial, () => ({
        counter: 1,
      })),
    ).rejects.toBe(failure);
    expect(
      queryClient.getQueryData<PublicConfig>(["public"])?.theme_settings,
    ).toEqual({ keep: true, counter: 0 });
  });
});
