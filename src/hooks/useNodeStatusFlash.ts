import { useCallback, useEffect, useRef, useState, type AnimationEvent } from "react";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { REDUCED_MOTION_QUERY } from "@/utils/mediaQuery";
import type { AttentionResult } from "@/utils/nodeAttention";
import {
  isNodeStatusFlashAnimationName,
  resolveStatusFlash,
  type NodeStatusFlashKind,
  type NodeStatusSnapshot,
} from "@/utils/nodeStatusFlash";

/**
 * 节点状态跃迁的一次性微闪反馈（上线 / 离线 / 进入告警）。
 * 由真实 CSS `animationend` 摘除类名，无定时器残留，且尊重 `prefers-reduced-motion`。
 */
export function useNodeStatusFlash(
  online: boolean | null,
  attention: AttentionResult,
): {
  className: string | null;
  onAnimationEnd: (event: AnimationEvent<HTMLElement>) => void;
} {
  const reducedMotion = useMediaQuery(REDUCED_MOTION_QUERY, true);
  const [flashKind, setFlashKind] = useState<NodeStatusFlashKind | null>(null);
  const restartFrameRef = useRef<number | null>(null);
  const previousRef = useRef<NodeStatusSnapshot | null>(null);
  const tone = online === null ? null : online ? "online" : "offline";

  useEffect(() => {
    const next: NodeStatusSnapshot = { tone, attention: attention.level };
    const previous = previousRef.current;
    previousRef.current = next;

    if (reducedMotion) {
      if (restartFrameRef.current !== null) {
        window.cancelAnimationFrame(restartFrameRef.current);
        restartFrameRef.current = null;
      }
      setFlashKind(null);
      return;
    }
    if (previous === null || tone === null) return;

    const kind = resolveStatusFlash(
      previous.tone,
      next.tone,
      previous.attention,
      next.attention,
    );
    if (!kind) return;

    if (restartFrameRef.current !== null) {
      window.cancelAnimationFrame(restartFrameRef.current);
      restartFrameRef.current = null;
    }

    setFlashKind(null);
    restartFrameRef.current = window.requestAnimationFrame(() => {
      restartFrameRef.current = null;
      setFlashKind(kind);
    });
  }, [attention.level, reducedMotion, tone]);

  useEffect(
    () => () => {
      if (restartFrameRef.current !== null) {
        window.cancelAnimationFrame(restartFrameRef.current);
      }
    },
    [],
  );

  const onAnimationEnd = useCallback((event: AnimationEvent<HTMLElement>) => {
    if (event.target !== event.currentTarget) return;
    if (!isNodeStatusFlashAnimationName(event.animationName)) return;
    setFlashKind(null);
  }, []);

  return {
    className: flashKind ? `status-flash-${flashKind}` : null,
    onAnimationEnd,
  };
}
