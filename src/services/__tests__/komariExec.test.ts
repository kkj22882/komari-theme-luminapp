import { afterEach, describe, expect, it, vi } from "vitest";
import { runKomariExecTask } from "@/services/komariExec";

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
});
