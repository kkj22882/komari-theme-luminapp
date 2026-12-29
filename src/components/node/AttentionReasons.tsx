import { memo } from "react";
import { AlertTriangle } from "lucide-react";
import { clsx } from "clsx";
import type { AttentionResult } from "@/utils/nodeAttention";

export type AttentionReasonsVariant = "large" | "compact" | "mini" | "inline";

/**
 * 节点「需要关注」紧凑告警原因条。
 * 正常节点不渲染任何 DOM（零占位），触发告警时以极薄暖色条列出具体原因。
 */
export const AttentionReasons = memo(function AttentionReasons({
  attention,
  variant = "large",
  className,
}: {
  attention: AttentionResult;
  variant?: AttentionReasonsVariant;
  className?: string;
}) {
  if (attention.level === "none" || attention.reasons.length === 0) {
    return null;
  }

  const text = attention.reasons.join(" · ");

  return (
    <div
      className={clsx("attention-reasons", `is-${variant}`, className)}
      role="status"
      title={`需要关注：${text}`}
    >
      <AlertTriangle
        className="attention-reasons-icon"
        size={variant === "mini" || variant === "inline" ? 10 : 11}
        strokeWidth={2.2}
        aria-hidden
      />
      <span className="attention-reasons-text">{text}</span>
    </div>
  );
});
