import { fetchWithTimeout } from "@/utils/abort";

type JsonRpcId = number | string;

interface JsonRpcRequest<TParams = unknown> {
  jsonrpc: "2.0";
  method: string;
  params?: TParams;
  id?: JsonRpcId;
}

type PendingRequest = {
  resolve: (value: unknown) => void;
  reject: (reason?: unknown) => void;
  timeout: number;
};

type RpcCallOptions = {
  timeout?: number;
  signal?: AbortSignal;
};

const DEFAULT_TIMEOUT_MS = 30_000;
const HEARTBEAT_INTERVAL_MS = 15_000;
const HEARTBEAT_TIMEOUT_MS = 10_000;
const RECONNECT_INTERVAL_MS = 3_000;
const MAX_RECONNECT_INTERVAL_MS = 30_000;

// 服务端 RPC 错误不可再用 HTTP 重试，否则可能重复处理请求。
// 注意:WS 超时(结果未知)也会自动用 HTTP 重放同一调用,因此本客户端只可用于幂等的只读方法。
export class RpcResponseError extends Error {
  constructor(
    message: string,
    public readonly code?: number,
  ) {
    super(message);
    this.name = "RpcResponseError";
  }
}

function isJsonRpcObject(payload: unknown): payload is Record<string, unknown> {
  return payload !== null && typeof payload === "object" && !Array.isArray(payload);
}

function toRpcResponseError(error: unknown): RpcResponseError {
  if (isJsonRpcObject(error)) {
    const code = typeof error.code === "number" ? error.code : undefined;
    const message =
      typeof error.message === "string" && error.message
        ? error.message
        : `RPC Error ${code ?? "unknown"}`;
    return new RpcResponseError(message, code);
  }
  const message =
    typeof error === "string" && error.trim() ? error : "RPC Error unknown";
  return new RpcResponseError(message);
}

export class RPC2Client {
  private ws: WebSocket | null = null;
  private requestId = 0;
  private pending = new Map<JsonRpcId, PendingRequest>();
  private reconnectAttempts = 0;
  private connectPromise: Promise<void> | null = null;
  private reconnectTimer: number | null = null;
  private heartbeatTimer: number | null = null;
  private closed = false;
  private state: "disconnected" | "connecting" | "connected" | "reconnecting" | "error" =
    "disconnected";

  constructor(private readonly baseUrl = "/api/rpc2") {
    this.autoConnect();
  }

  async call<TParams = Record<string, unknown>, TResult = unknown>(
    method: string,
    params?: TParams,
    options: RpcCallOptions = {},
  ): Promise<TResult> {
    // 超时是整次 RPC 调用的预算：WS 超时后 HTTP 回放只拿剩余时间，不能重新计时。
    const deadline = Date.now() + (options.timeout ?? DEFAULT_TIMEOUT_MS);
    const withRemainingTimeout = (): RpcCallOptions => {
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw new DOMException("RPC2 request timed out", "TimeoutError");
      }
      return { ...options, timeout: remaining };
    };

    if (this.state === "disconnected") {
      this.autoConnect();
    }

    if (this.state === "connected") {
      const webSocketOptions = withRemainingTimeout();
      try {
        return await this.callViaWebSocket<TParams, TResult>(
          method,
          params,
          webSocketOptions,
        );
      } catch (error) {
        // 服务端已拒绝的 RPC 不能再用 HTTP 重试。
        if (error instanceof RpcResponseError) throw error;
        if (options.signal?.aborted) throw error;
        let httpOptions: RpcCallOptions;
        try {
          httpOptions = withRemainingTimeout();
        } catch {
          throw error;
        }
        return await this.callViaHttp<TParams, TResult>(method, params, httpOptions);
      }
    }

