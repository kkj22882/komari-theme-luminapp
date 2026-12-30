import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  __resetKomariExecBlockForTests,
  applyExecDisabledOutcomes,
  clearExecDisabledClient,
  clearExecDisabledClients,
  getKomariExecAvailability,
  isClientExecDisabled,
  isExecDisabledResult,
  isExecOfflineResult,
  KomariExecBlockedError,
  runKomariExecTask,
  subscribeKomariExecAvailability,
} from "@/services/komariExec";

beforeEach(() => {
  __resetKomariExecBlockForTests();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => body,
  } as unknown as Response;
}

describe("runKomariExecTask", () => {
  it("fails immediately with the server message on an unauthorized poll", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, { data: { task_id: "task-1" } }))
      .mockResolvedValueOnce(jsonResponse(401, { message: "未登录管理员" }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      runKomariExecTask(["node-a"], "echo ok", {
        pollIntervalMs: 1,
        pollTimeoutMs: 5_000,
      }),
    ).rejects.toThrow("未登录管理员");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("treats an HTML response after path fallback as unsupported instead of timing out", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, { data: { task_id: "task-2" } }))
      .mockResolvedValueOnce({
        ok: false,
        status: 404,
        headers: new Headers({ "content-type": "text/html" }),
        json: async () => {
          throw new Error("not json");
        },
      } as unknown as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ "content-type": "text/html" }),
        json: async () => {
          throw new Error("not json");
        },
      } as unknown as Response);
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      runKomariExecTask(["node-a"], "echo ok", {
        pollIntervalMs: 1,
        pollTimeoutMs: 5_000,
      }),
    ).rejects.toThrow("非 JSON");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("marks the server as unsupported when the dispatch endpoint is missing", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse(404, { message: "not found" }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      runKomariExecTask(["node-a"], "echo ok", { pollIntervalMs: 1, pollTimeoutMs: 1_000 }),
    ).rejects.toBeInstanceOf(KomariExecBlockedError);
    expect(getKomariExecAvailability().serverUnsupported?.reason).toContain("不支持");
  });

  it("matches only the exact disabled message, never the offline exit code", () => {
    expect(
      isExecDisabledResult({ result: "Remote control is disabled.\n", exitCode: -1 }),
    ).toBe(true);
    expect(
      isExecDisabledResult({ result: "Remote Control Is Disabled", exitCode: -1 }),
    ).toBe(true);
    // 离线节点同样写回 exit_code = -1，但文案不同，不能判成禁用。
    expect(isExecDisabledResult({ result: "Client offline!", exitCode: -1 })).toBe(false);
    expect(isExecDisabledResult({ result: "Remote control is disabled.", exitCode: 0 })).toBe(false);
  });

  it("records disabled nodes per client and clears only the node that recovers", async () => {
    const mixedFetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, { data: { task_id: "task-3" } }))
      .mockResolvedValue(
        jsonResponse(200, {
          data: {
            results: [
              {
                client: "node-a",
                result: "Remote control is disabled.",
                finished_at: "2026-12-29T00:00:00Z",
                exit_code: -1,
              },
              {
                client: "node-b",
                result: "Client offline!",
                finished_at: "2026-12-29T00:00:00Z",
                exit_code: -1,
              },
            ],
          },
        }),
      );
    vi.stubGlobal("fetch", mixedFetch);

    const report = await runKomariExecTask(["node-a", "node-b"], "echo ok", {
      pollIntervalMs: 1,
      pollTimeoutMs: 1_000,
    });
    expect(report.disabledClients).toEqual(["node-a"]);
    expect(Object.keys(getKomariExecAvailability().disabledClients)).toEqual(["node-a"]);

    const recoverFetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, { data: { task_id: "task-4" } }))
      .mockResolvedValue(
        jsonResponse(200, {
          data: {
            results: [
              {
                client: "node-a",
                result: "ok",
                finished_at: "2026-12-29T00:00:00Z",
                exit_code: 0,
              },
            ],
          },
        }),
      );
    vi.stubGlobal("fetch", recoverFetch);

    const okReport = await runKomariExecTask(["node-a"], "echo ok", {
      pollIntervalMs: 1,
      pollTimeoutMs: 1_000,
    });
    expect(okReport.disabledClients).toEqual([]);
    expect(okReport.results.get("node-a")?.result).toBe("ok");
    expect(getKomariExecAvailability().disabledClients).toEqual({});

    // 手动清除标记（供提示条按钮使用）。
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(jsonResponse(200, { data: { task_id: "task-5" } }))
        .mockResolvedValue(
          jsonResponse(200, {
            data: {
              results: [
                {
                  client: "node-c",
                  result: "Remote control is disabled.",
                  finished_at: "2026-12-29T00:00:00Z",
                  exit_code: -1,
                },
              ],
            },
          }),
        ),
    );
    await runKomariExecTask(["node-c"], "echo ok", { pollIntervalMs: 1, pollTimeoutMs: 1_000 });
    expect(Object.keys(getKomariExecAvailability().disabledClients)).toEqual(["node-c"]);
    clearExecDisabledClients();
    expect(getKomariExecAvailability().disabledClients).toEqual({});
  });

  it("does not mark anything when no node answers before the poll timeout", async () => {
    const silentFetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, { data: { task_id: "task-6" } }))
      .mockResolvedValue(jsonResponse(200, { data: { results: [] } }));
    vi.stubGlobal("fetch", silentFetch);

    const report = await runKomariExecTask(["node-a"], "echo ok", {
      pollIntervalMs: 1,
      pollTimeoutMs: 20,
    });
    expect(report.results.size).toBe(0);
    expect(report.disabledClients).toEqual([]);
    expect(getKomariExecAvailability().disabledClients).toEqual({});
  });

  it("keeps an existing disabled mark when a node replies Client offline!", async () => {
    expect(isExecOfflineResult({ result: "Client offline!", exitCode: -1 })).toBe(true);
    applyExecDisabledOutcomes(["node-a"], []);
    expect(isClientExecDisabled("node-a")).toBe(true);

    const offlineFetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, { data: { task_id: "task-off" } }))
      .mockResolvedValue(
        jsonResponse(200, {
          data: {
            results: [
              {
                client: "node-a",
                result: "Client offline!",
                finished_at: "2026-12-29T00:00:00Z",
                exit_code: -1,
              },
            ],
          },
        }),
      );
    vi.stubGlobal("fetch", offlineFetch);

    const report = await runKomariExecTask(["node-a"], "echo ok", {
      pollIntervalMs: 1,
      pollTimeoutMs: 1_000,
    });
    expect(report.disabledClients).toEqual([]);
    // 离线不能证明“没禁用”，原标记必须保留。
    expect(isClientExecDisabled("node-a")).toBe(true);
  });

  it("expires disabled marks after the 6h TTL and notifies subscribers", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-29T00:00:00Z"));
    const listener = vi.fn();
    const unsubscribe = subscribeKomariExecAvailability(listener);
    applyExecDisabledOutcomes(["node-a"], []);
    expect(isClientExecDisabled("node-a")).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);

    // 读取快照不应改写底层缓存：否则到期清理时检测不到差异，不会通知提示条刷新。
    expect(getKomariExecAvailability().disabledClients).toHaveProperty("node-a");
    vi.advanceTimersByTime(6 * 60 * 60 * 1000 + 100);
    expect(isClientExecDisabled("node-a")).toBe(false);
    expect(getKomariExecAvailability().disabledClients).toEqual({});
    expect(listener.mock.calls.length).toBeGreaterThanOrEqual(2);
    unsubscribe();
  });

  it("clears one client's disabled mark without touching the others", () => {
    applyExecDisabledOutcomes(["node-a", "node-b"], []);
    clearExecDisabledClient("node-a");
    expect(Object.keys(getKomariExecAvailability().disabledClients)).toEqual(["node-b"]);
    clearExecDisabledClients();
    expect(getKomariExecAvailability().disabledClients).toEqual({});
  });

  it("explains a non-JSON 403 from a reverse proxy / WAF instead of a bare status code", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      headers: new Headers({ "content-type": "text/html; charset=utf-8" }),
      json: async () => {
        throw new Error("not json");
      },
    } as unknown as Response);
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      runKomariExecTask(["node-a"], "curl -s http://1.1.1.1", { pollIntervalMs: 1 }),
    ).rejects.toThrow("WAF");
  });
});
