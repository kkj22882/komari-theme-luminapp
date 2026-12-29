import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ResolvedThemeSettings } from "@/utils/themeSettings";

function createStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
    clear: () => values.clear(),
  };
}

let storage: ReturnType<typeof createStorage>;

beforeEach(() => {
  vi.resetModules();
  storage = createStorage();
  vi.stubGlobal("window", { localStorage: storage });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const A = { a: { label: "Node A", facts: { 分数: "80", 类型: "住宅" } } };

describe("probe history snapshots", () => {
  it("records a silent baseline, skips identical results, and appends changes immediately", async () => {
    const history = await import("@/services/probeHistory");
    const t0 = 1_700_000_000_000;

    expect(history.observeProbeResults("ipPurity", A, t0)).toEqual([]);
    expect(history.getProbeHistory("ipPurity")).toHaveLength(1);

    // 24 小时内相同结果不写新快照，也不产生变化。
    expect(history.observeProbeResults("ipPurity", A, t0 + 60 * 60 * 1000)).toEqual([]);
    expect(history.getProbeHistory("ipPurity")).toHaveLength(1);

    const changed = {
      a: { label: "Node A", facts: { 分数: "61", 类型: "住宅" } },
    };
    const changes = history.observeProbeResults("ipPurity", changed, t0 + 2 * 60 * 60 * 1000);
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ kind: "ipPurity", key: "a", status: "changed", nodeUuid: "a" });
    expect(changes[0]?.changes).toEqual([{ field: "分数", from: "80", to: "61" }]);
    expect(history.getProbeHistory("ipPurity")).toHaveLength(2);

    // 一天后相同结果仍会补一条“未变化”的时间点，但不产生告警变化。
    expect(
      history.observeProbeResults("ipPurity", changed, t0 + 26 * 60 * 60 * 1000),
    ).toEqual([]);
    expect(history.getProbeHistory("ipPurity")).toHaveLength(3);
    expect(history.getProbeHistory("ipPurity")[2]?.at).toBe(t0 + 26 * 60 * 60 * 1000);
  });

  it("diffs additions/removals and caps the stored history length", async () => {
    const history = await import("@/services/probeHistory");
    const t0 = 1_700_000_000_000;
    const prev = { a: { label: "A", facts: { 分数: "80" } } };
    expect(history.observeProbeResults("ipPurity", prev, t0)).toEqual([]);

    const next = {
      a: { label: "A", facts: { 分数: "80" } },
      b: { label: "B", facts: { 分数: "70" } },
    };
    const changes = history.observeProbeResults("ipPurity", next, t0 + 1_000);
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ key: "b", status: "added", nodeUuid: "b" });
    expect(changes[0]?.changes).toEqual([{ field: "分数", from: "—", to: "70" }]);

    const removed = history.observeProbeResults("ipPurity", { a: prev.a }, t0 + 2_000);
    expect(removed[0]).toMatchObject({ key: "b", status: "removed" });
    expect(removed[0]?.changes).toEqual([{ field: "分数", from: "70", to: "—" }]);

    for (let index = 0; index < 60; index += 1) {
      history.observeProbeResults(
        "ipPurity",
        { a: { label: "A", facts: { 分数: String(index) } } },
        t0 + 3_000 + index * 1_000,
      );
    }
    expect(history.getProbeHistory("ipPurity")).toHaveLength(
      history.PROBE_HISTORY_MAX_SNAPSHOTS,
    );
    // 历史被裁剪后依然持久化。
    const stored = storage.getItem(history.PROBE_HISTORY_KEY);
    expect(stored).toContain('"ipPurity"');
  });

  it("persists history to localStorage and restores it in a fresh module", async () => {
    const first = await import("@/services/probeHistory");
    const t0 = 1_700_000_000_000;
    first.observeProbeResults("unlock", A, t0);
    const stored = storage.getItem(first.PROBE_HISTORY_KEY);
    expect(stored).toBeTruthy();

    vi.resetModules();
    const second = await import("@/services/probeHistory");
    expect(second.getProbeHistory("unlock")).toHaveLength(1);
    expect(second.getProbeHistory("unlock")[0]?.at).toBe(t0);
    // 模块重载后基线已在，发生变化的第一次观察就会产生变更事件。
    const changes = second.observeProbeResults(
      "unlock",
      { a: { label: "Node A", facts: { 分数: "60", 类型: "住宅" } } },
      t0 + 1_000,
    );
    expect(changes).toHaveLength(1);
    expect(changes[0]?.changes).toEqual([{ field: "分数", from: "80", to: "60" }]);
  });

  it("formats change messages and truncates long details", async () => {
    const history = await import("@/services/probeHistory");
    const summary = history.formatProbeChangeMessage({
      kind: "ipPurity",
      key: "node-a",
      label: "东京 Pro",
      nodeUuid: "node-a",
      status: "changed",
      changes: [
        { field: "IPv4 纯净度", from: "86", to: "61" },
        { field: "IPv4 使用类型", from: "住宅", to: "数据中心" },
        { field: "IPv4 ASN", from: "AS4134", to: "AS24940" },
        { field: "IPv6 ASN", from: "AS4134", to: "AS24940" },
      ],
    });
    expect(summary).toContain("东京 Pro：IPv4 纯净度 86 → 61");
    expect(summary).toContain("等共 4 项变更");
  });
});

