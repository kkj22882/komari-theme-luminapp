/**
 * Komari 原生远程任务执行共用封装（管理员接口）：
 * - `POST /api/admin/task/exec` 下发命令到目标节点列表（可选 `X-2FA-Code`）
 * - `GET  /api/admin/task/:task_id/result`（兼容回退 `GET /api/admin/task/:task_id`）轮询各节点执行输出
 *
 * 供「IP 解锁原生检测」与「三网回程原生检测」共同复用，零第三方插件依赖。
 */
import { fetchWithTimeout } from "@/utils/abort";

const EXEC_DISPATCH_TIMEOUT_MS = 45_000;
const EXEC_POLL_REQUEST_TIMEOUT_MS = 15_000;
const DEFAULT_POLL_INTERVAL_MS = 2_000;
const DEFAULT_POLL_TIMEOUT_MS = 55_000;

export class KomariExecTwoFactorError extends Error {
  constructor(
    message = "Komari 远程执行接口需要两步验证（2FA），请输入 6 位动态验证码后重试",
  ) {
    super(message);
    this.name = "KomariExecTwoFactorError";
  }
}

/* -------------------------------------------------------------------------- */
/* 远程执行不可用状态（节点 agent --disable-web-ssh / 服务端不支持 exec）        */
/* -------------------------------------------------------------------------- */

const EXEC_BLOCK_STORAGE_KEY = "luminapp:exec-blocked:v1";
/** 不可用状态 6 小时后自动过期，避免节点恢复后永久停在“不可用”。 */
const EXEC_BLOCK_TTL_MS = 6 * 60 * 60 * 1000;

export interface KomariExecBlockState {
  reason: string;
  at: number;
}

/** 远程执行被服务端拒绝/不支持时抛出，便于调用方与 2FA、登录失效区分。 */
export class KomariExecBlockedError extends Error {
  constructor(message = "节点未启用远程执行（或服务端不支持远程执行接口）") {
    super(message);
    this.name = "KomariExecBlockedError";
  }
}

let execBlockCache: KomariExecBlockState | null | undefined;
const execBlockListeners = new Set<() => void>();

function getLocalStorageSafe(): Storage | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

