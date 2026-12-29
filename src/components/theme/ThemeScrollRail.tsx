import { memo, useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import { ArrowDownToLine, ArrowUpToLine } from "lucide-react";
import { clsx } from "clsx";

export interface ScrollMetrics {
  /** 当前滚动进度，0–1 */
  progress: number;
  /** 最大可滚动距离（px） */
  maxScroll: number;
  /** 是否接近顶部 */
  atTop: boolean;
  /** 是否接近底部 */
  atBottom: boolean;
}

const EDGE_TOLERANCE_PX = 16;
const MIN_SCROLLABLE_PX = 80;

export function computeScrollMetrics(
  scrollY: number,
  scrollHeight: number,
  viewportHeight: number,
): ScrollMetrics {
  const maxScroll = Math.max(0, scrollHeight - viewportHeight);
  if (maxScroll <= 0) {
    return { progress: 0, maxScroll: 0, atTop: true, atBottom: true };
  }
  const clampedY = Math.max(0, Math.min(scrollY, maxScroll));
  return {
    progress: clampedY / maxScroll,
    maxScroll,
    atTop: clampedY <= EDGE_TOLERANCE_PX,
    atBottom: clampedY >= maxScroll - EDGE_TOLERANCE_PX,
  };
}

function readWindowScrollMetrics(): ScrollMetrics {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return { progress: 0, maxScroll: 0, atTop: true, atBottom: true };
  }
  const doc = document.documentElement;
  const scrollHeight = Math.max(doc.scrollHeight, document.body?.scrollHeight ?? 0);
  const scrollY = window.scrollY || doc.scrollTop || 0;
  return computeScrollMetrics(scrollY, scrollHeight, window.innerHeight);
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * 主题设置页最右侧悬浮垂直进度条 + 直达顶部 / 直达底部快捷图标。
 * 支持点击轨道任意位置跳转，以及按住滑块实时拖拽滚动。
 */
export const ThemeScrollRail = memo(function ThemeScrollRail() {
  const [metrics, setMetrics] = useState<ScrollMetrics>(() => readWindowScrollMetrics());
  const [dragging, setDragging] = useState(false);
  const trackRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);

  const syncMetrics = useCallback(() => {
    if (rafRef.current != null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      setMetrics(readWindowScrollMetrics());
    });
  }, []);

  useEffect(() => {
    syncMetrics();
    window.addEventListener("scroll", syncMetrics, { passive: true });
    window.addEventListener("resize", syncMetrics, { passive: true });
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && document.body) {
      observer = new ResizeObserver(syncMetrics);
      observer.observe(document.body);
    }
    return () => {
      window.removeEventListener("scroll", syncMetrics);
      window.removeEventListener("resize", syncMetrics);
      observer?.disconnect();
      if (rafRef.current != null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [syncMetrics]);

  const scrollToRatio = useCallback((ratio: number, smooth: boolean) => {
    const clamped = Math.max(0, Math.min(1, ratio));
    const current = readWindowScrollMetrics();
    const targetY = Math.round(current.maxScroll * clamped);
    window.scrollTo({
      top: targetY,
      behavior: smooth && !prefersReducedMotion() ? "smooth" : "auto",
    });
  }, []);

  const ratioFromClientY = useCallback((clientY: number): number => {
    const track = trackRef.current;
    if (!track) return 0;
    const rect = track.getBoundingClientRect();
    if (rect.height <= 0) return 0;
    return Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
  }, []);

  const handleTrackPointerDown = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      if (event.button !== 0 && event.pointerType === "mouse") return;
      event.preventDefault();
      event.currentTarget.setPointerCapture?.(event.pointerId);
      setDragging(true);
      scrollToRatio(ratioFromClientY(event.clientY), false);
    },
    [ratioFromClientY, scrollToRatio],
  );

  const handleTrackPointerMove = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      if (!dragging) return;
      scrollToRatio(ratioFromClientY(event.clientY), false);
    },
    [dragging, ratioFromClientY, scrollToRatio],
  );

  const handleTrackPointerUp = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      if (!dragging) return;
      if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      setDragging(false);
    },
    [dragging],
  );

  if (metrics.maxScroll < MIN_SCROLLABLE_PX) {
    return null;
  }

  const pct = Math.round(metrics.progress * 100);

  return (
    <aside
      className={clsx("theme-scroll-rail", dragging && "is-dragging")}
      aria-label="页面滚动导航"
    >
      <button
        type="button"
        className={clsx("theme-scroll-rail-btn", metrics.atTop && "is-edge")}
        aria-label="回到顶部"
        title="回到顶部"
        disabled={metrics.atTop}
        onClick={() => scrollToRatio(0, true)}
      >
        <ArrowUpToLine size={14} strokeWidth={2.1} />
      </button>

      <div
        ref={trackRef}
        className="theme-scroll-rail-track-hit"
        role="slider"
        tabIndex={0}
        aria-label="页面阅读进度"
        aria-orientation="vertical"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        title={`当前滚动进度 ${pct}%（可点击或拖动）`}
        onPointerDown={handleTrackPointerDown}
        onPointerMove={handleTrackPointerMove}
        onPointerUp={handleTrackPointerUp}
        onPointerCancel={handleTrackPointerUp}
        onKeyDown={(event) => {
          if (event.key === "ArrowUp" || event.key === "PageUp") {
            event.preventDefault();
            scrollToRatio(metrics.progress - 0.12, true);
          } else if (event.key === "ArrowDown" || event.key === "PageDown") {
            event.preventDefault();
            scrollToRatio(metrics.progress + 0.12, true);
          } else if (event.key === "Home") {
            event.preventDefault();
            scrollToRatio(0, true);
          } else if (event.key === "End") {
            event.preventDefault();
            scrollToRatio(1, true);
          }
        }}
      >
        <div className="theme-scroll-rail-track">
          <div
            className="theme-scroll-rail-fill"
            style={{ height: `${pct}%` }}
          />
          <span
            className="theme-scroll-rail-thumb"
            style={{ top: `${pct}%` }}
            aria-hidden
          />
        </div>
      </div>

      <span className="theme-scroll-rail-pct tabular" aria-hidden>
        {pct}%
      </span>

      <button
        type="button"
        className={clsx("theme-scroll-rail-btn", metrics.atBottom && "is-edge")}
        aria-label="直达底部"
        title="直达底部"
        disabled={metrics.atBottom}
        onClick={() => scrollToRatio(1, true)}
      >
        <ArrowDownToLine size={14} strokeWidth={2.1} />
      </button>
    </aside>
  );
});
