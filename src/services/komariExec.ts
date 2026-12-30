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
/* 远程执行可用性（节点 agent --disable-web-ssh / 服务端不支持 exec）            */
/* -------------------------------------------------------------------------- */

const EXEC_AVAILABILITY_STORAGE_KEY = "luminapp:exec-availability:v1";
/** 不可用记录 6 小时后自动过期，避免节点恢复后永久停用自动探测。 */
const EXEC_AVAILABILITY_TTL_MS = 6 * 60 * 60 * 1000;
/** agent 在 --disable-web-ssh 时对每条远程执行命令返回的固定文案（1.1.40~1.7.10 均一致）。 */
export const EXEC_DISABLED_RESULT_MESSAGE = "Remote control is disabled.";
export const EXEC_DISABLED_REASON = "节点已禁用远程执行（--disable-web-ssh）";

export interface ExecDisabledNode {
  /** 中文原因，供 UI 展示。 */
  reason: string;
  at: number;
}

export interface KomariExecAvailability {
  /** 服务端不支持/拒绝 /api/admin/task/exec（404/405）时为非空。 */
  serverUnsupported: { reason: string; at: number } | null;
  /** 已确认禁用了远程执行的节点（按 uuid）。 */
  disabledClients: Record<string, ExecDisabledNode>;
}

/** 远程执行被服务端拒绝/不支持时抛出，便于调用方与 2FA、登录失效区分。 */
export class KomariExecBlockedError extends Error {
  constructor(message = "服务端未开放远程执行接口（/api/admin/task/exec）") {
    super(message);
    this.name = "KomariExecBlockedError";
  }
}

const EMPTY_AVAILABILITY: KomariExecAvailability = {
  serverUnsupported: null,
  disabledClients: {},
};

let availabilityCache: KomariExecAvailability | undefined;
const availabilityListeners = new Set<() => void>();

function getLocalStorageSafe(): Storage | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

function readPersistedAvailability(): KomariExecAvailability {
  const storage = getLocalStorageSafe();
  if (!storage) return EMPTY_AVAILABILITY;
  try {
    const raw = storage.getItem(EXEC_AVAILABILITY_STORAGE_KEY);
    if (!raw) return EMPTY_AVAILABILITY;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return EMPTY_AVAILABILITY;

    const now = Date.now();
    let serverUnsupported: KomariExecAvailability["serverUnsupported"] = null;
    if (isRecord(parsed.serverUnsupported)) {
      const reason = toText(parsed.serverUnsupported.reason);
      const at = typeof parsed.serverUnsupported.at === "number" ? parsed.serverUnsupported.at : 0;
      if (reason && at > 0 && now - at <= EXEC_AVAILABILITY_TTL_MS) {
        serverUnsupported = { reason, at };
      }
    }

    const disabledClients: Record<string, ExecDisabledNode> = {};
    if (isRecord(parsed.disabledClients)) {
      for (const [uuid, entry] of Object.entries(parsed.disabledClients)) {
        if (!isRecord(entry)) continue;
        const at = typeof entry.at === "number" ? entry.at : 0;
        if (at <= 0 || now - at > EXEC_AVAILABILITY_TTL_MS) continue;
        disabledClients[uuid] = { reason: toText(entry.reason) || EXEC_DISABLED_REASON, at };
      }
    }
    return { serverUnsupported, disabledClients };
  } catch {
    return EMPTY_AVAILABILITY;
  }
}

function persistAvailability(state: KomariExecAvailability): void {
  try {
    const storage = getLocalStorageSafe();
    if (!storage) return;
    if (!state.serverUnsupported && Object.keys(state.disabledClients).length === 0) {
      storage.removeItem(EXEC_AVAILABILITY_STORAGE_KEY);
    } else {
      storage.setItem(EXEC_AVAILABILITY_STORAGE_KEY, JSON.stringify(state));
    }
  } catch {
    // 存储写满或被禁用时仅保存在内存中
  }
}

