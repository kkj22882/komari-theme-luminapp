import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildNativeUnlockProbeCommand,
  getUnlockTestSnapshot,
  parseNativeUnlockOutput,
  runNativeUnlockProbe,
  triggerUnlockTestProbe,
  UnlockProbeTwoFactorError,
  UnlockTestUnavailableError,
} from "@/services/unlockTest";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("unlock test plugin snapshot", () => {
  it("normalizes the plugin snapshot into node records", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        status: "success",
        data: {
          updatedAt: "2026-11-24T10:00:00Z",
          activeTask: null,
          nodes: {
            "uuid-a": {
              uuid: "uuid-a",
              name: "Tokyo",
              hidden: false,
              updatedAt: "2026-11-24T10:00:00Z",
              error: null,
              services: [
                {
                  id: "netflix",
                  name: "Netflix",
                  displayName: "Netflix",
                  region: "JP",
                  unlocked: true,
                },
                {
                  id: "disney",
                  name: "Disney+",
                  displayName: "Disney+",
                  region: "JP",
                  unlocked: false,
                },
              ],
            },
          },
        },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const snapshot = await getUnlockTestSnapshot();
    expect(snapshot?.updatedAt).toBe("2026-11-24T10:00:00Z");
    expect(snapshot?.nodes["uuid-a"].services).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/plugin/unlock-test/snapshot",
      expect.objectContaining({ credentials: "include" }),
    );
  });

  it("returns null silently on 404 or SPA HTML fallback when plugin is absent", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ message: "not found" }, 404)));
    await expect(getUnlockTestSnapshot()).resolves.toBeNull();

    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response("<!doctype html><html></html>", {
            status: 200,
            headers: { "Content-Type": "text/html; charset=utf-8" },
          }),
      ),
    );
    await expect(getUnlockTestSnapshot()).resolves.toBeNull();
  });

  it("throws on backend 5xx errors", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ status: "error" }, 503)));
    await expect(getUnlockTestSnapshot()).rejects.toThrow("HTTP 503");
  });

  it("triggers external plugin probe and surfaces absence", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ status: "success", message: "queued" }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(triggerUnlockTestProbe(undefined)).resolves.toBe("queued");

    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({}, 404)));
    await expect(triggerUnlockTestProbe(["uuid-a"])).rejects.toBeInstanceOf(
      UnlockTestUnavailableError,
    );
  });
});

