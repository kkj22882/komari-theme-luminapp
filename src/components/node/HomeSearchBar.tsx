import { useEffect, useRef } from "react";
import { GitCompareArrows, Search, Star, X } from "lucide-react";
import { Link } from "react-router-dom";
import { clsx } from "clsx";

type ShortcutKeyEvent = Pick<
  KeyboardEvent,
  "key" | "ctrlKey" | "metaKey" | "altKey" | "isComposing" | "defaultPrevented"
> & { repeat?: boolean };

/** 焦点位于可编辑控件时，`/` 应当输入字符而不是抢占为搜索快捷键。 */
export function isEditableKeyboardTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== "object") return false;
  const candidate = target as { tagName?: unknown; isContentEditable?: unknown };
  const tag = typeof candidate.tagName === "string" ? candidate.tagName.toLowerCase() : "";
  if (tag === "input" || tag === "textarea" || tag === "select") return true;
  return candidate.isContentEditable === true;
}

/** `/` 聚焦首页搜索框的判定：无修饰键、非输入法组合、焦点不在输入控件。 */
export function shouldFocusHomeSearch(
  event: ShortcutKeyEvent,
  target: EventTarget | null,
): boolean {
  return (
    event.key === "/" &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    !event.repeat &&
    !event.isComposing &&
    !event.defaultPrevented &&
    !isEditableKeyboardTarget(target)
  );
}

export function HomeSearchBar({
  query,
  onQueryChange,
  favoritesOnly,
  onToggleFavoritesOnly,
  favoritesCount,
  matchedCount,
  totalCount,
  showCompareLink = true,
  compareHref = "/compare",
}: {
  query: string;
  onQueryChange: (value: string) => void;
  favoritesOnly: boolean;
  onToggleFavoritesOnly: () => void;
  favoritesCount: number;
  matchedCount: number;
  totalCount: number;
  showCompareLink?: boolean;
  compareHref?: string;
}) {
  const hasFilter = query.trim().length > 0 || favoritesOnly;
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const input = inputRef.current;
      if (!input) return;
      if (shouldFocusHomeSearch(event, event.target)) {
        // 任何对话框/弹层（如事件中心、续费提醒）打开时都不把焦点拉回背景搜索框；
        // 部分首页弹层只带 role="dialog"，因此不能只看 aria-modal。
        if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
        event.preventDefault();
        input.focus();
        input.select();
        return;
      }
      if (event.isComposing || event.defaultPrevented) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === "Escape" && event.target === input) {
        event.preventDefault();
        if (query.length > 0) onQueryChange("");
        input.blur();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [query, onQueryChange]);

  return (
    <div className="home-search-bar" role="search" aria-label="节点检索与快捷工具">
      <div className="home-search-input-wrap">
        <Search size={14} className="home-search-icon" aria-hidden />
        <input
          ref={inputRef}
          type="search"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder="搜索节点名、地区、分组、标签或备注…"
          aria-label="搜索节点"
          className="home-search-input"
        />
        {query && (
          <button
            type="button"
            onClick={() => onQueryChange("")}
            aria-label="清空搜索关键词"
            className="home-search-clear"
          >
            <X size={13} />
          </button>
        )}
      </div>

      <button
        type="button"
        onClick={onToggleFavoritesOnly}
        aria-pressed={favoritesOnly}
        title={favoritesOnly ? "点击显示全部节点" : "仅查看已收藏节点"}
        className={clsx("home-search-pill", favoritesOnly && "is-active")}
      >
        <Star size={13} fill={favoritesOnly ? "currentColor" : "none"} />
        <span>收藏{favoritesCount > 0 ? ` ${favoritesCount}` : ""}</span>
      </button>

      {showCompareLink && totalCount >= 2 && (
        <Link
          to={compareHref}
          className="home-search-pill"
          title="打开多 VPS 横向对比工作台"
        >
          <GitCompareArrows size={13} />
          <span>对比</span>
        </Link>
      )}

      {hasFilter && (
        <span className="home-search-count tabular" aria-live="polite">
          {matchedCount} / {totalCount}
        </span>
      )}
    </div>
  );
}