function notifyAvailabilityChange(): void {
  for (const listener of availabilityListeners) listener();
}

function loadAvailability(): KomariExecAvailability {
  if (availabilityCache === undefined) {
    availabilityCache = readPersistedAvailability();
  }
  return availabilityCache;
}

/** 去掉已超过 TTL 的条目；返回新状态与是否发生变化。 */
function pruneAvailability(state: KomariExecAvailability, now = Date.now()): {
  state: KomariExecAvailability;
  changed: boolean;
} {
  let changed = false;
  let serverUnsupported = state.serverUnsupported;
  if (serverUnsupported && now - serverUnsupported.at > EXEC_AVAILABILITY_TTL_MS) {
    serverUnsupported = null;
    changed = true;
  }
  const disabledClients: Record<string, ExecDisabledNode> = {};
  for (const [uuid, entry] of Object.entries(state.disabledClients)) {
    if (now - entry.at > EXEC_AVAILABILITY_TTL_MS) {
      changed = true;
      continue;
    }
    disabledClients[uuid] = entry;
  }
  return changed
    ? { state: { serverUnsupported, disabledClients }, changed }
    : { state, changed };
}

let availabilityPruneTimer: ReturnType<typeof setTimeout> | null = null;

function cancelAvailabilityPruneTimer(): void {
  if (availabilityPruneTimer === null) return;
  clearTimeout(availabilityPruneTimer);
  availabilityPruneTimer = null;
}

/** 在最近一条记录的 TTL 到期时自动清理内存/本地状态并通知订阅者（含 UI 提示条）。 */
function scheduleAvailabilityPruneTimer(state: KomariExecAvailability): void {
  cancelAvailabilityPruneTimer();
  if (typeof setTimeout !== "function") return;
  const expiries: number[] = [];
  if (state.serverUnsupported) expiries.push(state.serverUnsupported.at);
  for (const entry of Object.values(state.disabledClients)) expiries.push(entry.at);
  if (expiries.length === 0) return;
  const earliestExpiry = Math.min(...expiries) + EXEC_AVAILABILITY_TTL_MS;
  const delay = Math.max(0, earliestExpiry - Date.now()) + 50;
  availabilityPruneTimer = setTimeout(() => {
    availabilityPruneTimer = null;
    pruneExpiredExecAvailability();
    scheduleAvailabilityPruneTimer(loadAvailability());
  }, delay);
  // Node 环境（测试/SSR）下不要阻止进程退出。
  const handle = availabilityPruneTimer as unknown as { unref?: () => void };
  handle.unref?.();
}

/** 清理已过期的不可用记录（TTL 6h）；在探测入口与到期定时器中调用。 */
export function pruneExpiredExecAvailability(): void {
  const current = loadAvailability();
  const { state, changed } = pruneAvailability(current);
  if (!changed) return;
  commitAvailability(state);
  if (state.serverUnsupported === null && Object.keys(state.disabledClients).length === 0) {
    cancelAvailabilityPruneTimer();
  }
}

function commitAvailability(next: KomariExecAvailability): void {
  const prev = loadAvailability();
  const changed =
    prev.serverUnsupported?.reason !== next.serverUnsupported?.reason ||
    prev.serverUnsupported?.at !== next.serverUnsupported?.at ||
    Object.keys(prev.disabledClients).length !== Object.keys(next.disabledClients).length ||
    Object.keys(next.disabledClients).some(
      (uuid) =>
        prev.disabledClients[uuid]?.at !== next.disabledClients[uuid]?.at ||
        prev.disabledClients[uuid]?.reason !== next.disabledClients[uuid]?.reason,
    );
  if (!changed) return;
  availabilityCache = next;
  prunedView = null;
  persistAvailability(next);
  scheduleAvailabilityPruneTimer(next);
  notifyAvailabilityChange();
}

let prunedView: { source: KomariExecAvailability; view: KomariExecAvailability } | null = null;

