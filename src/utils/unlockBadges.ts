/**
 * IP 解锁统一模型、平台注册表与紧凑标签编解码。
 *
 * 设计目标：
 * 1. 视觉统一采用截图同款的紧凑短标胶囊（YT / NF / D+ / GPT / TT / PV 等），
 *    避免在紧凑/迷你卡片里折行撑高布局；
 * 2. 支持三类数据源按优先级融合：
 *    - 主题设置中保存的结果（Komari 原生远程检测或管理员手动勾选）
 *    - 节点 tags 中的 `unlock:...` 声明（自动从普通标签行剥离）
 *    - 可选外置 UnlockTest 伴生插件快照
 * 3. 序列化格式紧凑易读，示例：
 *    `unlock:yt=US,nf=JP,dp=US,gpt=US,tt=US,pv=US@1764050000`
 *    也兼容 `unlock:yt,nf,d+,gpt,tt,pv` 或带受限标记 `!nf`。
 */
import type { UnlockServiceStatus } from "@/services/unlockTest";

export type UnlockPlatformId =
  | "yt"
  | "nf"
  | "dp"
  | "gpt"
  | "tt"
  | "pv"
  | "cl"
  | "gm"
  | "sp"
  | "rd"
  | "bili";

export type UnlockStatus = "unlocked" | "originals" | "blocked" | "unknown";

export type UnlockDataSource = "stored" | "tag" | "plugin";

export interface UnlockPlatformSpec {
  id: UnlockPlatformId;
  /** 卡片胶囊展示的简洁短标（如 YT / NF / D+ / GPT / TT / PV）。 */
  label: string;
  /** 完整可读名称（用于 Tooltip、管理页与实例详情）。 */
  name: string;
  /** 匹配外部插件或自由文本时的正则。 */
  pattern: RegExp;
  /** 序列化/别名解析时支持的短名。 */
  aliases: readonly string[];
  /** 是否属于默认展示的 6 大核心平台（与参考图完全一致）。 */
  core: boolean;
}

/** 固定展示顺序：前 6 项严格对应 YT / NF / D+ / GPT / TT / PV。 */
export const UNLOCK_PLATFORMS: readonly UnlockPlatformSpec[] = [
  {
    id: "yt",
    label: "YT",
    name: "YouTube",
    pattern: /youtube|^yt$/,
    aliases: ["yt", "youtube", "ytp", "youtubepremium"],
    core: true,
  },
  {
    id: "nf",
    label: "NF",
    name: "Netflix",
    pattern: /netflix|^nf$/,
    aliases: ["nf", "netflix"],
    core: true,
  },
  {
    id: "dp",
    label: "D+",
    name: "Disney+",
    pattern: /disney|^dp$|^d\+$/,
    aliases: ["dp", "d+", "disney", "disney+", "disneyplus"],
    core: true,
  },
  {
    id: "gpt",
    label: "GPT",
    name: "ChatGPT",
    pattern: /chatgpt|openai|^gpt$/,
    aliases: ["gpt", "chatgpt", "openai"],
    core: true,
  },
  {
    id: "tt",
    label: "TT",
    name: "TikTok",
    pattern: /tiktok|^tt$/,
    aliases: ["tt", "tiktok"],
    core: true,
  },
  {
    id: "pv",
    label: "PV",
    name: "Prime Video",
    pattern: /primevideo|amazonprime|amazonpv|^pv$/,
    aliases: ["pv", "primevideo", "amazonprime", "amazonpv", "prime"],
    core: true,
  },
  {
    id: "cl",
    label: "CL",
    name: "Claude",
    pattern: /claude|anthropic|^cl$/,
    aliases: ["cl", "claude", "anthropic"],
    core: false,
  },
  {
    id: "gm",
    label: "GM",
    name: "Gemini",
    pattern: /gemini|^gm$/,
    aliases: ["gm", "gemini"],
    core: false,
  },
  {
    id: "sp",
    label: "SP",
    name: "Spotify",
    pattern: /spotify|^sp$/,
    aliases: ["sp", "spotify"],
    core: false,
  },
  {
    id: "rd",
    label: "RD",
    name: "Reddit",
    pattern: /reddit|^rd$/,
    aliases: ["rd", "reddit"],
    core: false,
  },
  {
    id: "bili",
    label: "BILI",
    name: "Bilibili",
    pattern: /bilibili|^bili$/,
    aliases: ["bili", "bilibili"],
    core: false,
  },
];

