import { useEffect, useRef, useState, type ReactNode } from "react";

const PREMOUNT_MARGIN = "480px 0px";

/**
 * 卡片进入视口附近才挂载：避免首页一次性创建全部卡片内部的 Canvas、observer 与订阅。
 * 首次挂载后保留组件树，避免来回滚动时反复重建图表和丢失悬浮状态。
 */
export function DeferredNodeMount({
  children,
  fallback,
  eager = false,
}: {
  children: ReactNode;
  fallback: ReactNode;
  eager?: boolean;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(eager);

  useEffect(() => {
    if (mounted) return;
    const container = containerRef.current;
    if (!container) return;
    if (typeof IntersectionObserver === "undefined") {
      setMounted(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setMounted(true);
          observer.disconnect();
        }
      },
      { rootMargin: PREMOUNT_MARGIN },
    );
    observer.observe(container);
    return () => observer.disconnect();
  }, [mounted]);

  return (
    <div ref={containerRef} className="min-w-0">
      {mounted ? children : <div aria-hidden>{fallback}</div>}
    </div>
  );
}
