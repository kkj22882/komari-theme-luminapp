import type { AttentionLevel } from "@/utils/nodeAttention";

export type NodeStatusTone = "online" | "offline";
export type NodeStatusFlashKind = "online" | "offline" | "warning";

export interface NodeStatusSnapshot {
  tone: NodeStatusTone | null;
  attention: AttentionLevel;
}

const FLASH_ANIMATION_NAMES = new Set([
  "node-status-flash-online",
  "node-status-flash-offline",
  "node-status-flash-warning",
]);

/** 根据前后两次状态快照判定是否需要播放一次性状态微闪。 */
export function resolveStatusFlash(
  previousTone: NodeStatusTone | null,
  nextTone: NodeStatusTone | null,
  previousAttention: AttentionLevel,
  nextAttention: AttentionLevel,
): NodeStatusFlashKind | null {
  if (!previousTone || !nextTone) {
    return null;
  }
  if (previousTone !== nextTone) {
    return nextTone;
  }
  if (nextTone === "online" && previousAttention === "none" && nextAttention === "warning") {
    return "warning";
  }
  return null;
}

export function isNodeStatusFlashAnimationName(animationName: string): boolean {
  return FLASH_ANIMATION_NAMES.has(animationName);
}