describe("native Komari remote unlock probe", () => {
  it("builds a POSIX sh probe script and parses structured stdout", () => {
    const cmd = buildNativeUnlockProbeCommand(["yt", "nf", "dp", "gpt", "tt", "pv"]);
    expect(cmd).toContain("LUMINA_UNLOCK_V1:");
    expect(cmd).toContain("for p in yt nf dp gpt tt pv");
    // YouTube 送中检测需识别 www.google.cn，Netflix 区分非自制(81280792/70143836)与仅自制(80018499)，且禁止内嵌单引号与 [[
    expect(cmd.slice(7, -1)).not.toContain("'");
    expect(cmd).not.toContain("[[");
    expect(cmd).toContain("www.google.cn");
    expect(cmd).toContain("not available in your country");
    expect(cmd).toContain("title/70143836");
    expect(cmd).toContain("s=orig");
    expect(cmd).toContain("--connect-timeout 6");
    expect(cmd).toContain("--max-time 12");
    expect(cmd).toContain("sleep 1");

    const parsed = parseNativeUnlockOutput(
      "some noise\nLUMINA_UNLOCK_V1:yt=ok:US;nf=orig:JP;dp=no:;gpt=ok:US;tt=ok:JP;pv=ok:US\n",
      1764050000 * 1000,
    );
    expect(parsed.status).toBe("ok");
    expect(parsed.tag).toBe("unlock:yt=US,~nf=JP,!dp,gpt=US,tt=JP,pv=US@1764050000");
    expect(parsed.entries.find((item) => item.id === "nf")).toMatchObject({
      status: "originals",
      region: "JP",
    });

    const ytCnParsed = parseNativeUnlockOutput(
      "LUMINA_UNLOCK_V1:yt=no:CN;nf=ok:US;dp=no:;gpt=ok:US;tt=ok:US;pv=ok:US\n",
      1764050000 * 1000,
    );
    expect(ytCnParsed.status).toBe("ok");
    expect(ytCnParsed.tag).toBe("unlock:!yt=CN,nf=US,!dp,gpt=US,tt=US,pv=US@1764050000");
    expect(ytCnParsed.entries.find((item) => item.id === "yt")).toMatchObject({
      status: "blocked",
      region: "CN",
    });

    const dualParsed = parseNativeUnlockOutput(
      [
        "LUMINA_UNLOCK_V1:V4:yt=no:CN;nf=ok:US;dp=no:;gpt=ok:US;gm=no:CHN",
        "LUMINA_UNLOCK_V1:V6:yt=ok:US;nf=no:;dp=no:;gpt=ok:US;gm=ok:USA",
        "LUMINA_UNLOCK_V1:DONE",
      ].join("\n"),
      1764050000 * 1000,
    );
    expect(dualParsed.status).toBe("ok");
    expect(dualParsed.tag).toBe(
      "unlock:v4:!yt=CN,nf=US,!dp,gpt=US,!gm=CN|v6:yt=US,!nf,!dp,gpt=US,gm=US@1764050000",
    );
    expect(dualParsed.v4?.find((item) => item.id === "yt")?.status).toBe("blocked");
    expect(dualParsed.v6?.find((item) => item.id === "yt")?.status).toBe("unlocked");
    expect(dualParsed.v4?.find((item) => item.id === "gm")).toMatchObject({
      status: "blocked",
      region: "CN",
    });
    expect(dualParsed.v6?.find((item) => item.id === "gm")).toMatchObject({
      status: "unlocked",
      region: "US",
    });

    expect(parseNativeUnlockOutput("LUMINA_UNLOCK_ERR:no-curl\n").status).toBe("no-curl");
    expect(parseNativeUnlockOutput("unrelated output").status).toBe("invalid");
  });

  it("executes native probe via /api/admin/task/exec and polls /result", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/admin/task/exec") {
        const headers = init?.headers as Record<string, string>;
        expect(headers["X-2FA-Code"]).toBe("123456");
        return jsonResponse({ status: "success", data: { task_id: "task-99" } });
      }
      if (url === "/api/admin/task/task-99/result") {
        return jsonResponse({
          status: "success",
          data: [
            {
              client: "uuid-a",
              exit_code: 0,
              finished_at: "2026-11-25T10:00:00Z",
              result: "LUMINA_UNLOCK_V1:yt=ok:JP;nf=ok:JP;dp=ok:JP;gpt=ok:JP;tt=ok:JP;pv=ok:JP\n",
            },
            {
              client: "uuid-b",
              exit_code: 0,
              finished_at: "2026-11-25T10:00:01Z",
              result: "LUMINA_UNLOCK_ERR:no-curl\n",
            },
          ],
        });
      }
      return jsonResponse({}, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    const report = await runNativeUnlockProbe(["uuid-a", "uuid-b"], {
      twoFactorCode: "123456",
      pollIntervalMs: 1,
      pollTimeoutMs: 500,
    });

    expect(report.taskId).toBe("task-99");
    expect(report.updatedResults["uuid-a"]).toMatch(/^unlock:yt=JP,nf=JP,dp=JP,gpt=JP,tt=JP,pv=JP@/);
    expect(report.updatedResults["uuid-b"]).toBeUndefined();
    expect(report.outcomes.find((item) => item.uuid === "uuid-b")?.status).toBe("no-curl");
  });

  it("raises UnlockProbeTwoFactorError when backend requires 2FA", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ status: "error", message: "2FA code required" }, 403)),
    );

    await expect(runNativeUnlockProbe(["uuid-a"])).rejects.toBeInstanceOf(
      UnlockProbeTwoFactorError,
    );
  });
});
