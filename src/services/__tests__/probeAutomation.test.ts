import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NodeInfo, NodeMetrics } from "@/types/komari";
import { normalizeThemeSettings, type ResolvedThemeSettings } from "@/utils/themeSettings";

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
  };
}

const HOUR = 60 * 60 * 1000;

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal("window", { localStorage: createStorage() });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function makeNodes(): NodeInfo[] {
  return [
    { uuid: "s", name: "Source", ipv4: "1.2.3.4" },
    { uuid: "t", name: "Target", ipv4: "5.6.7.8" },
  ] as unknown as NodeInfo[];
}

function makeMetrics(): Record<string, NodeMetrics> {
  return { s: { online: true }, t: { online: true } } as unknown as Record<string, NodeMetrics>;
}

describe("probe automation scheduling", () => {
  it("derives unlock staleness from parsed measurement timestamps and the interval", async () => {
    const automation = await import("@/services/probeAutomation");
    const now = 1_764_050_000_000;
    const nodes = [makeNodes()[0]!];
    const metrics = { s: { online: true } } as unknown as Record<string, NodeMetrics>;
    const base = normalizeThemeSettings({
      probeAutoIntervalHours: { unlock: 24 },
    });

    let settings = { ...base, unlockResults: {} } as ResolvedThemeSettings;
    expect(automation.getProbePendingSummary("unlock", settings, nodes, metrics, now)).toEqual({
      total: 1,
      pending: 1,
    });

    const fresh = Math.floor((now - HOUR) / 1000);
    settings = {
      ...settings,
      unlockResults: { s: `unlock:yt=US,nf=JP@${fresh}` },
    };
    expect(automation.getProbePendingSummary("unlock", settings, nodes, metrics, now)).toEqual({
      total: 1,
      pending: 0,
    });

    const old = Math.floor((now - 30 * HOUR) / 1000);
    settings = { ...settings, unlockResults: { s: `unlock:yt=US,nf=JP@${old}` } };
    expect(automation.getProbePendingSummary("unlock", settings, nodes, metrics, now)).toEqual({
      total: 1,
      pending: 1,
    });

    // 离线节点不计入在线目标。
    expect(
      automation.getProbePendingSummary("unlock", settings, nodes, {}, now),
    ).toEqual({ total: 0, pending: 0 });
  });

  it("derives IP purity staleness from entry measuredAt and outbound staleness from route timestamps", async () => {
    const automation = await import("@/services/probeAutomation");
    const now = 1_764_050_000_000;
    const nodes = makeNodes();
    const metrics = makeMetrics();
    const base = normalizeThemeSettings({
      outboundRouteSources: [{ uuid: "s", label: "京", carrier: "CT" }],
    });

    let settings = { ...base, ipPurityResults: {} } as unknown as ResolvedThemeSettings;
    expect(
      automation.getProbePendingSummary("ipPurity", settings, nodes, metrics, now),
    ).toEqual({ total: 2, pending: 2 });

    settings = {
      ...settings,
      ipPurityResults: {
        s: { v4: { score: 80, measuredAt: now - 2 * HOUR } },
      },
    } as unknown as ResolvedThemeSettings;
    expect(
      automation.getProbePendingSummary("ipPurity", settings, nodes, metrics, now),
    ).toEqual({ total: 2, pending: 1 });

    let outbound = { ...settings, outboundRouteResults: {} } as ResolvedThemeSettings;
    expect(
      automation.getProbePendingSummary("outbound", outbound, nodes, metrics, now),
    ).toEqual({ total: 1, pending: 1 });

    const freshSeconds = Math.floor((now - HOUR) / 1000);
    outbound = {
      ...outbound,
      outboundRouteResults: {
        s: { t: `outbound-route:asns=4809;rtt=35.6;tool=traceroute@${freshSeconds}` },
      },
    };
    expect(
      automation.getProbePendingSummary("outbound", outbound, nodes, metrics, now),
    ).toEqual({ total: 1, pending: 0 });
  });

  it("is due only when enabled and past the interval, cooldown and retry backoff", async () => {
    const automation = await import("@/services/probeAutomation");
    const now = 1_764_050_000_000;
    const base = normalizeThemeSettings({ probeAutoEnabled: { unlock: true } });

    let settings = { ...base, unlockProbeLastRunAt: 0 } as ResolvedThemeSettings;
    expect(automation.isProbeAutoDue("unlock", settings, now)).toBe(true);
    expect(automation.isProbeAutoDue("ipPurity", settings, now)).toBe(false);

    settings = { ...settings, unlockProbeLastRunAt: now - HOUR };
    expect(automation.isProbeAutoDue("unlock", settings, now)).toBe(false);

    settings = { ...settings, unlockProbeLastRunAt: now - 25 * HOUR };
    expect(automation.isProbeAutoDue("unlock", settings, now)).toBe(true);
    expect(automation.msUntilProbeAutoDue("unlock", settings, now)).toBe(0);

    automation.setProbeSchedulerKindStatus("unlock", {
      lastAttemptAt: now - 40 * 60 * 1000,
      failedCount: 1,
      nextRetryAt: now + 10 * 60 * 1000,
      lastError: "boom",
      skipReason: null,
    });
    expect(automation.isProbeAutoDue("unlock", settings, now)).toBe(false);
    // 退避到点且冷却期已过：不必等完整探测间隔就重试。
    expect(automation.isProbeAutoDue("unlock", settings, now + 11 * 60 * 1000)).toBe(true);

    // 退避刚结束但仍在冷却期内：继续等待。
    automation.setProbeSchedulerKindStatus("unlock", {
      lastAttemptAt: now - 1_000,
      failedCount: 1,
      nextRetryAt: now + 10 * 60 * 1000,
      lastError: "boom",
      skipReason: null,
    });
    expect(automation.isProbeAutoDue("unlock", settings, now + 11 * 60 * 1000)).toBe(false);

    // 上次尝试成功/被跳过（failedCount=0，无退避）：间隔从那次尝试算起；冷却期内不触发。
    automation.setProbeSchedulerKindStatus("unlock", {
      lastAttemptAt: now - 1_000,
      failedCount: 0,
      nextRetryAt: 0,
      lastError: null,
      skipReason: null,
    });
    expect(automation.isProbeAutoDue("unlock", settings, now)).toBe(false);

    // 上次尝试被跳过已超过一个间隔：重新到期。
    automation.setProbeSchedulerKindStatus("unlock", {
      lastAttemptAt: now - 25 * HOUR,
      failedCount: 0,
      nextRetryAt: 0,
      lastError: null,
      skipReason: "当前没有在线节点",
    });
    expect(automation.isProbeAutoDue("unlock", settings, now)).toBe(true);
    expect(automation.msUntilProbeAutoDue("unlock", settings, now)).toBe(0);
  });

  it("backs off exponentially with a cap", async () => {
    const automation = await import("@/services/probeAutomation");
    const now = 1_700_000_000_000;
    expect(automation.computeNextRetryAt(now, 1)).toBe(now + 10 * 60 * 1000);
    expect(automation.computeNextRetryAt(now, 2)).toBe(now + 20 * 60 * 1000);
    expect(automation.computeNextRetryAt(now, 3)).toBe(now + 40 * 60 * 1000);
    expect(automation.computeNextRetryAt(now, 4)).toBe(now + 80 * 60 * 1000);
    expect(automation.computeNextRetryAt(now, 5)).toBe(now + 2 * HOUR);
    expect(automation.computeNextRetryAt(now, 50)).toBe(now + 2 * HOUR);
  });

  it("skips gracefully when no target is online or outbound has no sources", async () => {
    const automation = await import("@/services/probeAutomation");
    const queryClient = {} as never;
    const settings = normalizeThemeSettings({});
    const offline = await automation.runProbeKind("unlock", {
      settings,
      nodes: makeNodes(),
      metrics: {},
      queryClient,
      mode: "auto",
    });
    expect(offline).toMatchObject({ ok: true, updatedCount: 0 });
    expect(offline.skippedReason).toContain("在线");

    const noSources = await automation.runProbeKind("outbound", {
      settings,
      nodes: makeNodes(),
      metrics: makeMetrics(),
      queryClient,
      mode: "manual",
      staleOnly: true,
    });
    expect(noSources).toMatchObject({ ok: true, updatedCount: 0 });
    expect(noSources.skippedReason).toContain("去程探测源");
  });

  it("excludes nodes confirmed to disable remote exec from auto probe targets", async () => {
    const exec = await import("@/services/komariExec");
    exec.applyExecDisabledOutcomes(["s"], []);
    const automation = await import("@/services/probeAutomation");
    const now = 1_764_050_000_000;
    const nodes = makeNodes();
    const metrics = makeMetrics();
    const settings = normalizeThemeSettings({ probeAutoEnabled: { unlock: true } });

    // 禁用节点不计入“待测”，避免每轮重复下发必败任务。
    expect(automation.getProbePendingSummary("unlock", settings, nodes, metrics, now)).toEqual({
      total: 1,
      pending: 1,
    });

    // 全部在线节点都被禁用时整轮跳过。
    exec.applyExecDisabledOutcomes(["t"], []);
    const allDisabled = await automation.runProbeKind("unlock", {
      settings,
      nodes,
      metrics,
      queryClient: {} as never,
      mode: "auto",
    });
    expect(allDisabled).toMatchObject({ ok: true, updatedCount: 0 });
    expect(allDisabled.skippedReason).toContain("已禁用远程执行");
  });

  it("skips auto probes entirely when the server does not support remote exec", async () => {
    const exec = await import("@/services/komariExec");
    exec.markServerExecUnsupported("当前 Komari 服务端不支持 /api/admin/task/exec 远程执行接口");
    const automation = await import("@/services/probeAutomation");
    const settings = normalizeThemeSettings({ probeAutoEnabled: { unlock: true } });

    const outcome = await automation.runProbeKind("unlock", {
      settings,
      nodes: makeNodes(),
      metrics: makeMetrics(),
      queryClient: {} as never,
      mode: "auto",
    });
    expect(outcome).toMatchObject({ ok: true, updatedCount: 0 });
    expect(outcome.skippedReason).toContain("服务端不支持 /api/admin/task/exec");
  });

  it("returns a skip instead of a failure when every target disables remote exec", async () => {
    const jsonResponse = (status: number, body: unknown): Response =>
      ({
        ok: status >= 200 && status < 300,
        status,
        headers: new Headers({ "content-type": "application/json" }),
        json: async () => body,
      }) as unknown as Response;
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(jsonResponse(200, { data: { task_id: "t-disabled" } }))
        .mockResolvedValue(
          jsonResponse(200, {
            data: {
              results: [
                {
                  client: "s",
                  result: "Remote control is disabled.",
                  finished_at: "2026-12-30T00:00:00Z",
                  exit_code: -1,
                },
              ],
            },
          }),
        ),
    );

    const automation = await import("@/services/probeAutomation");
    const exec = await import("@/services/komariExec");
    const outcome = await automation.runProbeKind("unlock", {
      settings: normalizeThemeSettings({}),
      nodes: [makeNodes()[0]!],
      metrics: { s: { online: true } } as unknown as Record<string, NodeMetrics>,
      queryClient: {} as never,
      mode: "auto",
    });
    expect(outcome).toMatchObject({ ok: true, updatedCount: 0 });
    expect(outcome.skippedReason).toContain("均已禁用远程执行");
    expect(exec.isClientExecDisabled("s")).toBe(true);
  });

  it("counts and prunes probe results belonging to deleted nodes", async () => {
    const automation = await import("@/services/probeAutomation");
    const raw = normalizeThemeSettings({
      unlockResults: { a: "unlock:yt=US@1797660000", ghost: "unlock:yt=US@1797660000" },
      ipPurityResults: {
        a: { v4: { score: 80, measuredAt: 1797660000000 } },
        ghost: { v4: { score: 80, measuredAt: 1797660000000 } },
      } as never,
      routeProbeResults: {
        a: { beijing: "transit-route:ct=4809@1797660000" },
        ghost: { beijing: "transit-route:ct=4809@1797660000" },
      } as never,
      outboundRouteResults: {
        a: {
          b: "outbound-route:asns=4134;rtt=1;tool=traceroute@1797660000",
          ghost: "outbound-route:asns=4134;rtt=1;tool=traceroute@1797660000",
        },
        ghostSource: {
          a: "outbound-route:asns=4134;rtt=1;tool=traceroute@1797660000",
        },
      } as never,
    });
    const known = new Set(["a", "b"]);
    const summary = automation.countStaleProbeResults(raw, known);
    expect(summary).toMatchObject({
      unlock: 1,
      ipPurity: 1,
      route: 1,
      outbound: 1,
      outboundTargets: 1,
      total: 5,
    });
    const patch = automation.pruneStaleProbeResults(raw, known);
    expect(Object.keys(patch.unlockResults)).toEqual(["a"]);
    expect(Object.keys(patch.ipPurityResults)).toEqual(["a"]);
    expect(Object.keys(patch.routeProbeResults)).toEqual(["a"]);
    expect(Object.keys(patch.outboundRouteResults)).toEqual(["a"]);
    expect(Object.keys(patch.outboundRouteResults.a ?? {})).toEqual(["b"]);
    expect(automation.countStaleProbeResults({ ...raw, ...patch }, known).total).toBe(0);
  });

  it("returns a Chinese 2FA prompt when task exec rejects without a code", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 403,
        headers: new Headers({ "content-type": "application/json" }),
        json: async () => ({ status: "error", message: "2FA code is required" }),
      } as unknown as Response),
    );
    const automation = await import("@/services/probeAutomation");
    const outcome = await automation.runProbeKind("unlock", {
      settings: normalizeThemeSettings({}),
      nodes: [makeNodes()[0]!],
      metrics: { s: { online: true } } as unknown as Record<string, NodeMetrics>,
      queryClient: {} as never,
      mode: "manual",
      staleOnly: true,
    });
    expect(outcome).toMatchObject({ ok: false, twoFactorRequired: true });
    expect(outcome.error).toContain("2FA");
    expect(outcome.error).toContain("动态验证码");
  });
});
