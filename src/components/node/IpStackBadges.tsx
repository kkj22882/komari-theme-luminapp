import { useNodeIpPurity } from "@/hooks/useIpPurity";
import { IpPurityBadge } from "./IpPurityPopover";

/**
 * V4/V6 双栈标识 + IP 纯净度评分药丸：
 * - 若该节点已检测并保存了 IPv4 / IPv6 纯净度评分，直接升级为按分数着色的 `V4 85` / `V6 92` 药丸，
 *   鼠标放上去（或触屏点击）弹出完整风控详情浮卡（脱敏展示，不暴露真实 IP）；
 * - 若未检测纯净度，沿用原有的简洁 V4 / V6 双栈药丸。
 */
export function IpStackBadges({
  uuid,
  ipv4,
  ipv6,
  compact = false,
  mini = false,
}: {
  uuid?: string;
  ipv4?: string | null;
  ipv6?: string | null;
  compact?: boolean;
  mini?: boolean;
}) {
  const purity = useNodeIpPurity(uuid ?? "");
  const v4Purity = purity?.v4;
  const v6Purity = purity?.v6;

  if (!ipv4 && !ipv6 && !v4Purity && !v6Purity) return null;

  return (
    <>
      {v4Purity ? (
        <IpPurityBadge entry={v4Purity} compact={compact} mini={mini} />
      ) : ipv4 ? (
        <span className="ip-stack-badge" data-tag="green">
          V4
        </span>
      ) : null}
      {v6Purity ? (
        <IpPurityBadge entry={v6Purity} compact={compact} mini={mini} />
      ) : ipv6 ? (
        <span className="ip-stack-badge" data-tag="green">
          V6
        </span>
      ) : null}
    </>
  );
}