/**
 * 供 useSyncExternalStore 使用的不可变快照：对过期条目做只读裁剪，并缓存裁剪结果
 * 保证同一份底层状态返回同一引用（满足 useSyncExternalStore 的稳定引用要求）。
 * 这里不改写 `availabilityCache`——这样到期定时器调用 `pruneExpiredExecAvailability()`
 * 时仍能检测到变化并 commit + notify，提示条会立即消失，而不是等下一次渲染。
 */
export function getKomariExecAvailability(): KomariExecAvailability {
  const current = loadAvailability();
  if (prunedView && prunedView.source === current) return prunedView.view;
  const { state } = pruneAvailability(current);
  prunedView = { source: current, view: state };
  return state;
}

let storageListenerAttached = false;

function handleStorageEvent(event: StorageEvent): void {
  if (event.key !== null && event.key !== EXEC_AVAILABILITY_STORAGE_KEY) return;
  // 其它标签页改了状态：丢弃本页缓存并重新读取，然后通知订阅者。
  availabilityCache = undefined;
  prunedView = null;
  const fresh = loadAvailability();
  scheduleAvailabilityPruneTimer(fresh);
  notifyAvailabilityChange();
}

function detachStorageListenerIfIdle(): void {
  if (!storageListenerAttached || availabilityListeners.size > 0) return;
  try {
    if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
      window.removeEventListener("storage", handleStorageEvent);
    }
  } catch {
    // 忽略
  }
  storageListenerAttached = false;
}

/** 订阅远程执行可用性变化（跨标签页通过 storage 事件同步）。 */
export function subscribeKomariExecAvailability(listener: () => void): () => void {
  availabilityListeners.add(listener);
  if (!storageListenerAttached) {
    try {
      if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
        window.addEventListener("storage", handleStorageEvent);
        storageListenerAttached = true;
      }
    } catch {
      // 忽略
    }
  }
  return () => {
    availabilityListeners.delete(listener);
    detachStorageListenerIfIdle();
  };
}

/** 该节点是否已确认禁用远程执行（自动探测应将其排除）。 */
export function isClientExecDisabled(uuid: string): boolean {
  return Boolean(getKomariExecAvailability().disabledClients[uuid]);
}

/** 服务端是否不支持远程执行接口（整站级，通常无需再尝试原生探测）。 */
export function isServerExecUnsupported(): boolean {
  return getKomariExecAvailability().serverUnsupported !== null;
}

/**
 * 判断一条节点执行结果是否是 “agent 已禁用远程控制” 的固定回包。
 * 必须同时要求文案匹配：离线节点同样写入 exitCode = -1（"Client offline!"），不能只看退出码。
 */
export function isExecDisabledResult(row: Pick<KomariExecResultRow, "result" | "exitCode">): boolean {
  const text = row.result.trim();
  return row.exitCode === -1 && /^remote control is disabled\.?$/i.test(text);
}

/** 节点离线时服务端写回的结果（exitCode 同样为 -1，不能据此清除或设置禁用标记）。 */
export function isExecOfflineResult(row: Pick<KomariExecResultRow, "result" | "exitCode">): boolean {
  return row.exitCode === -1 && /^client offline!?$/i.test(row.result.trim());
}

/** 标记服务端不支持 /api/admin/task/exec（404/405）。 */
export function markServerExecUnsupported(reason: string): void {
  const prev = getKomariExecAvailability();
  commitAvailability({
    ...prev,
    serverUnsupported: { reason: toText(reason) || "服务端未开放远程执行接口", at: Date.now() },
  });
}

/** 服务端已能正常下发任务时清除“不支持”标记。 */
export function clearServerExecUnsupported(): void {
  const prev = getKomariExecAvailability();
  if (!prev.serverUnsupported) return;
  commitAvailability({ ...prev, serverUnsupported: null });
}

