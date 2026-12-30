import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildNativeRouteProbeCommand,
  collectRouteProbeResults,
  filterClientsWithOnlineHelpers,
  getRouteProbeHealth,
  getRouteProbeRoster,
  inferBackboneAsnFromIp,
  isWindowsNodeOs,
  NATIVE_ROUTE_TARGETS,
  parseNativeRouteOutput,
  RouteProbeTwoFactorError,
  RouteProbeUnavailableError,
  runNativeRouteProbeBatch,
  runRouteProbeBatch,
} from "@/services/routeProbe";
import { parseTransitRoute } from "@/utils/transitRoute";

type Job = {
  client: string;
  city: string;
  status: string;
  tag: string | null;
  error: string | null;
  attempts: number;
  helper_seen_at: number | null;
};

let fetchMock: ReturnType<typeof vi.fn>;
let batchSeq = 0;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function routeTag() {
  return "transit-route:ct=1.2.3.4,cu=5.6.7.8,cm=9.9.9.9@1700000000";
}

function uuids(count: number) {
  return Array.from({ length: count }, (_, index) => `node-${String(index).padStart(3, "0")}`);
}

function jobsFor(clients: string[], status = "completed"): Job[] {
  return clients.map((client) => ({
    client,
    city: "beijing",
    status,
    tag: status === "completed" ? routeTag() : null,
    error: null,
    attempts: status === "completed" ? 1 : 0,
    helper_seen_at: 1_700_000_000_000,
  }));
}

