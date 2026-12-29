export type HomepagePingTaskBindings = Record<string, string[]>;
export type HomepageMultiPingNodeTaskIds = Record<string, number[]>;

/**
 * 主页多线路配置的单条线路。旧版设置只存任务 ID 数组,这里的 enabled 是后加的:
 * 线路仍保留在配置里,但关闭后不会出现在首页卡片上,也不再发起该线路的数据请求。
 */
export interface HomepageMultiPingLine {
  taskId: number;
  enabled: boolean;
}
export type HomepageMultiPingLines = HomepageMultiPingLine[];

/** 启用多线路展示至少需要一条线路。 */
export const HOMEPAGE_MULTI_PING_MIN_LINES = 1;
/** 线路数量上限:避免异常配置把卡片撑得无限高(仅前端约束,后端不校验)。 */
export const HOMEPAGE_MULTI_PING_MAX_LINES = 10;

const invertedBindingsCache = new WeakMap<HomepagePingTaskBindings, Map<string, number>>();

function parseTaskId(taskId: string) {
  if (!/^\d+$/.test(taskId)) return null;
  const parsed = Number(taskId);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function parseTaskIdValue(raw: unknown): number | null {
  if (typeof raw === "number") {
    return Number.isSafeInteger(raw) && raw > 0 ? raw : null;
  }
  if (typeof raw === "string") return parseTaskId(raw);
  return null;
}

/**
 * 归一化全局线路列表。同时接受新版 `{ taskId, enabled }` 与旧版纯 ID 数组
 * (旧数据默认全部启用),按配置顺序去重并限制条数。
 */
export function normalizeHomepageMultiPingLines(value: unknown): HomepageMultiPingLines {
  if (!Array.isArray(value)) return [];

  const normalized: HomepageMultiPingLines = [];
  const seen = new Set<number>();
  for (const raw of value) {
    const isRecord = typeof raw === "object" && raw !== null && !Array.isArray(raw);
    const taskId = parseTaskIdValue(
      isRecord ? (raw as { taskId?: unknown }).taskId : raw,
    );
    if (taskId == null || seen.has(taskId)) continue;
    const enabled = isRecord
      ? (raw as { enabled?: unknown }).enabled !== false
      : true;
    seen.add(taskId);
    normalized.push({ taskId, enabled });
    if (normalized.length === HOMEPAGE_MULTI_PING_MAX_LINES) break;
  }
  return normalized;
}

/** 首页实际展示/请求的线路:仅取已启用的线路,保持配置顺序。 */
export function enabledHomepageMultiPingTaskIds(
  lines: HomepageMultiPingLines,
): number[] {
  return lines.filter((line) => line.enabled).map((line) => line.taskId);
}

export function normalizeHomepageMultiPingTaskIds(value: unknown): number[] {
  return normalizeHomepageMultiPingLines(value).map((line) => line.taskId);
}

export function normalizeHomepageMultiPingNodeTaskIds(
  value: unknown,
): HomepageMultiPingNodeTaskIds {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }

  const normalized: HomepageMultiPingNodeTaskIds = {};
  const entries = Object.entries(value).sort(([left], [right]) =>
    left.trim().localeCompare(right.trim()),
  );
  for (const [rawUuid, rawTaskIds] of entries) {
    const uuid = rawUuid.trim();
    const taskIds = normalizeHomepageMultiPingTaskIds(rawTaskIds);
    // 覆盖至少要有一条线路;不完整(空数组)的条目按未覆盖处理。
    if (!uuid || taskIds.length < HOMEPAGE_MULTI_PING_MIN_LINES) continue;
    normalized[uuid] = taskIds;
  }
  return normalized;
}

export function resolveHomepageMultiPingTaskIds(
  clientUuid: string,
  globalTaskIds: number[],
  nodeTaskIds: HomepageMultiPingNodeTaskIds = {},
): number[] {
  const overrideTaskIds = normalizeHomepageMultiPingTaskIds(nodeTaskIds[clientUuid]);
  if (overrideTaskIds.length >= HOMEPAGE_MULTI_PING_MIN_LINES) {
    return overrideTaskIds;
  }

  return normalizeHomepageMultiPingTaskIds(globalTaskIds);
}