/**
 * 批量应用一次远程任务的节点级结果：命中禁用文案的节点加入停用名单，
 * 正常返回的节点清除其停用标记（手动重测成功即恢复）。不做整站级清除。
 */
export function applyExecDisabledOutcomes(
  disabledClients: readonly string[],
  healthyClients: readonly string[],
): void {
  const prev = getKomariExecAvailability();
  const nextDisabled: Record<string, ExecDisabledNode> = { ...prev.disabledClients };
  let changed = false;
  const now = Date.now();
  for (const uuid of disabledClients) {
    if (!uuid) continue;
    if (nextDisabled[uuid]) continue;
    nextDisabled[uuid] = { reason: EXEC_DISABLED_REASON, at: now };
    changed = true;
  }
  for (const uuid of healthyClients) {
    if (uuid && nextDisabled[uuid]) {
      delete nextDisabled[uuid];
      changed = true;
    }
  }
  if (!changed) return;
  commitAvailability({ ...prev, disabledClients: nextDisabled });
}

/** 手动清除单个节点的“已禁用远程执行”标记（节点恢复后重新纳入探测）。 */
export function clearExecDisabledClient(uuid: string): void {
  const prev = getKomariExecAvailability();
  if (!prev.disabledClients[uuid]) return;
  const nextDisabled = { ...prev.disabledClients };
  delete nextDisabled[uuid];
  commitAvailability({ ...prev, disabledClients: nextDisabled });
}

/** 手动清除所有“节点禁用远程执行”标记（保留服务端不支持标记）。 */
export function clearExecDisabledClients(): void {
  const prev = getKomariExecAvailability();
  if (Object.keys(prev.disabledClients).length === 0) return;
  commitAvailability({ ...prev, disabledClients: {} });
}

/** 仅测试使用：重置内存缓存与订阅者。 */
export function __resetKomariExecBlockForTests(): void {
  cancelAvailabilityPruneTimer();
  detachStorageListenerIfIdle();
  availabilityCache = undefined;
  prunedView = null;
  availabilityListeners.clear();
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
  /** 本轮被确认禁用了远程执行的节点（其 result 为固定英文回包，已持久化标记）。 */
  disabledClients: string[];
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
  pruneExpiredExecAvailability();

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
  let execIsJson = false;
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
        execIsJson = isJsonContentType(response);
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
    // 非 JSON 的 403 通常是反向代理/WAF 拦截了含脚本的命令体（如 SamWaf 返回的 HTML 拦截页），
    // 请求并未到达 Komari；给出可操作的提示而不是裸 HTTP 状态码。
    if (execStatus === 403 && !execIsJson) {
      throw new Error(
        "请求被反向代理或 WAF 拦截（HTTP 403，返回非 JSON 页面）：请检查 WAF 是否放行 /api/admin/task/exec",
      );
    }
    if (execStatus === 404 || execStatus === 405) {
      const message = "当前 Komari 服务端不支持 /api/admin/task/exec 远程执行接口";
      markServerExecUnsupported(message);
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
  // 下发成功：服务端支持远程执行，清掉可能残留的“不支持”标记。
  clearServerExecUnsupported();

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

  // 逐行识别 agent 的“Remote control is disabled.”回包：节点级标记，不影响其它节点。
  // 不能只看 exitCode === -1 —— 离线节点写回的 "Client offline!" 退出码同样是 -1。
  const disabledClients: string[] = [];
  const healthyClients: string[] = [];
  for (const [client, row] of finishedMap) {
    if (isExecDisabledResult(row)) disabledClients.push(client);
    // 离线行不能证明“没禁用”，也不是“禁用”：保持该节点原有标记不变。
    else if (isExecOfflineResult(row)) continue;
    else healthyClients.push(client);
  }
  if (disabledClients.length > 0 || healthyClients.length > 0) {
    applyExecDisabledOutcomes(disabledClients, healthyClients);
  }

  return { taskId, results: finishedMap, disabledClients };
}