export const DEFAULT_UNLOCK_PLATFORMS: readonly UnlockPlatformId[] = UNLOCK_PLATFORMS
  .filter((platform) => platform.core)
  .map((platform) => platform.id);

export const UNLOCK_TAG_PREFIX = "unlock:";

const PLATFORM_BY_ID = new Map<UnlockPlatformId, UnlockPlatformSpec>(
  UNLOCK_PLATFORMS.map((platform) => [platform.id, platform]),
);

const PLATFORM_RANK = new Map<UnlockPlatformId, number>(
  UNLOCK_PLATFORMS.map((platform, index) => [platform.id, index]),
);

const ALIAS_TO_ID = new Map<string, UnlockPlatformId>();
for (const platform of UNLOCK_PLATFORMS) {
  for (const alias of platform.aliases) {
    ALIAS_TO_ID.set(alias.toLowerCase(), platform.id);
  }
}

export interface UnlockEntry {
  id: UnlockPlatformId;
  label: string;
  name: string;
  status: UnlockStatus;
  region: string;
}

export interface ParsedUnlockRecord {
  entries: UnlockEntry[];
  /** IPv4 独立探测条目（双栈探测时存在） */
  v4?: UnlockEntry[];
  /** IPv6 独立探测条目（双栈探测时存在） */
  v6?: UnlockEntry[];
  /** 采集时间（毫秒）；未携带时间戳时为 null。 */
  measuredAt: number | null;
}

export interface ResolvedNodeUnlock {
  entries: UnlockEntry[];
  v4?: UnlockEntry[];
  v6?: UnlockEntry[];
  measuredAt: number | null;
  source: UnlockDataSource;
}

export type UnlockStackSummary = "both" | "v4-only" | "v6-only" | "none";

export interface UnlockStackDetail {
  status: "unlocked" | "originals" | "blocked";
  region: string;
}

export interface UnlockBadge {
  key: string;
  id: UnlockPlatformId;
  label: string;
  name: string;
  status: "unlocked" | "originals" | "blocked";
  region: string;
  /** 仅当存在双栈数据时有值，用于区分支双栈全通 / 仅 V4 通 / 仅 V6 通 / 均受限 */
  stackStatus?: UnlockStackSummary;
  v4?: UnlockStackDetail;
  v6?: UnlockStackDetail;
  measuredAt?: number | null;
}

export function isUnlockPlatformId(value: unknown): value is UnlockPlatformId {
  return typeof value === "string" && PLATFORM_BY_ID.has(value as UnlockPlatformId);
}

export function getUnlockPlatformSpec(id: UnlockPlatformId): UnlockPlatformSpec {
  return PLATFORM_BY_ID.get(id)!;
}

export function normalizeUnlockPlatforms(
  value: unknown,
  fallback: readonly UnlockPlatformId[] = DEFAULT_UNLOCK_PLATFORMS,
): UnlockPlatformId[] {
  if (!Array.isArray(value)) return [...fallback];
  const seen = new Set<UnlockPlatformId>();
  for (const item of value) {
    const resolved = matchPlatformId(typeof item === "string" ? item : "");
    if (resolved) seen.add(resolved);
  }
  if (seen.size === 0) return [...fallback];
  return UNLOCK_PLATFORMS.filter((platform) => seen.has(platform.id)).map(
    (platform) => platform.id,
  );
}

export function matchPlatformId(raw: string): UnlockPlatformId | null {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return null;
  const direct = ALIAS_TO_ID.get(trimmed);
  if (direct) return direct;
  const compact = trimmed.replace(/[^a-z0-9+]+/g, "");
  const aliasHit = ALIAS_TO_ID.get(compact);
  if (aliasHit) return aliasHit;
  const alnum = trimmed.replace(/[^a-z0-9]+/g, "");
  for (const platform of UNLOCK_PLATFORMS) {
    if (platform.pattern.test(alnum) || platform.pattern.test(compact)) {
      return platform.id;
    }
  }
  return null;
}