beforeEach(() => {
  // routeProbe 在浏览器里用 window.setTimeout；node 测试环境没有 window。
  vi.stubGlobal("window", {
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
  });
  batchSeq = 0;
  fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://localhost");
    if (url.pathname.endsWith("/enqueue")) {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        clients: string[];
        city: string;
      };
      batchSeq += 1;
      return json(
        { batch_id: `b_batch${batchSeq}`, jobs: jobsFor(body.clients) },
        202,
      );
    }
    if (url.pathname.endsWith("/status")) {
      const batchId = url.searchParams.get("batch_id") ?? "";
      const clients = String(url.searchParams.get("clients") ?? "").split(",");
      return json({ batch_id: batchId, jobs: jobsFor(clients) });
    }
    if (url.pathname.endsWith("/roster")) {
      const clients = String(url.searchParams.get("clients") ?? "")
        .split(",")
        .filter(Boolean);
      return json({
        clients: clients.map((client) => ({
          client,
          helper_seen_at: 1_700_000_000_000,
          last_success_at: null,
          last_error: null,
        })),
      });
    }
    return json({ error: "not found" }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("route probe batching", () => {
  it("splits a 23-client fleet into 20 + 3 enqueue requests and merges the results", async () => {
    const clients = uuids(23);
    const batch = await runRouteProbeBatch(clients, "beijing", new AbortController().signal, {
      pollIntervalMs: 1,
      maxPolls: 2,
    });

    const enqueues = fetchMock.mock.calls.filter(([input]) =>
      String(input).endsWith("/enqueue"),
    );
    expect(enqueues).toHaveLength(2);
    const sizes = enqueues.map(
      ([, init]) => (JSON.parse(String(init?.body)) as { clients: string[] }).clients.length,
    );
    expect(sizes.sort((a, b) => b - a)).toEqual([20, 3]);

    expect(batch.jobs).toHaveLength(23);
    expect(batch.batchId.split("+")).toHaveLength(2);
    expect(Object.keys(collectRouteProbeResults(batch)).sort()).toEqual([...clients].sort());
  });

  it("keeps a single batch when the fleet fits the plugin cap", async () => {
    const clients = uuids(20);
    const batch = await runRouteProbeBatch(clients, "shanghai", new AbortController().signal, {
      pollIntervalMs: 1,
      maxPolls: 2,
    });

    const enqueues = fetchMock.mock.calls.filter(([input]) =>
      String(input).endsWith("/enqueue"),
    );
    expect(enqueues).toHaveLength(1);
    expect(batch.jobs).toHaveLength(20);
    expect(batch.batchId).not.toContain("+");
  });

  it("polls every chunk until it settles", async () => {
    const clients = uuids(21);
    let statusCalls = 0;
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname.endsWith("/enqueue")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as { clients: string[] };
        batchSeq += 1;
        return json(
          { batch_id: `b_batch${batchSeq}`, jobs: jobsFor(body.clients, "queued") },
          202,
        );
      }
      if (url.pathname.endsWith("/status")) {
        statusCalls += 1;
        const batchId = url.searchParams.get("batch_id") ?? "";
        // 第一批第一轮仍在跑，其余直接完成。
        const status = batchId === "b_batch1" && statusCalls <= 2 ? "running" : "completed";
        return json({
          batch_id: batchId,
          jobs: jobsFor(uuids(1), status).map((job) => ({
            ...job,
            client: batchId === "b_batch1" ? "node-000" : "node-020",
          })),
        });
      }
      return json({ error: "not found" }, 404);
    });

    const batch = await runRouteProbeBatch(clients, "guangzhou", new AbortController().signal, {
      pollIntervalMs: 1,
      maxPolls: 5,
    });
    expect(statusCalls).toBeGreaterThanOrEqual(4);
    expect(batch.jobs.every((job) => job.status === "completed")).toBe(true);
  });

  it("does not call the plugin for an empty fleet", async () => {
    const batch = await runRouteProbeBatch([], "beijing", new AbortController().signal);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(batch).toEqual({ batchId: "", jobs: [] });
  });

  it("deduplicates clients before batching", async () => {
    const clients = [...uuids(19), "node-000"];
    const batch = await runRouteProbeBatch(clients, "beijing", new AbortController().signal, {
      pollIntervalMs: 1,
      maxPolls: 2,
    });
    const enqueues = fetchMock.mock.calls.filter(([input]) =>
      String(input).endsWith("/enqueue"),
    );
    expect(enqueues).toHaveLength(1);
    expect(batch.jobs).toHaveLength(19);
  });

  it("chunks the roster query at the plugin's 200-client ceiling", async () => {
    const clients = uuids(201);
    const entries = await getRouteProbeRoster(clients);
    const rosters = fetchMock.mock.calls.filter(([input]) =>
      String(input).includes("/roster"),
    );
    expect(rosters).toHaveLength(2);
    expect(entries).toHaveLength(201);
  });

  it("treats SPA HTML fallback on plugin health endpoint as unavailable", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response("<!doctype html><html></html>", {
        status: 200,
        headers: { "Content-Type": "text/html" },
      }),
    );
    await expect(getRouteProbeHealth()).rejects.toBeInstanceOf(RouteProbeUnavailableError);
  });
});

