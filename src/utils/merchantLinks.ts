export interface NodeMerchantLink {
  url: string;
  iconUrl: string;
}

export type NodeMerchantLinks = Record<string, NodeMerchantLink>;

const MAX_MERCHANT_URL_LENGTH = 2048;
const UNSAFE_MERCHANT_URL_CHARS = /[\x00-\x20\x7f\\]/;

function sanitizeHttpUrl(raw: string): string {
  if (!/^https?:\/\//i.test(raw)) return "";
  try {
    const parsed = new URL(raw);
    if (
      (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
      parsed.username ||
      parsed.password
    ) {
      return "";
    }
    return raw;
  } catch {
    return "";
  }
}

/** 商家官网外链只允许明确的 http(s) 地址，拒绝危险协议与无协议头的相对值。 */
export function sanitizeMerchantUrl(value: unknown): string {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_MERCHANT_URL_LENGTH || UNSAFE_MERCHANT_URL_CHARS.test(trimmed)) {
    return "";
  }
  return sanitizeHttpUrl(trimmed);
}

/** 商家图标允许 http(s) 或站内单斜杠绝对路径，拒绝协议相对地址与危险协议。 */
export function sanitizeMerchantIconUrl(value: unknown): string {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_MERCHANT_URL_LENGTH || UNSAFE_MERCHANT_URL_CHARS.test(trimmed)) {
    return "";
  }
  if (trimmed.startsWith("/")) {
    return trimmed.startsWith("//") ? "" : trimmed;
  }
  return sanitizeHttpUrl(trimmed);
}

/**
 * 商家链接由站长手动配置；归一化存储形状并拦截非安全协议。
 */
export function normalizeNodeMerchantLinks(value: unknown): NodeMerchantLinks {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};

  const normalized: NodeMerchantLinks = {};
  for (const [rawUuid, rawLink] of Object.entries(value)) {
    const uuid = rawUuid.trim();
    if (!uuid || !rawLink || typeof rawLink !== "object" || Array.isArray(rawLink)) continue;

    const candidate = rawLink as Record<string, unknown>;
    const url = sanitizeMerchantUrl(candidate.url);
    const iconUrl = sanitizeMerchantIconUrl(candidate.iconUrl);
    if (!url && !iconUrl) continue;
    normalized[uuid] = { url, iconUrl };
  }
  return normalized;
}
