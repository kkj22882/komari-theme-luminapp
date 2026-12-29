/**
 * 动态导入分块（lazy chunk）加载失败的自愈工具。
 *
 * 主题在 Komari 后台更新覆盖 dist/assets 后，已打开的旧标签页或被缓存的旧 index.html
 * 仍会引用旧哈希 JS 文件，点击懒加载路由/组件时浏览器会抛出
 * `Failed to fetch dynamically imported module`。
 * 这里在 30 秒冷却窗口内自动刷新一次以拉取最新清单，避免死循环刷新。
 */

const RELOAD_STORAGE_KEY = "komaritheme:chunk-reload-at";
const RELOAD_COOLDOWN_MS = 30_000;

const DYNAMIC_IMPORT_ERROR_PATTERNS = [
  /failed to fetch dynamically imported module/i,
  /importing a module script failed/i,
  /error loading dynamically imported module/i,
  /loading chunk [\d]+ failed/i,
  /chunkloaderror/i,
];

export function isDynamicImportError(error: unknown): boolean {
  if (!error) return false;
  const text =
    error instanceof Error
      ? `${error.name} ${error.message}`
      : typeof error === "string"
        ? error
        : "";
  if (!text) return false;
  return DYNAMIC_IMPORT_ERROR_PATTERNS.some((pattern) => pattern.test(text));
}

/**
 * 若确认是动态分块加载失败且不在冷却期内，触发一次整页重载并返回 true；
 * 否则返回 false，由 ErrorBoundary 渲染友好提示。
 */
export function tryRecoverChunkLoadError(
  error: unknown,
  options?: {
    now?: number;
    storage?: Pick<Storage, "getItem" | "setItem"> | null;
    reload?: () => void;
  },
): boolean {
  if (!isDynamicImportError(error)) return false;

  const now = options?.now ?? Date.now();
  const storage =
    options?.storage !== undefined
      ? options.storage
      : typeof window !== "undefined"
        ? window.sessionStorage
        : null;
  const reload =
    options?.reload ??
    (typeof window !== "undefined" ? () => window.location.reload() : null);

  if (!reload) return false;

  try {
    const raw = storage?.getItem(RELOAD_STORAGE_KEY);
    const last = raw ? Number(raw) : Number.NaN;
    if (Number.isFinite(last) && now - last >= 0 && now - last < RELOAD_COOLDOWN_MS) {
      return false;
    }
    storage?.setItem(RELOAD_STORAGE_KEY, String(now));
  } catch {
    // 隐私模式禁用 sessionStorage 时跳过自动刷新，防止潜在死循环。
    return false;
  }

  reload();
  return true;
}