describe("native multi-OS & Alpine route probe", () => {
  it("builds a pure POSIX sh script compatible with Alpine BusyBox without bashisms", () => {
    const cmd = buildNativeRouteProbeCommand("beijing");
    expect(cmd.startsWith("sh -c '")).toBe(true);
    expect(cmd).toContain("nexttrace traceroute mtr tracepath ping");
    expect(cmd).toContain("nslookup -type=txt");
    expect(cmd).toContain("LUMINA_ROUTE_V1:city=beijing");
    expect(cmd).toContain("${res:+,}$val");
    expect(cmd).not.toContain("[[");
    expect(cmd).not.toContain("<<<");
    expect(isWindowsNodeOs("Windows Server 2022")).toBe(true);
    expect(isWindowsNodeOs("Alpine Linux 3.20")).toBe(false);
  });

  it("keeps comma-delimited ASN runs whole and does not mistake repeated ASNs for an IPv4", () => {
    const parsed = parseNativeRouteOutput(
      "LUMINA_ROUTE_V1:city=guangzhou;tool=traceroute;" +
        "ct=1054,58807,58807,58807,58807,9808,9808,9808,9808,9808,4134,4134;" +
        "cu=162.219.85.161,9929,8.8.8.8,17816,17816;" +
        "cm=3356,58807,58807,58807,9808,9808,9808,9808,9808,56040\n",
      1764050000 * 1000,
    );

    expect(parsed.status).toBe("ok");
    expect(parsed.tag).toBe(
      "transit-route:ct=58807.58807.58807.58807.9808.9808.9808.9808.9808.4134.4134," +
        "cu=9929,cm=58807.58807.58807.9808.9808.9808.9808.9808@1764050000",
    );
    const route = parseTransitRoute(parsed.tag ?? "", 1764050 * 1000);
    const telecom = route?.entries.find((entry) => entry.carrier === "CT");
    expect(telecom?.asns).toHaveLength(11);
    expect(telecom?.mainLine).toBe("163");
    expect(telecom?.gradeLabel).toBe("电信163");
  });

  it("omits a carrier whose comma-delimited trace stopped before the target ASN", () => {
    const parsed = parseNativeRouteOutput(
      "LUMINA_ROUTE_V1:city=guangzhou;tool=traceroute;" +
        "ct=1054,8.8.8.8,4134,4134;" +
        "cu=1054,8.8.8.8,4837;" +
        "cm=1054,223.120.1.1,9808,56040\n",
      1764050000 * 1000,
    );

    expect(parsed.status).toBe("ok");
    expect(parsed.tag).toBe(
      "transit-route:ct=4134.4134,cm=58453.9808@1764050000",
    );
    expect(parsed.tag).not.toContain("cu=");
    // Reaching the ASN once is not enough if the last observed hop is elsewhere.
    expect(
      parseNativeRouteOutput(
        "LUMINA_ROUTE_V1:city=guangzhou;tool=traceroute;" +
          "ct=1054,4134,701,8.8.8.8\n",
      ).status,
    ).toBe("failed");
  });

  it("accepts a complete comma-delimited trace ending at the literal target IPv4", () => {
    const parsed = parseNativeRouteOutput(
      "LUMINA_ROUTE_V1:city=guangzhou;tool=traceroute;" +
        `cm=223.120.1.1,${NATIVE_ROUTE_TARGETS.guangzhou.cm}\n`,
    );
    expect(parsed.status).toBe("ok");
    expect(parsed.tag).toContain("cm=");
  });

  it("parses ASN output, IPv4 backbone fallback, and no-tool errors", () => {
    const fromAsns = parseNativeRouteOutput(
      "LUMINA_ROUTE_V1:city=beijing;tool=traceroute;ct=13335.4809.4809.4134;cu=9929.9929;cm=58807\n",
      1764050000 * 1000,
    );
    expect(fromAsns.status).toBe("ok");
    expect(fromAsns.tool).toBe("traceroute");
    expect(fromAsns.tag).toBe("transit-route:ct=4809.4809.4134,cu=9929.9929,cm=58807@1764050000");

    // 无 DNS 查询时（如受限 Alpine 容器），依赖内置骨干 IP 段映射兜底。
    expect(inferBackboneAsnFromIp("59.43.246.1")).toBe("4809");
    expect(inferBackboneAsnFromIp("218.105.2.10")).toBe("9929");
    expect(inferBackboneAsnFromIp("223.120.2.1")).toBe("58453");

    const fromIps = parseNativeRouteOutput(
      "LUMINA_ROUTE_V1:city=shanghai;tool=ping;ct=59.43.130.1.59.43.246.1;cu=219.158.113.1.219.158.100.1;cm=223.120.2.1\n",
      1764050000 * 1000,
    );
    expect(fromIps.status).toBe("ok");
    expect(fromIps.tag).toBe("transit-route:ct=4809.4809,cu=4837.4837,cm=58453@1764050000");

    expect(parseNativeRouteOutput("LUMINA_ROUTE_ERR:no-tool\n").status).toBe("no-traceroute");
  });

  it("executes native route probe via /api/admin/task/exec and returns a standard RouteProbeBatch", async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/admin/task/exec") {
        const headers = init?.headers as Record<string, string>;
        expect(headers["X-2FA-Code"]).toBe("654321");
        return json({ status: "success", data: { task_id: "rt-101" } });
      }
      if (url === "/api/admin/task/rt-101/result") {
        return json({
          status: "success",
          data: [
            {
              client: "alpine-node",
              exit_code: 0,
              finished_at: "2026-11-26T00:00:00Z",
              result:
                "LUMINA_ROUTE_V1:city=beijing;tool=traceroute;ct=4809.4809;cu=9929;cm=58807\n",
            },
            {
              client: "bare-node",
              exit_code: 0,
              finished_at: "2026-11-26T00:00:01Z",
              result: "LUMINA_ROUTE_ERR:no-tool\n",
            },
          ],
        });
      }
      return json({}, 404);
    });

    const batch = await runNativeRouteProbeBatch(
      ["alpine-node", "bare-node"],
      "beijing",
      new AbortController().signal,
      { twoFactorCode: "654321", pollIntervalMs: 1, pollTimeoutMs: 500 },
    );

    expect(batch.batchId).toBe("native:rt-101");
    const collected = collectRouteProbeResults(batch);
    expect(collected["alpine-node"]).toMatch(
      /^transit-route:ct=4809\.4809,cu=9929,cm=58807@\d+$/,
    );
    expect(collected["bare-node"]).toBeUndefined();
    expect(batch.jobs.find((job) => job.client === "bare-node")?.error).toBe("no-traceroute");
  });

  it("surfaces RouteProbeTwoFactorError when remote exec requires 2FA", async () => {
    fetchMock.mockResolvedValueOnce(json({ status: "error", message: "2FA required" }, 403));
    await expect(
      runNativeRouteProbeBatch(["alpine-node"], "beijing"),
    ).rejects.toBeInstanceOf(RouteProbeTwoFactorError);
  });

  it("falls back to /api/admin/task/:task_id when /result returns 404 and tolerates transient poll aborts", async () => {
    let pollStep = 0;
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/admin/task/exec") {
        return json({ status: "success", data: { task_id: "rt-fallback" } });
      }
      if (url === "/api/admin/task/rt-fallback/result") {
        return json({ message: "not found" }, 404);
      }
      if (url === "/api/admin/task/rt-fallback") {
        pollStep += 1;
        if (pollStep === 1) {
          throw new DOMException("signal is aborted without reason", "AbortError");
        }
        return json({
          status: "success",
          data: {
            task_id: "rt-fallback",
            results: [
              {
                client: "alpine-node",
                exit_code: 0,
                finished_at: "2026-11-26T00:00:00Z",
                result: "LUMINA_ROUTE_V1:city=beijing;tool=traceroute;ct=4809.4809;cu=9929;cm=58807\n",
              },
            ],
          },
        });
      }
      return json({}, 404);
    });

    const batch = await runNativeRouteProbeBatch(
      ["alpine-node"],
      "beijing",
      new AbortController().signal,
      { pollIntervalMs: 1, pollTimeoutMs: 500 },
    );
    expect(collectRouteProbeResults(batch)["alpine-node"]).toMatch(
      /^transit-route:ct=4809\.4809,cu=9929,cm=58807@\d+$/,
    );
  });

  it("enqueues plugin route jobs only for clients whose helper polled recently", () => {
    const now = 1_770_000_000_000;
    const roster = [
      { client: "fresh", helperSeenAt: now - 60_000, lastSuccessAt: null, lastError: null },
      { client: "stale", helperSeenAt: now - 10 * 60_000, lastSuccessAt: null, lastError: null },
      { client: "never", helperSeenAt: null, lastSuccessAt: null, lastError: null },
    ];
    expect(
      filterClientsWithOnlineHelpers(["fresh", "stale", "never", "unknown"], roster, now),
    ).toEqual(["fresh"]);
  });
});