    return await this.callViaHttp<TParams, TResult>(
      method,
      params,
      withRemainingTimeout(),
    );
  }

  private autoConnect() {
    if (this.closed) return;
    void this.connect().catch(() => {
      // socket 不可用时仍可走 HTTP 兜底。
    });
  }

  close() {
    this.closed = true;
    this.stopHeartbeat();
    if (this.reconnectTimer != null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.rejectPendingRequests(new Error("RPC2 client closed"));
    if (this.ws) {
      this.ws.onclose = null;
      try {
        this.ws.close();
      } catch {}
      this.ws = null;
    }
    this.state = "disconnected";
  }

  private async connect(): Promise<void> {
    if (this.state === "connected") return;
    if (this.connectPromise) return this.connectPromise;

    if (this.reconnectTimer != null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    this.state = this.state === "reconnecting" ? "reconnecting" : "connecting";
    this.connectPromise = new Promise<void>((resolve, reject) => {
      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const url = `${protocol}//${window.location.host}${this.baseUrl}`;
      const ws = new WebSocket(url);
      this.ws = ws;

      const timeout = window.setTimeout(() => {
        cleanup();
        this.state = "error";
        try {
          ws.close();
        } catch {}
        reject(new Error("RPC2 WebSocket connection timed out"));
      }, 10_000);

      const cleanup = () => {
        window.clearTimeout(timeout);
        ws.removeEventListener("open", handleOpen);
        ws.removeEventListener("error", handleError);
        ws.removeEventListener("close", handleConnectClose);
      };

      const handleOpen = () => {
        cleanup();
        if (this.closed) {
          this.state = "disconnected";
          try {
            ws.close();
          } catch {}
          reject(new Error("RPC2 client closed during connect"));
          return;
        }
        this.state = "connected";
        this.reconnectAttempts = 0;
        this.startHeartbeat();
        resolve();
      };

      const handleError = () => {
        cleanup();
        this.state = "error";
        this.scheduleReconnect();
        reject(new Error("RPC2 WebSocket connection failed"));
      };

      // 握手关闭可能没有 error 事件，需立即结算 promise 以允许重连。
      const handleConnectClose = () => {
        cleanup();
        this.state = "error";
        reject(new Error("RPC2 WebSocket closed during connect"));
      };

      ws.addEventListener("open", handleOpen, { once: true });
      ws.addEventListener("error", handleError, { once: true });
      ws.addEventListener("close", handleConnectClose, { once: true });
      this.attachSocketHandlers(ws);
    }).finally(() => {
      this.connectPromise = null;
    });

    return this.connectPromise;
  }

  private attachSocketHandlers(ws: WebSocket) {
    ws.onmessage = (event) => {
      if (this.ws !== ws) return;
      try {
        const payload: unknown = JSON.parse(String(event.data));
        this.handleMessage(payload);
      } catch {
        // 忽略传输层的非法帧。
      }
    };

    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.stopHeartbeat();
      this.ws = null;
      this.rejectPendingRequests(new Error("RPC2 WebSocket disconnected"));
      if (this.closed) {
        this.state = "disconnected";
        return;
      }
      if (this.reconnectTimer != null) {
        this.state = "reconnecting";
        return;
      }
      this.scheduleReconnect();
    };

    // 握手后的传输错误由 close 事件统一处理。
  }

  private handleMessage(payload: unknown) {
    if (!isJsonRpcObject(payload)) return;
    const id = payload.id;
    if (typeof id !== "number" && typeof id !== "string") return;

    const pending = this.pending.get(id);
    if (!pending) return;

    this.pending.delete(id);
    window.clearTimeout(pending.timeout);

    if (payload.error != null) {
      pending.reject(toRpcResponseError(payload.error));
      return;
    }

    pending.resolve(payload.result);
  }

  private async callViaWebSocket<TParams, TResult>(
    method: string,
    params?: TParams,
    options: RpcCallOptions = {},
  ): Promise<TResult> {
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      throw new Error("RPC2 WebSocket is not connected");
    }

    const { signal } = options;
    if (signal?.aborted) {
      throw signal.reason ?? new DOMException("Aborted", "AbortError");
    }

    const id = ++this.requestId;
    const timeoutMs = options.timeout ?? DEFAULT_TIMEOUT_MS;
    const request: JsonRpcRequest<TParams> = {
      jsonrpc: "2.0",
      method,
      params,
      id,
    };

    return await new Promise<TResult>((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        cleanup();
        this.pending.delete(id);
        const error = new Error(`RPC2 request timed out: ${method}`);
        reject(error);
        // 超时可能来自半开连接；不能继续把这条 socket 当作 connected。
        // dropSocket 会拒绝其余在飞请求并安排退避重连，本次调用由上层回退 HTTP。
        this.dropSocket(ws, error);
      }, timeoutMs);

      const onAbort = () => {
        cleanup();
        this.pending.delete(id);
        reject(signal?.reason ?? new DOMException("Aborted", "AbortError"));
      };

      const cleanup = () => {
        window.clearTimeout(timeout);
        signal?.removeEventListener("abort", onAbort);
      };

      signal?.addEventListener("abort", onAbort, { once: true });

      this.pending.set(id, {
        resolve: (value) => {
          cleanup();
          resolve(value as TResult);
        },
        reject: (reason) => {
          cleanup();
          reject(reason);
        },
        timeout,
      });

      try {
        ws.send(JSON.stringify(request));
      } catch (error) {
        cleanup();
        this.pending.delete(id);
        reject(error);
        this.dropSocket(
          ws,
          error instanceof Error ? error : new Error("RPC2 WebSocket send failed"),
        );
      }
    });
  }

  private async callViaHttp<TParams, TResult>(
    method: string,
    params?: TParams,
    options: RpcCallOptions = {},
  ): Promise<TResult> {
    const id = ++this.requestId;
    const timeoutMs = options.timeout ?? DEFAULT_TIMEOUT_MS;
    const payload = await fetchWithTimeout(
      this.baseUrl,
      {
        method: "POST",
        credentials: "include",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id,
          method,
          params,
        } satisfies JsonRpcRequest<TParams>),
      },
      timeoutMs,
      options.signal,
      async (response) => {
        if (!response.ok) {
          throw new Error(`Request ${this.baseUrl} failed: ${response.status}`);
        }

        const parsed: unknown = await response.json();
        if (!isJsonRpcObject(parsed)) {
          throw new Error("Invalid RPC2 response payload");
        }
        if (parsed.error != null) {
          throw toRpcResponseError(parsed.error);
        }

        return parsed.result as TResult;
      },
    );
    return payload;
  }

  private startHeartbeat() {
    this.stopHeartbeat();
    this.heartbeatTimer = window.setInterval(() => {
      const ws = this.ws;
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      // rpc.ping 是标准请求（带 id 并等待 result），真正的回包才证明连接可用。
      // 超时由 callViaWebSocket 的 dropSocket 关闭半开连接并触发重连。
      void this.callViaWebSocket(
        "rpc.ping",
        { timestamp: Date.now() },
        { timeout: HEARTBEAT_TIMEOUT_MS },
      ).catch((error: unknown) => {
        // 服务端明确返回 RPC 错误说明传输层仍存活，不因 ping 方法不支持而断线重连。
        if (error instanceof RpcResponseError) return;
        if (this.ws === ws) {
          this.dropSocket(
            ws,
            error instanceof Error ? error : new Error("RPC2 heartbeat failed"),
          );
        }
      });
    }, HEARTBEAT_INTERVAL_MS);
  }

  private stopHeartbeat() {
    if (this.heartbeatTimer) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  /**
   * 主动丢弃不可用的连接：清除心跳、拒绝在飞请求并安排退避重连。
   * 用于超时/发送失败的半开连接；正常 close 事件仍走 onclose 路径。
   */
  private dropSocket(ws: WebSocket, error: Error) {
    if (this.ws !== ws) return;
    this.stopHeartbeat();
    this.ws = null;
    ws.onmessage = null;
    ws.onclose = null;
    try {
      ws.close();
    } catch {}
    this.rejectPendingRequests(error);
    if (this.closed) {
      this.state = "disconnected";
      return;
    }
    this.scheduleReconnect();
  }

  private scheduleReconnect() {
    if (this.closed || this.reconnectTimer) return;

    // 指数退避并持续重试，连接成功后归零。
    this.state = "reconnecting";
    const delay = Math.min(
      RECONNECT_INTERVAL_MS * 2 ** this.reconnectAttempts,
      MAX_RECONNECT_INTERVAL_MS,
    );
    this.reconnectAttempts += 1;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.autoConnect();
    }, delay);
  }

  private rejectPendingRequests(error: Error) {
    for (const [id, pending] of this.pending) {
      window.clearTimeout(pending.timeout);
      pending.reject(error);
      this.pending.delete(id);
    }
  }
}

let rpc2Client: RPC2Client | null = null;

export function getRpc2Client() {
  if (!rpc2Client) {
    rpc2Client = new RPC2Client();
  }
  return rpc2Client;
}

function disposeRpc2Client() {
  if (rpc2Client) {
    rpc2Client.close();
    rpc2Client = null;
  }
}

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    disposeRpc2Client();
  });
}
