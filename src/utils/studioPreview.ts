/**
 * 主题设置草稿即时预览工具：
 * - 设置页将未保存的草稿写入 sessionStorage，并以 `/?preview_draft=1` 打开首页。
 * - 仅在当前浏览器会话且 URL 显式携带 `preview_draft=1` 时生效，绝不影响线上访客。
 */
import type { ThemeSettings } from "@/types/komari";

export const STUDIO_PREVIEW_PARAM = "preview_draft";
const STUDIO_PREVIEW_STORAGE_KEY = "luminapp:studio-preview-draft:v1";

export function isStudioPreviewUrl(search?: string): boolean {
  const raw =
    typeof search === "string"
      ? search
      : typeof window !== "undefined"
        ? window.location.search
        : "";
  if (!raw) return false;
  const params = new URLSearchParams(raw);
  return params.get(STUDIO_PREVIEW_PARAM) === "1";
}

export function writeStudioPreviewDraft(draft: ThemeSettings): boolean {
  if (typeof window === "undefined") return false;
  try {
    window.sessionStorage.setItem(STUDIO_PREVIEW_STORAGE_KEY, JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}

export function readStudioPreviewDraft(): ThemeSettings | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(STUDIO_PREVIEW_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed as ThemeSettings;
  } catch {
    return null;
  }
}

export function clearStudioPreviewDraft(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(STUDIO_PREVIEW_STORAGE_KEY);
  } catch {
    // 静默忽略隐私模式存储受限
  }
}

export function buildStudioPreviewUrl(): string {
  return `/?${STUDIO_PREVIEW_PARAM}=1`;
}