/**
 * 首次把某台服务器切到「单独配置」时,用全局线路作为初始值(保持顺序);
 * 全局为空时退回第一个可用任务。至少一条线路才允许建立覆盖。
 */
export function createHomepageMultiPingTaskOverride(
  currentTaskIds: number[] | undefined,
  globalTaskIds: number[],
  availableTaskIds: number[],
): number[] | null {
  if (currentTaskIds) return null;

  const available = availableTaskIds.filter(
    (taskId) => Number.isSafeInteger(taskId) && taskId > 0,
  );
  const inherited = normalizeHomepageMultiPingTaskIds(globalTaskIds);
  const nextTaskIds = normalizeHomepageMultiPingTaskIds(
    inherited.length > 0 ? inherited : available.slice(0, 1),
  );
  return nextTaskIds.length >= HOMEPAGE_MULTI_PING_MIN_LINES
    ? nextTaskIds
    : null;
}

export function normalizeHomepagePingTaskBindings(
  value: unknown,
): HomepagePingTaskBindings {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }

  const normalized: HomepagePingTaskBindings = {};
  for (const [taskId, clients] of Object.entries(value)) {
    const numericTaskId = parseTaskId(taskId);
    if (numericTaskId == null || !Array.isArray(clients)) continue;

    const uniqueClients = Array.from(
      new Set(
        clients
          .map((client) => (typeof client === "string" ? client.trim() : ""))
          .filter(Boolean),
      ),
    );
    if (uniqueClients.length === 0) {
      continue;
    }

    const normalizedTaskId = String(numericTaskId);
    normalized[normalizedTaskId] = Array.from(
      new Set([...(normalized[normalizedTaskId] ?? []), ...uniqueClients]),
    );
  }

  return normalized;
}

export function invertHomepagePingTaskBindings(
  bindings: HomepagePingTaskBindings,
): Map<string, number> {
  const cached = invertedBindingsCache.get(bindings);
  if (cached) return cached;

  const selectedTaskByClient = new Map<string, number>();
  const entries = Object.entries(normalizeHomepagePingTaskBindings(bindings)).sort(
    ([left], [right]) => Number(left) - Number(right),
  );

  for (const [taskId, clients] of entries) {
    const numericTaskId = parseTaskId(taskId);
    if (numericTaskId == null) continue;
    for (const client of clients) {
      if (!selectedTaskByClient.has(client)) {
        selectedTaskByClient.set(client, numericTaskId);
      }
    }
  }

  invertedBindingsCache.set(bindings, selectedTaskByClient);
  return selectedTaskByClient;
}

export function hasHomepagePingTaskBinding(
  clientUuid: string,
  bindings: HomepagePingTaskBindings,
): boolean {
  return Boolean(clientUuid) && invertHomepagePingTaskBindings(bindings).has(clientUuid);
}

export function resolveHomepagePingSelections(
  clientUuids: string[],
  bindings: HomepagePingTaskBindings,
  multiTaskIds: number[] = [],
  nodeMultiTaskIds: HomepageMultiPingNodeTaskIds = {},
) {
  const singleTaskByClient = invertHomepagePingTaskBindings(bindings);
  const singleTaskIdsByClient = new Map<string, number[]>();
  const multiTaskIdsByClient = new Map<string, number[]>();

  for (const uuid of clientUuids) {
    if (!uuid) continue;
    const selectedTaskIds = resolveHomepageMultiPingTaskIds(
      uuid,
      multiTaskIds,
      nodeMultiTaskIds,
    );
    if (selectedTaskIds.length >= HOMEPAGE_MULTI_PING_MIN_LINES) {
      multiTaskIdsByClient.set(uuid, selectedTaskIds);
      continue;
    }
    const singleTaskId = singleTaskByClient.get(uuid);
    if (singleTaskId != null) singleTaskIdsByClient.set(uuid, [singleTaskId]);
  }

  const requestedTaskIdsByClient = new Map([
    ...singleTaskIdsByClient,
    ...multiTaskIdsByClient,
  ]);

  return {
    singleTaskIdsByClient,
    multiTaskIdsByClient,
    requestedTaskIdsByClient,
  };
}
