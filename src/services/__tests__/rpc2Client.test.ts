import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RPC2Client, RpcResponseError } from "@/services/rpc2Client";

class FakeWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  static instances: FakeWebSocket[] = [];

  readyState = FakeWebSocket.CONNECTING;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  sent: string[] = [];

  private listeners = new Map<string, Set<(event?: unknown) => void>>();

  constructor(public readonly url: string) {
    FakeWebSocket.instances.push(this);
  }

  addEventListener(type: string, listener: (event?: unknown) => void) {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(type: string, listener: (event?: unknown) => void) {
    this.listeners.get(type)?.delete(listener);
  }

  send(data: string) {
    this.sent.push(data);
  }

  close() {
    this.readyState = FakeWebSocket.CLOSED;
  }

  emitOpen() {
    this.readyState = FakeWebSocket.OPEN;
    for (const listener of [...(this.listeners.get("open") ?? [])]) listener();
  }

  emitError() {
    for (const listener of [...(this.listeners.get("error") ?? [])]) listener();
  }

  emitClose() {
    this.readyState = FakeWebSocket.CLOSED;
    for (const listener of [...(this.listeners.get("close") ?? [])]) listener();
    this.onclose?.();
  }

  emitMessage(payload: unknown) {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }
}

describe("Rpc2Client", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeWebSocket.instances = [];
    vi.stubGlobal("window", {
      location: { protocol: "https:", host: "panel.example.com" },
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
      setInterval: globalThis.setInterval.bind(globalThis),
      clearInterval: globalThis.clearInterval.bind(globalThis),
    });
    vi.stubGlobal("WebSocket", FakeWebSocket);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("keeps exponential backoff when handshake emits error followed by close", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ jsonrpc: "2.0", result: { ok: true }, id: 1 }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const client = new RPC2Client("/api/rpc2");
    expect(FakeWebSocket.instances).toHaveLength(1);

    const firstSocket = FakeWebSocket.instances[0]!;
    firstSocket.emitError();
    firstSocket.emitClose();

    // 退避期间发起 RPC 应走 HTTP 兜底，不得把状态当成 disconnected 立即再建一条 WS。
    const result = await client.call("common:getNodes");
    expect(result).toEqual({ ok: true });
    expect(FakeWebSocket.instances).toHaveLength(1);

    // 到达退避窗口后才触发下一次重连。
    await vi.advanceTimersByTimeAsync(5_000);
    expect(FakeWebSocket.instances).toHaveLength(2);

    client.close();
  });

  it("handles malformed or null-error frames over WebSocket and HTTP without throwing TypeError", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => null,
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ jsonrpc: "2.0", result: { ok: 1 }, error: null, id: 1 }),
      });
    vi.stubGlobal("fetch", fetchMock);

    const client = new RPC2Client("/api/rpc2");
    const socket = FakeWebSocket.instances[0]!;
    socket.emitOpen();

    // 1. WS 收到 null / 原始值帧不会崩，且后续合法响应仍可正常结算。
    const wsCall = client.call<undefined, { ok: number }>("common:getNodes");
    const sent = JSON.parse(socket.sent[0]!) as { id: number };
    socket.emitMessage(null);
    socket.emitMessage("bad-frame");
    socket.emitMessage({ jsonrpc: "2.0", id: sent.id, error: null, result: { ok: 42 } });
    await expect(wsCall).resolves.toEqual({ ok: 42 });

    // 2. WS 收到非对象 error 时正确按 RpcResponseError 拒绝，不抛 TypeError。
    const wsErrCall = client.call("common:bad");
    const sent2 = JSON.parse(socket.sent[1]!) as { id: number };
    socket.emitMessage({ jsonrpc: "2.0", id: sent2.id, error: "boom" });
    await expect(wsErrCall).rejects.toBeInstanceOf(RpcResponseError);

    // 3. HTTP 收到 null 响应时抛出明确错误而非 TypeError("Cannot use 'in' operator")。
    socket.emitClose();
    await expect(client.call("common:nullHttp")).rejects.toThrow("Invalid RPC2 response payload");

    // 4. HTTP 收到 { result, error: null } 时视为成功而非误判为错误并崩掉。
    await expect(client.call("common:nullErrorHttp")).resolves.toEqual({ ok: 1 });

    client.close();
  });

  it("drops a half-open WebSocket after a request timeout and falls back to HTTP", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ jsonrpc: "2.0", id: 2, result: { viaHttp: true } }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const client = new RPC2Client("/api/rpc2");
    const socket = FakeWebSocket.instances[0]!;
    socket.emitOpen();

    const pending = client.call("common:getNodes", undefined, { timeout: 1_000 });
    const assertion = expect(pending).rejects.toThrow("RPC2 request timed out");
    await vi.advanceTimersByTimeAsync(1_000);
    await assertion;
    expect(socket.readyState).toBe(FakeWebSocket.CLOSED);

    // 重连退避期间新请求立即走 HTTP，不再继续等坏掉的 WS 超时。
    await expect(
      client.call("common:getNodes", undefined, { timeout: 1_000 }),
    ).resolves.toEqual({ viaHttp: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(3_000);
    expect(FakeWebSocket.instances).toHaveLength(2);
    client.close();
  });

  it("treats a heartbeat without a pong as a dead connection", async () => {
    const client = new RPC2Client("/api/rpc2");
    const socket = FakeWebSocket.instances[0]!;
    socket.emitOpen();

    await vi.advanceTimersByTimeAsync(15_000);
    expect(
      socket.sent.some((frame) => {
        const parsed = JSON.parse(frame) as { method?: string; id?: number };
        return parsed.method === "rpc.ping" && typeof parsed.id === "number";
      }),
    ).toBe(true);
    expect(socket.readyState).toBe(FakeWebSocket.OPEN);

    await vi.advanceTimersByTimeAsync(10_000);
    expect(socket.readyState).toBe(FakeWebSocket.CLOSED);
    client.close();
  });
});