function normalizeRegionCode(raw: string | null | undefined): string {
  if (!raw) return "";
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9-]/g, "");
  return cleaned.slice(0, 8);
}

/** 判断单个节点标签是否为 `unlock:...` 协议标签（用于从普通卡片标签行剥离）。 */
export function isUnlockTag(tag: string | null | undefined): boolean {
  if (!tag) return false;
  return tag.trim().toLowerCase().startsWith(UNLOCK_TAG_PREFIX);
}

function splitRawTags(raw: string): string[] {
  return raw
    .split(/[;\n]+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function extractUnlockToken(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (isUnlockTag(trimmed)) return trimmed;
  // 节点 tags 字段可能用 `;` 或 `,` 分隔多个标签；当 `unlock:...` 内部含逗号时优先按 `;` 拆分。
  for (const segment of splitRawTags(trimmed)) {
    if (isUnlockTag(segment)) return segment;
  }
  return null;
}

function parseTimestampSeconds(raw: string): number | null {
  const num = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(num) || num <= 0) return null;
  // 兼容秒级与毫秒级时间戳
  return num > 1_000_000_000_000 ? num : num * 1000;
}

function parseUnlockEntryList(body: string): UnlockEntry[] {
  const byId = new Map<UnlockPlatformId, UnlockEntry>();
  const items = body.split(/[,\s]+/).map((item) => item.trim()).filter(Boolean);

  for (const item of items) {
    let part = item;
    let status: UnlockStatus = "unlocked";
    if (part.startsWith("!")) {
      status = "blocked";
      part = part.slice(1).trim();
    } else if (part.startsWith("~")) {
      status = "originals";
      part = part.slice(1).trim();
    } else if (part.startsWith("?")) {
      status = "unknown";
      part = part.slice(1).trim();
    }
    if (!part) continue;

    const eqIndex = part.indexOf("=");
    const keyPart = eqIndex >= 0 ? part.slice(0, eqIndex).trim() : part;
    const valPart = eqIndex >= 0 ? part.slice(eqIndex + 1).trim() : "";

    const id = matchPlatformId(keyPart);
    if (!id) continue;

    let region = "";
    if (valPart) {
      const lowerVal = valPart.toLowerCase();
      if (lowerVal === "no" || lowerVal === "blocked" || lowerVal === "0" || lowerVal === "false") {
        status = "blocked";
      } else if (lowerVal === "orig" || lowerVal === "originals") {
        status = "originals";
      } else if (lowerVal === "unknown" || lowerVal === "err" || lowerVal === "-") {
        status = "unknown";
      } else if (lowerVal === "yes" || lowerVal === "ok" || lowerVal === "1" || lowerVal === "true") {
        status = "unlocked";
      } else {
        region = normalizeRegionCode(valPart);
      }
    }

    const spec = getUnlockPlatformSpec(id);
    byId.set(id, {
      id,
      label: spec.label,
      name: spec.name,
      status,
      region,
    });
  }

  return [...byId.values()].sort(
    (left, right) => (PLATFORM_RANK.get(left.id) ?? 99) - (PLATFORM_RANK.get(right.id) ?? 99),
  );
}

function statusRank(status: UnlockStatus): number {
  switch (status) {
    case "unlocked":
      return 3;
    case "originals":
      return 2;
    case "blocked":
      return 1;
    default:
      return 0;
  }
}

/** 合并 IPv4 / IPv6 双栈解锁条目为统一汇总视图：优先级 unlocked > originals > blocked > unknown。 */
export function mergeDualStackUnlockEntries(
  v4?: readonly UnlockEntry[],
  v6?: readonly UnlockEntry[],
): UnlockEntry[] {
  const byId = new Map<UnlockPlatformId, UnlockEntry>();
  const mergeOne = (entry: UnlockEntry) => {
    const existing = byId.get(entry.id);
    if (!existing) {
      byId.set(entry.id, { ...entry });
      return;
    }
    const existingRank = statusRank(existing.status);
    const nextRank = statusRank(entry.status);
    if (nextRank > existingRank) {
      byId.set(entry.id, {
        ...entry,
        region: entry.region || existing.region,
      });
    } else if (nextRank === existingRank && !existing.region && entry.region) {
      byId.set(entry.id, { ...existing, region: entry.region });
    }
  };
  for (const entry of v4 ?? []) mergeOne(entry);
  for (const entry of v6 ?? []) mergeOne(entry);

  return [...byId.values()].sort(
    (left, right) => (PLATFORM_RANK.get(left.id) ?? 99) - (PLATFORM_RANK.get(right.id) ?? 99),
  );
}

/**
 * 解析一条 `unlock:...` 字符串或包含它的节点 tags 字符串。
 * 支持语法：
 *   - 单栈旧格式：`unlock:yt=US,nf=JP,!dp,gpt=US@1764050000`
 *   - 双栈新格式：`unlock:v4:!yt=CN,nf=US|v6:yt=US,nf=US@1764050000`
 */
export function parseUnlockTag(
  raw: string | null | undefined,
): ParsedUnlockRecord | null {
  const token = extractUnlockToken(raw);
  if (!token) return null;

  let body = token.slice(UNLOCK_TAG_PREFIX.length).trim();
  if (!body) return null;

  let measuredAt: number | null = null;
  const atIndex = body.lastIndexOf("@");
  if (atIndex >= 0) {
    measuredAt = parseTimestampSeconds(body.slice(atIndex + 1));
    body = body.slice(0, atIndex).trim();
  }
  if (!body) return null;

  const hasStackPrefix = /(?:^|\|)\s*v[46]:/i.test(body);
  if (hasStackPrefix) {
    let v4: UnlockEntry[] | undefined;
    let v6: UnlockEntry[] | undefined;
    for (const rawSeg of body.split("|")) {
      const seg = rawSeg.trim();
      if (!seg) continue;
      if (/^v4:/i.test(seg)) {
        const list = parseUnlockEntryList(seg.slice(3));
        if (list.length > 0) v4 = list;
      } else if (/^v6:/i.test(seg)) {
        const list = parseUnlockEntryList(seg.slice(3));
        if (list.length > 0) v6 = list;
      }
    }
    const entries = mergeDualStackUnlockEntries(v4, v6);
    if (entries.length === 0) return null;
    return {
      entries,
      ...(v4 ? { v4 } : {}),
      ...(v6 ? { v6 } : {}),
      measuredAt,
    };
  }

  const entries = parseUnlockEntryList(body);
  if (entries.length === 0) return null;

  return { entries, measuredAt };
}

function serializeUnlockEntryList(
  entries: readonly Pick<UnlockEntry, "id" | "status" | "region">[],
): string {
  const deduped = new Map<UnlockPlatformId, Pick<UnlockEntry, "id" | "status" | "region">>();
  for (const entry of entries) {
    if (!isUnlockPlatformId(entry.id)) continue;
    deduped.set(entry.id, {
      id: entry.id,
      status: entry.status,
      region: normalizeRegionCode(entry.region),
    });
  }
  if (deduped.size === 0) return "";

  const sorted = [...deduped.values()].sort(
    (left, right) => (PLATFORM_RANK.get(left.id) ?? 99) - (PLATFORM_RANK.get(right.id) ?? 99),
  );

  return sorted
    .map((entry) => {
      const prefix =
        entry.status === "blocked"
          ? "!"
          : entry.status === "originals"
            ? "~"
            : entry.status === "unknown"
              ? "?"
              : "";
      return entry.region ? `${prefix}${entry.id}=${entry.region}` : `${prefix}${entry.id}`;
    })
    .join(",");
}

export type UnlockSerializeInput =
  | readonly Pick<UnlockEntry, "id" | "status" | "region">[]
  | {
      v4?: readonly Pick<UnlockEntry, "id" | "status" | "region">[];
      v6?: readonly Pick<UnlockEntry, "id" | "status" | "region">[];
    };

/** 将单栈条目或双栈 `{ v4, v6 }` 序列化为紧凑的 `unlock:...` 字符串，供 theme_settings 或节点标签保存。 */
export function serializeUnlockRecord(
  input: UnlockSerializeInput,
  measuredAt?: number | null,
): string {
  const ts =
    typeof measuredAt === "number" && Number.isFinite(measuredAt) && measuredAt > 0
      ? `@${Math.floor(measuredAt > 1_000_000_000_000 ? measuredAt / 1000 : measuredAt)}`
      : "";

  if (Array.isArray(input)) {
    const serialized = serializeUnlockEntryList(input);
    return serialized ? `${UNLOCK_TAG_PREFIX}${serialized}${ts}` : "";
  }

  const dual = input as {
    v4?: readonly Pick<UnlockEntry, "id" | "status" | "region">[];
    v6?: readonly Pick<UnlockEntry, "id" | "status" | "region">[];
  };
  const v4Str = dual.v4 ? serializeUnlockEntryList(dual.v4) : "";
  const v6Str = dual.v6 ? serializeUnlockEntryList(dual.v6) : "";
  if (!v4Str && !v6Str) return "";
  const segments: string[] = [];
  if (v4Str) segments.push(`v4:${v4Str}`);
  if (v6Str) segments.push(`v6:${v6Str}`);
  return `${UNLOCK_TAG_PREFIX}${segments.join("|")}${ts}`;
}

/** 将外置 UnlockTest 插件的原始服务列表转换为统一条目列表。 */
export function normalizePluginUnlockServices(
  services: UnlockServiceStatus[] | null | undefined,
): UnlockEntry[] {
  if (!services || services.length === 0) return [];
  const byId = new Map<UnlockPlatformId, UnlockEntry>();

  for (const service of services) {
    const id =
      matchPlatformId(service.id) ??
      matchPlatformId(service.name) ??
      matchPlatformId(service.displayName);
    if (!id) continue;

    const spec = getUnlockPlatformSpec(id);
    const nextStatus: UnlockStatus = service.unlocked ? "unlocked" : "blocked";
    const nextRegion = normalizeRegionCode(service.region);
    const existing = byId.get(id);

    // 同一平台多条记录（如多区或 IPv4/IPv6）：已解锁优先于受限，有地区码优先于无地区码。
    if (!existing) {
      byId.set(id, {
        id,
        label: spec.label,
        name: spec.name,
        status: nextStatus,
        region: nextRegion,
      });
    } else if (existing.status !== "unlocked" && nextStatus === "unlocked") {
      byId.set(id, {
        ...existing,
        status: "unlocked",
        region: nextRegion || existing.region,
      });
    } else if (existing.status === nextStatus && !existing.region && nextRegion) {
      byId.set(id, { ...existing, region: nextRegion });
    }
  }

  return [...byId.values()].sort(
    (left, right) => (PLATFORM_RANK.get(left.id) ?? 99) - (PLATFORM_RANK.get(right.id) ?? 99),
  );
}

/**
 * 三源融合解析单台节点的解锁状态：
 *   1. 主题设置保存结果（原生远程检测 / 管理员手动配置）
 *   2. 节点 `tags` 中携带的 `unlock:...` 声明
 *   3. 外置 `UnlockTest` 插件快照（兜底；若同时存在且比已存数据更新时仍以显式存储为先）
 */
export function resolveNodeUnlockState({
  storedTag,
  nodeTags,
  pluginServices,
  pluginUpdatedAt,
}: {
  storedTag?: string | null;
  nodeTags?: string | null;
  pluginServices?: UnlockServiceStatus[] | null;
  pluginUpdatedAt?: string | null;
}): ResolvedNodeUnlock | null {
  const stored = parseUnlockTag(storedTag);
  if (stored && stored.entries.length > 0) {
    return {
      entries: stored.entries,
      ...(stored.v4 ? { v4: stored.v4 } : {}),
      ...(stored.v6 ? { v6: stored.v6 } : {}),
      measuredAt: stored.measuredAt,
      source: "stored",
    };
  }

  const fromNodeTag = parseUnlockTag(nodeTags);
  if (fromNodeTag && fromNodeTag.entries.length > 0) {
    return {
      entries: fromNodeTag.entries,
      ...(fromNodeTag.v4 ? { v4: fromNodeTag.v4 } : {}),
      ...(fromNodeTag.v6 ? { v6: fromNodeTag.v6 } : {}),
      measuredAt: fromNodeTag.measuredAt,
      source: "tag",
    };
  }

  const fromPlugin = normalizePluginUnlockServices(pluginServices);
  if (fromPlugin.length > 0) {
    const parsedTime = pluginUpdatedAt ? Date.parse(pluginUpdatedAt) : Number.NaN;
    return {
      entries: fromPlugin,
      measuredAt: Number.isFinite(parsedTime) ? parsedTime : null,
      source: "plugin",
    };
  }

  return null;
}

/**
 * 从统一条目或旧版插件服务列表生成待渲染的解锁徽标（默认核心 6 枚：YT / NF / D+ / GPT / TT / PV）。
 *
 * - 节点没有任何有效解锁记录时返回空数组（不渲染整行）；
 * - 节点存在至少一条有效记录时，白名单内所有平台都会渲染：已解锁为绿色，未解锁/缺失为淡红色；
 * - 若提供双栈 `v4` / `v6`，额外计算 `stackStatus`（双栈全通 / 仅 V4 / 仅 V6 / 均受限），
 *   并支持通过 `activeFamily` 切换单栈视图。
 */
export function buildUnlockBadges(
  input: readonly UnlockEntry[] | readonly UnlockServiceStatus[] | null | undefined,
  options?: {
    platforms?: readonly UnlockPlatformId[];
    limit?: number;
    measuredAt?: number | null;
    v4?: readonly UnlockEntry[];
    v6?: readonly UnlockEntry[];
    activeFamily?: "all" | 4 | 6;
  },
): UnlockBadge[] {
  if (!input || input.length === 0) return [];

  const entries: UnlockEntry[] = isUnlockEntryArray(input)
    ? [...input]
    : normalizePluginUnlockServices(input as UnlockServiceStatus[]);

  const hasValidStatus = entries.some(
    (entry) =>
      entry.status === "unlocked" ||
      entry.status === "originals" ||
      entry.status === "blocked",
  );
  if (!hasValidStatus) return [];

  const byId = new Map<UnlockPlatformId, UnlockEntry>(
    entries.map((entry) => [entry.id, entry]),
  );
  const v4ById =
    options?.v4 && options.v4.length > 0
      ? new Map<UnlockPlatformId, UnlockEntry>(options.v4.map((entry) => [entry.id, entry]))
      : null;
  const v6ById =
    options?.v6 && options.v6.length > 0
      ? new Map<UnlockPlatformId, UnlockEntry>(options.v6.map((entry) => [entry.id, entry]))
      : null;
  const hasDualStack = Boolean(v4ById && v6ById);
  const activeFamily = options?.activeFamily ?? "all";

  const selectedPlatforms =
    options?.platforms && options.platforms.length > 0
      ? options.platforms
      : DEFAULT_UNLOCK_PLATFORMS;
  const limit = Math.max(1, options?.limit ?? selectedPlatforms.length);

  const normalizeBadgeStatus = (
    rawStatus: UnlockStatus | undefined,
  ): "unlocked" | "originals" | "blocked" => {
    if (rawStatus === "unlocked") return "unlocked";
    if (rawStatus === "originals") return "originals";
    return "blocked";
  };

  const badges: UnlockBadge[] = [];
  for (const platformId of selectedPlatforms) {
    if (!isUnlockPlatformId(platformId)) continue;
    const spec = getUnlockPlatformSpec(platformId);
    const v4Entry = v4ById?.get(platformId);
    const v6Entry = v6ById?.get(platformId);
    const v4Detail: UnlockStackDetail | undefined = v4ById
      ? {
          status: normalizeBadgeStatus(v4Entry?.status),
          region: v4Entry?.region ?? "",
        }
      : undefined;
    const v6Detail: UnlockStackDetail | undefined = v6ById
      ? {
          status: normalizeBadgeStatus(v6Entry?.status),
          region: v6Entry?.region ?? "",
        }
      : undefined;

    let status: "unlocked" | "originals" | "blocked";
    let region: string;
    let stackStatus: UnlockStackSummary | undefined;

    if (activeFamily === 4 && v4Detail) {
      status = v4Detail.status;
      region = v4Detail.region;
    } else if (activeFamily === 6 && v6Detail) {
      status = v6Detail.status;
      region = v6Detail.region;
    } else {
      const entry = byId.get(platformId);
      status = normalizeBadgeStatus(entry?.status);
      region = entry?.region ?? "";
      if (hasDualStack && v4Detail && v6Detail) {
        const v4Avail = v4Detail.status !== "blocked";
        const v6Avail = v6Detail.status !== "blocked";
        stackStatus = v4Avail && v6Avail ? "both" : v4Avail ? "v4-only" : v6Avail ? "v6-only" : "none";
      }
    }

    badges.push({
      key: platformId,
      id: platformId,
      label: spec.label,
      name: spec.name,
      status,
      region,
      ...(stackStatus ? { stackStatus } : {}),
      ...(v4Detail ? { v4: v4Detail } : {}),
      ...(v6Detail ? { v6: v6Detail } : {}),
      measuredAt: options?.measuredAt ?? null,
    });
  }

  return badges.slice(0, limit);
}

function isUnlockEntryArray(
  list: readonly UnlockEntry[] | readonly UnlockServiceStatus[],
): list is readonly UnlockEntry[] {
  const first = list[0];
  return Boolean(first && "status" in first && "label" in first);
}

const TOOLTIP_TIME_FORMATTER = new Intl.DateTimeFormat("zh-CN", {
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function formatUnlockStatusWord(status: "unlocked" | "originals" | "blocked"): string {
  if (status === "unlocked") return "已解锁";
  if (status === "originals") return "仅自制";
  return "未解锁";
}

function formatSingleStackStatus(
  platformId: UnlockPlatformId,
  detail: UnlockStackDetail,
): string {
  if (platformId === "yt" && detail.status === "blocked" && detail.region === "CN") {
    return "送中（CN，无 Premium）";
  }
  const regionPart = detail.region ? `（${detail.region}）` : "";
  return `${formatUnlockStatusWord(detail.status)}${regionPart}`;
}

export function formatUnlockBadgeTitle(badge: UnlockBadge): string {
  const timeText =
    badge.measuredAt && Number.isFinite(badge.measuredAt)
      ? `更新于 ${TOOLTIP_TIME_FORMATTER.format(badge.measuredAt)}`
      : "";

  if (badge.v4 && badge.v6) {
    const lines = [
      badge.name,
      `IPv4：${formatSingleStackStatus(badge.id, badge.v4)}`,
      `IPv6：${formatSingleStackStatus(badge.id, badge.v6)}`,
    ];
    if (timeText) lines.push(timeText);
    return lines.join("\n");
  }

  const stackPrefix = badge.v4 ? "IPv4 " : badge.v6 ? "IPv6 " : "";
  const timePart = timeText ? ` · ${timeText}` : "";
  if (badge.id === "yt" && badge.status === "blocked" && badge.region === "CN") {
    return `${stackPrefix}${badge.name} 送中（CN，无 Premium）${timePart}`;
  }
  const regionPart = badge.region ? `（${badge.region}）` : "";
  const statusText = formatUnlockStatusWord(badge.status);
  return `${stackPrefix}${badge.name}${regionPart} ${statusText}${timePart}`;
}

/** 面板统计各平台解锁台数，保持平台注册顺序。 */
export function summarizeUnlockedPlatforms(
  nodeEntriesList: readonly (readonly UnlockEntry[])[],
  platforms: readonly UnlockPlatformId[] = UNLOCK_PLATFORMS.map((p) => p.id),
): Array<{ id: UnlockPlatformId; label: string; name: string; count: number }> {
  const counts = new Map<UnlockPlatformId, number>();
  for (const entries of nodeEntriesList) {
    const unlockedIds = new Set<UnlockPlatformId>();
    for (const entry of entries) {
      if (entry.status === "unlocked" || entry.status === "originals") unlockedIds.add(entry.id);
    }
    for (const id of unlockedIds) {
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }

  const allowed = new Set(platforms);
  return UNLOCK_PLATFORMS.filter(
    (platform) => allowed.has(platform.id) && (counts.get(platform.id) ?? 0) > 0,
  ).map((platform) => ({
    id: platform.id,
    label: platform.label,
    name: platform.name,
    count: counts.get(platform.id) ?? 0,
  }));
}
