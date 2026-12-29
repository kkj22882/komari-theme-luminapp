/** IPv4 文本格式（不校验是否为公网地址，供需要原始匹配的场景复用）。 */
export const IPV4_RE = /^(?:\d{1,3}\.){3}\d{1,3}$/;

/**
 * 是否为可用于探测的公网 IPv4 文本：
 * 排除 0/8、10/8、127/8、169.254/16、172.16/12、192.168/16、100.64/10 与 >=224 的地址。
 */
export function isPublicIpv4(ip: string | null | undefined): boolean {
  const trimmed = (ip ?? "").trim();
  if (!IPV4_RE.test(trimmed)) return false;
  const parts = trimmed.split(".").map(Number);
  if (parts.some((n) => n < 0 || n > 255)) return false;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  return true;
}