describe("buildProbeFactItems", () => {
  const baseSettings = {
    routeProbeResults: {
      node1: { beijing: "transit-route:ct=4809@1764050000" },
    },
    unlockResults: {
      node1:
        "unlock:v4:!yt=CN,nf=US,!dp,gpt=US|v6:yt=US,!nf,!dp,gpt=US@1764050000",
    },
    ipPurityResults: {
      node1: {
        v4: { score: 86, usageType: "residential", asn: "AS4134", measuredAt: 1_764_050_000_000 },
      },
    },
    outboundRouteResults: {
      source1: { node1: "outbound-route:asns=4809;rtt=35.6;tool=traceroute@1764050000" },
    },
    outboundRouteSources: [{ uuid: "source1", label: "京BGP", carrier: "CT" }],
  } as unknown as Pick<
    ResolvedThemeSettings,
    | "routeProbeResults"
    | "unlockResults"
    | "ipPurityResults"
    | "outboundRouteResults"
    | "outboundRouteSources"
  >;

  it("extracts readable facts for all four probe kinds", async () => {
    const history = await import("@/services/probeHistory");
    const names = { node1: "东京 Pro", source1: "京BGP" };

    const route = history.buildProbeFactItems("route", baseSettings, names);
    expect(route.node1?.label).toBe("东京 Pro");
    expect(Object.keys(route.node1?.facts ?? {}).some((key) => key.startsWith("北京"))).toBe(true);

    const unlock = history.buildProbeFactItems("unlock", baseSettings, names);
    const unlockFacts = unlock.node1?.facts ?? {};
    expect(Object.keys(unlockFacts).some((key) => key.startsWith("IPv4 "))).toBe(true);
    expect(Object.keys(unlockFacts).some((key) => key.startsWith("IPv6 "))).toBe(true);
    expect(Object.values(unlockFacts).some((value) => value.includes("已解锁"))).toBe(true);
    expect(Object.values(unlockFacts).every((value) => !value.includes("1764050000"))).toBe(true);

    const purity = history.buildProbeFactItems("ipPurity", baseSettings, names);
    expect(purity.node1?.facts["IPv4 纯净度"]).toBe("86");
    expect(purity.node1?.facts["IPv4 ASN"]).toBe("AS4134");

    const outbound = history.buildProbeFactItems("outbound", baseSettings, names);
    expect(outbound["source1>node1"]?.label).toBe("京BGP → 东京 Pro");
    expect(outbound["source1>node1"]?.facts["去程线路"]).toBeTruthy();
    expect(outbound["source1>node1"]?.facts["RTT"]).toBe("35.6 ms");
  });

  it("ignores measurement timestamp refreshes when comparing facts", async () => {
    const history = await import("@/services/probeHistory");
    const refreshed = JSON.parse(JSON.stringify(baseSettings)) as typeof baseSettings;
    refreshed.routeProbeResults.node1.beijing = "transit-route:ct=4809@1899999999";
    refreshed.unlockResults.node1 = refreshed.unlockResults.node1.replace(
      "@1764050000",
      "@1899999999",
    );
    refreshed.outboundRouteResults.source1.node1 = refreshed.outboundRouteResults.source1.node1.replace(
      "@1764050000",
      "@1899999999",
    );
    refreshed.ipPurityResults.node1.v4!.measuredAt = 1_899_999_999_000;

    for (const kind of ["route", "unlock", "ipPurity", "outbound"] as const) {
      expect(
        history.buildProbeFactItems(kind, refreshed),
      ).toEqual(history.buildProbeFactItems(kind, baseSettings));
    }
    const purity = history.buildProbeFactItems("ipPurity", refreshed);
    expect(history.diffProbeItems("ipPurity", history.buildProbeFactItems("ipPurity", baseSettings), purity)).toEqual([]);
  });
});
