import { useThemeSettings } from "@/hooks/useThemeSettings";
import type { NodeIpPurityRecord } from "@/utils/ipPurity";

/** 读取指定节点的 IPv4 / IPv6 纯净度评分记录；开关关闭或无数据时返回 null。 */
export function useNodeIpPurity(uuid: string): NodeIpPurityRecord | null {
  const { isReady, enableIpPurityBadges, ipPurityResults } = useThemeSettings();
  if (!isReady || !enableIpPurityBadges) return null;
  const record = ipPurityResults[uuid];
  if (!record || (!record.v4 && !record.v6)) return null;
  return record;
}
