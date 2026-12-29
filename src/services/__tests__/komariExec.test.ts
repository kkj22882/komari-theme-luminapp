import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  __resetKomariExecBlockForTests,
  getKomariExecBlock,
  KomariExecBlockedError,
  runKomariExecTask,
} from "@/services/komariExec";

beforeEach(() => {
  __resetKomariExecBlockForTests();
});

afterEach(() => {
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

  it("marks remote exec unavailable when the dispatch endpoint is missing", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse(404, { message: "not found" }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      runKomariExecTask(["node-a"], "echo ok", { pollIntervalMs: 1, pollTimeoutMs: 1_000 }),
    ).rejects.toBeInstanceOf(KomariExecBlockedError);
    expect(getKomariExecBlock()?.reason).toContain("不支持");
  });

  it("marks unavailable after an all-timeout batch and clears after any completed row", async () => {
    const allTimeoutFetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(200, { data: { task_id: "task-3" } }))
      .mockResolvedValue(jsonResponse(200, { data: { results: [] } }));
    vi.stubGlobal("fetch", allTimeoutFetch);

    const report = await runKomariExecTask(["node-a"], "echo ok", {
      pollIntervalMs: 1,
      pollTimeoutMs: 20,
    });
    expect(report.results.size).toBe(0);
    expect(getKomariExecBlock()?.reason).toContain("--disable-web-ssh");
    expect(getKomariExecBlock()?.reason).toContain("未返回远程执行结果");

    const successFetch = vi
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
    vi.stubGlobal("fetch", successFetch);

    const okReport = await runKomariExecTask(["node-a"], "echo ok", {
      pollIntervalMs: 1,
      pollTimeoutMs: 1_000,
    });
    expect(okReport.results.get("node-a")?.result).toBe("ok");
    expect(getKomariExecBlock()).toBeNull();
  });
});