function readPersistedExecBlock(): KomariExecBlockState | null {
  const storage = getLocalStorageSafe();
  if (!storage) return null;
  try {
    const raw = storage.getItem(EXEC_BLOCK_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    const reason = toText(parsed.reason);
    const at = typeof parsed.at === "number" && Number.isFinite(parsed.at) ? parsed.at : 0;
    if (!reason || at <= 0) return null;
    if (Date.now() - at > EXEC_BLOCK_TTL_MS) {
      storage.removeItem(EXEC_BLOCK_STORAGE_KEY);
      return null;
    }
    return { reason, at };
  } catch {
    return null;
  }
}

function notifyExecBlockChange(): void {
  for (const listener of execBlockListeners) listener();
}

/** 当前是否被标记为“远程执行不可用”；过期状态会被自动清除（不触发订阅通知）。 */
export function getKomariExecBlock(): KomariExecBlockState | null {
  if (execBlockCache === undefined) {
    execBlockCache = readPersistedExecBlock();
  } else if (execBlockCache && Date.now() - execBlockCache.at > EXEC_BLOCK_TTL_MS) {
    execBlockCache = null;
    try {
      getLocalStorageSafe()?.removeItem(EXEC_BLOCK_STORAGE_KEY);
    } catch {
      // 忽略存储不可用
    }
  }
  return execBlockCache ?? null;
}

/** 订阅不可用状态变化（供 useSyncExternalStore 使用）。 */
export function subscribeKomariExecBlock(listener: () => void): () => void {
  execBlockListeners.add(listener);
  return () => {
    execBlockListeners.delete(listener);
  };
}

/** 标记远程执行不可用，并在本地持久化原因；下一次成功返回结果或 6 小时后自动清除。 */
export function markKomariExecBlocked(reason: string): void {
  const next: KomariExecBlockState = {
    reason: toText(reason) || "节点未响应远程执行",
    at: Date.now(),
  };
  execBlockCache = next;
  try {
    getLocalStorageSafe()?.setItem(EXEC_BLOCK_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // 存储写满或被禁用时仅保存在内存中
  }
  notifyExecBlockChange();
}

/** 清除不可用状态（管理员手动重试或探测成功时调用）。 */
export function clearKomariExecBlock(): void {
  execBlockCache = null;
  try {
    getLocalStorageSafe()?.removeItem(EXEC_BLOCK_STORAGE_KEY);
  } catch {
    // 忽略
  }
  notifyExecBlockChange();
}

/** 仅测试使用：重置内存缓存与订阅者。 */
export function __resetKomariExecBlockForTests(): void {
  execBlockCache = undefined;
  execBlockListeners.clear();
}

export interface KomariExecResultRow {
  client: string;
  result: string;
  finishedAt: string | null;
  exitCode: number | null;
}

export interface KomariExecTaskReport {
  taskId: string;
  results: Map<string, KomariExecResultRow>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function toText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function isJsonContentType(response: Response): boolean {
  const contentType = response.headers.get("content-type") ?? "";
  return contentType.toLowerCase().includes("application/json");
}

function isAbortLikeError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const name = "name" in error ? String(error.name) : "";
  const message = "message" in error ? String(error.message).toLowerCase() : "";
  return (
    name === "AbortError" ||
    name === "TimeoutError" ||
    message.includes("signal is aborted") ||
    message.includes("aborted")
  );
}

function isTwoFactorError(status: number, message: string): boolean {
  const lower = message.toLowerCase();
  if (
    lower.includes("2fa") ||
    lower.includes("two-factor") ||
    lower.includes("two factor") ||
    lower.includes("totp") ||
    lower.includes("两步验证") ||
    lower.includes("二次验证")
  ) {
    return true;
  }
  return status === 403 && lower.includes("code");
}

function extractTaskId(payload: unknown): string {
  if (!isRecord(payload)) return "";
  const data = isRecord(payload.data) ? payload.data : payload;
  return toText(data.task_id) || toText(data.taskId) || toText(data.id);
}

function parseTaskResultRows(payload: unknown): KomariExecResultRow[] {
  if (!isRecord(payload)) return [];
  const data = payload.data;
  const list = Array.isArray(data)
    ? data
    : isRecord(data) && Array.isArray(data.results)
      ? data.results
      : Array.isArray(payload.results)
        ? payload.results
        : [];

  const rows: KomariExecResultRow[] = [];
  for (const item of list) {
    if (!isRecord(item)) continue;
    const client =
      toText(item.client) || toText(item.client_uuid) || toText(item.uuid);
    if (!client) continue;
    const result = typeof item.result === "string" ? item.result : "";
    const finishedAt = toText(item.finished_at) || toText(item.finishedAt) || null;
    const exitCode =
      typeof item.exit_code === "number"
        ? item.exit_code
        : typeof item.exitCode === "number"
          ? item.exitCode
          : null;
    rows.push({ client, result, finishedAt, exitCode });
  }
  return rows;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * 提交 Komari 原生远程执行任务并轮询所有目标节点的结果。
 */
export async function runKomariExecTask(
  clients: string[],
  command: string,
  options?: {
    twoFactorCode?: string;
    signal?: AbortSignal;
    pollIntervalMs?: number;
    pollTimeoutMs?: number;
    isRowComplete?: (row: KomariExecResultRow) => boolean;
    onProgress?: (finished: number, total: number) => void;
  },
): Promise<KomariExecTaskReport> {
  const uniqueClients = [...new Set(clients.map((c) => c.trim()).filter(Boolean))];
  if (uniqueClients.length === 0) {
    throw new Error("没有可检测的节点");
  }

  const headers: Record<string, string> = {
    Accept: "application/json",
    "Content-Type": "application/json",
  };
  const code = options?.twoFactorCode?.trim();
  if (code) {
    headers["X-2FA-Code"] = code;
  }

  let execStatus = 0;
  let execOk = false;
  let execBody: unknown = null;
  try {
    await fetchWithTimeout(
      "/api/admin/task/exec",
      {
        method: "POST",
        credentials: "include",
        headers,
        body: JSON.stringify({ command, clients: uniqueClients }),
      },
      EXEC_DISPATCH_TIMEOUT_MS,
      options?.signal,
      async (response) => {
        execStatus = response.status;
        execOk = response.ok;
        execBody = await response.json().catch(() => null);
      },
    );
  } catch (cause) {
    if (options?.signal?.aborted) throw cause;
    if (isAbortLikeError(cause)) {
      throw new Error(
        `下发远程检测任务超时（POST /api/admin/task/exec 超过 ${Math.round(EXEC_DISPATCH_TIMEOUT_MS / 1000)} 秒未响应），请检查 Komari 后端或反向代理状态`,
      );
    }
    throw cause;
  }

  const execMessage =
    isRecord(execBody) && typeof execBody.message === "string"
      ? execBody.message.trim()
      : "";

  if (!execOk) {
    if (isTwoFactorError(execStatus, execMessage)) {
      throw new KomariExecTwoFactorError(execMessage || undefined);
    }
    if (execStatus === 401) {
      throw new Error("未登录管理员或登录已过期，请重新登录后再检测");
    }
    if (execStatus === 404 || execStatus === 405) {
      const message = "当前 Komari 服务端不支持 /api/admin/task/exec 远程执行接口";
      markKomariExecBlocked(message);
      throw new KomariExecBlockedError(message);
    }
    throw new Error(
      execMessage || `Komari 远程检测任务提交失败（HTTP ${execStatus}）`,
    );
  }

  const taskId = extractTaskId(execBody);
  if (!taskId) {
    throw new Error("Komari 远程执行未返回有效的 task_id");
  }

  const pollIntervalMs = options?.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
  const pollTimeoutMs = options?.pollTimeoutMs ?? DEFAULT_POLL_TIMEOUT_MS;
  const deadline = Date.now() + pollTimeoutMs;

  const finishedMap = new Map<string, KomariExecResultRow>();
  const encodedId = encodeURIComponent(taskId);
  // 优先查询 /result，若后端返回 404/HTML 则自动切换为 /api/admin/task/:task_id。
  let pollPath = `/api/admin/task/${encodedId}/result`;
  let switchedToFallbackPath = false;
  let transientFailures = 0;

  options?.onProgress?.(0, uniqueClients.length);

  while (Date.now() <= deadline) {
    await sleep(pollIntervalMs, options?.signal);

    let pollStatus = 0;
    let pollOk = false;
    let pollJson = false;
    let pollBody: unknown = null;
    try {
      await fetchWithTimeout(
        pollPath,
        {
          method: "GET",
          credentials: "include",
          headers: { Accept: "application/json" },
        },
        EXEC_POLL_REQUEST_TIMEOUT_MS,
        options?.signal,
        async (response) => {
          pollStatus = response.status;
          pollOk = response.ok;
          pollJson = isJsonContentType(response);
          if (pollJson) {
            pollBody = await response.json().catch(() => null);
          }
        },
      );
    } catch (cause) {
      if (options?.signal?.aborted) throw cause;
      // 轮询超时或网络抖动有限重试，连续失败后抛错，避免把网络故障误报成节点离线。
      transientFailures += 1;
      if (transientFailures >= 3) {
        throw new Error(
          `远程检测结果轮询连续失败：${cause instanceof Error ? cause.message : String(cause)}`,
        );
      }
      continue;
    }

    if (
      !switchedToFallbackPath &&
      (pollStatus === 404 || (pollOk && !pollJson))
    ) {
      switchedToFallbackPath = true;
      pollPath = `/api/admin/task/${encodedId}`;
      continue;
    }

    const pollMessage =
      isRecord(pollBody) && typeof pollBody.message === "string"
        ? pollBody.message.trim()
        : "";
    if (!pollOk) {
      if (pollStatus === 401 || pollStatus === 403) {
        throw new Error(
          pollMessage || "登录状态已失效或无权查看远程任务，请重新登录后再检测",
        );
      }
      if (pollStatus === 429 || pollStatus >= 500) {
        transientFailures += 1;
        if (transientFailures < 3) continue;
      }
      throw new Error(
        pollMessage || `远程任务结果轮询失败（HTTP ${pollStatus}）`,
      );
    }
    if (!pollJson) {
      throw new Error("远程任务结果接口返回了非 JSON 响应，可能不支持远程执行");
    }

    transientFailures = 0;
    for (const row of parseTaskResultRows(pollBody)) {
      const done = options?.isRowComplete
        ? options.isRowComplete(row)
        : Boolean(row.finishedAt);
      if (done) {
        finishedMap.set(row.client, row);
      }
    }
    options?.onProgress?.(finishedMap.size, uniqueClients.length);
    if (finishedMap.size >= uniqueClients.length) break;
  }

  // 全部目标在超时前都没返回：在线节点却毫无响应，通常是 agent 禁用了远程执行
  // （--disable-web-ssh）或节点版本不支持 agent.exec。标记为不可用，让自动探测停止重试；
  // 只要任一节点成功返回就清除标记（手动重测成功即可恢复正常）。
  if (finishedMap.size === 0) {
    markKomariExecBlocked(
      `节点在 ${Math.round(pollTimeoutMs / 1000)} 秒内未返回远程执行结果，可能已禁用远程执行（--disable-web-ssh）`,
    );
  } else {
    clearKomariExecBlock();
  }

  return { taskId, results: finishedMap };
}
