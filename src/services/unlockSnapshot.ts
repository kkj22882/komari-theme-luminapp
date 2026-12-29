/**
 * 可选外置 UnlockTest 伴生插件的轻量客户端（供首页首屏使用）：
 * 与重型原生远程 shell 探测脚本（unlockTest.ts）解耦，避免首页主包打入探测脚本。
 */
import { fetchWithTimeout } from "@/utils/abort";
import { isJsonContentType } from "@/services/komariExec";

export const UNLOCK_TEST_BASE = "/api/plugin/unlock-test";
const PLUGIN_REQUEST_TIMEOUT_MS = 12_000;

export interface UnlockServiceStatus {
  /** 插件生成的稳定 id：服务名小写、非字母数字转成连字符。 */
  id: string;
  name: string;
  displayName: string;
  /** 综合展示标签：地区码、机场代码或状态缩写。 */
  region: string;
  unlocked: boolean;
}

export interface UnlockNodeSnapshot {
  uuid: string;
  name: string;
  hidden: boolean;
  updatedAt: string | null;
  services: UnlockServiceStatus[];
  error: string | null;
}

export interface UnlockTaskProgress {
  finishedCount: number;
  totalCount: number;
  phase: string;
  startedAt: string | null;
}

export interface UnlockSnapshot {
  nodes: Record<string, UnlockNodeSnapshot>;
  updatedAt: string | null;
  activeTask: UnlockTaskProgress | null;
}

export class UnlockTestUnavailableError extends Error {
  constructor() {
    super("未安装或未启用 UnlockTest 伴生插件");
    this.name = "UnlockTestUnavailableError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function toText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function parseService(value: unknown): UnlockServiceStatus | null {
  if (!isRecord(value)) return null;
  const name = toText(value.name);
  const displayName = toText(value.displayName) || name;
  const id =
    toText(value.id) ||
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
  if (!id && !displayName) return null;
  return {
    id,
    name: name || displayName,
    displayName: displayName || name,
    region: toText(value.region),
    unlocked: value.unlocked === true,
  };
}

function parseNode(uuid: string, value: unknown): UnlockNodeSnapshot | null {
  if (!isRecord(value)) return null;
  const services = Array.isArray(value.services)
    ? value.services
        .map(parseService)
        .filter((service): service is UnlockServiceStatus => service !== null)
    : [];
  return {
    uuid: toText(value.uuid) || uuid,
    name: toText(value.name) || uuid,
    hidden: value.hidden === true,
    updatedAt: toText(value.updatedAt) || null,
    services,
    error: toText(value.error) || null,
  };
}

function parseProgress(value: unknown): UnlockTaskProgress | null {
  if (!isRecord(value)) return null;
  return {
    finishedCount: typeof value.finishedCount === "number" ? value.finishedCount : 0,
    totalCount: typeof value.totalCount === "number" ? value.totalCount : 0,
    phase: toText(value.phase),
    startedAt: toText(value.startedAt) || null,
  };
}

/**
 * 读取外置 UnlockTest 插件快照。
 * 插件未安装（404）或 Komari SPA 回落返回 HTML 时静默返回 null，不向页面抛错。
 */
export async function getUnlockTestSnapshot(signal?: AbortSignal): Promise<UnlockSnapshot | null> {
  const body = await fetchWithTimeout(
    `${UNLOCK_TEST_BASE}/snapshot`,
    {
      method: "GET",
      credentials: "include",
      headers: { Accept: "application/json" },
    },
    PLUGIN_REQUEST_TIMEOUT_MS,
    signal,
    async (response) => {
      if (response.status === 404) return null;
      if (response.ok && !isJsonContentType(response)) return null;
      if (!response.ok) {
        throw new Error(`UnlockTest 快照读取失败（HTTP ${response.status}）`);
      }
      return (await response.json().catch(() => null)) as unknown;
    },
  );
  if (!isRecord(body) || body.status !== "success" || !isRecord(body.data)) {
    return null;
  }
  const nodes: Record<string, UnlockNodeSnapshot> = {};
  if (isRecord(body.data.nodes)) {
    for (const [uuid, value] of Object.entries(body.data.nodes)) {
      const node = parseNode(uuid, value);
      if (node) nodes[uuid] = node;
    }
  }
  return {
    nodes,
    updatedAt: toText(body.data.updatedAt) || null,
    activeTask: parseProgress(body.data.activeTask),
  };
}

/** 管理员触发外置 UnlockTest 插件探针；未安装插件时抛 UnlockTestUnavailableError。 */
export async function triggerUnlockTestProbe(
  clients: string[] | undefined,
  signal?: AbortSignal,
): Promise<string> {
  return await fetchWithTimeout(
    `${UNLOCK_TEST_BASE}/probe`,
    {
      method: "POST",
      credentials: "include",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(clients && clients.length > 0 ? { clients } : {}),
    },
    PLUGIN_REQUEST_TIMEOUT_MS,
    signal,
    async (response) => {
      if (response.status === 404 || (response.ok && !isJsonContentType(response))) {
        throw new UnlockTestUnavailableError();
      }
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const message =
          isRecord(body) && typeof body.message === "string" && body.message.trim()
            ? body.message.trim()
            : `UnlockTest 探针触发失败（HTTP ${response.status}）`;
        throw new Error(message);
      }
      return isRecord(body) && typeof body.message === "string" ? body.message : "";
    },
  );
}
