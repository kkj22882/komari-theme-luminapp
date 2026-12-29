import { useCallback, useSyncExternalStore } from "react";

const FAVORITES_STORAGE_KEY = "luminapp:node-favorites:v1";

type Listener = () => void;
const listeners = new Set<Listener>();
let cachedRaw: string | null | undefined;
let cachedList: readonly string[] = [];
let cachedSet: ReadonlySet<string> = new Set();
let storageListening = false;

function syncCacheFromStorage(): void {
  if (typeof window === "undefined") return;
  try {
    const raw = window.localStorage.getItem(FAVORITES_STORAGE_KEY);
    if (raw === cachedRaw) return;
    cachedRaw = raw;
    if (!raw) {
      cachedList = [];
      cachedSet = new Set();
      return;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      cachedList = [];
      cachedSet = new Set();
      return;
    }
    const seen = new Set<string>();
    const next: string[] = [];
    for (const item of parsed) {
      if (typeof item !== "string") continue;
      const trimmed = item.trim();
      if (!trimmed || seen.has(trimmed)) continue;
      seen.add(trimmed);
      next.push(trimmed);
    }
    cachedList = next;
    cachedSet = seen;
  } catch {
    cachedRaw = null;
    cachedList = [];
    cachedSet = new Set();
  }
}

function readFavorites(): readonly string[] {
  syncCacheFromStorage();
  return cachedList;
}

function readFavoriteSet(): ReadonlySet<string> {
  syncCacheFromStorage();
  return cachedSet;
}

function writeFavorites(next: readonly string[]) {
  const unique = [...new Set(next.map((item) => item.trim()).filter(Boolean))];
  const serialized = JSON.stringify(unique);
  cachedRaw = serialized;
  cachedList = unique;
  cachedSet = new Set(unique);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(FAVORITES_STORAGE_KEY, serialized);
    } catch {
      // 隐私模式或空间不足时仅保留内存状态
    }
  }
  for (const listener of listeners) listener();
}

function handleStorageEvent(event: StorageEvent) {
  if (event.key !== FAVORITES_STORAGE_KEY) return;
  cachedRaw = undefined;
  for (const listener of listeners) listener();
}

function subscribe(listener: Listener) {
  listeners.add(listener);
  if (!storageListening && typeof window !== "undefined") {
    storageListening = true;
    window.addEventListener("storage", handleStorageEvent);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && storageListening && typeof window !== "undefined") {
      storageListening = false;
      window.removeEventListener("storage", handleStorageEvent);
    }
  };
}

export function toggleFavoriteNodeUuid(uuid: string): boolean {
  const trimmed = uuid.trim();
  if (!trimmed) return false;
  const current = readFavorites();
  const exists = readFavoriteSet().has(trimmed);
  const next = exists
    ? current.filter((item) => item !== trimmed)
    : [...current, trimmed];
  writeFavorites(next);
  return !exists;
}

export function clearFavoriteNodeUuids(): void {
  writeFavorites([]);
}

export function useNodeFavorites() {
  const favorites = useSyncExternalStore(subscribe, readFavorites, () => []);
  const toggle = useCallback((uuid: string) => toggleFavoriteNodeUuid(uuid), []);
  const clear = useCallback(() => clearFavoriteNodeUuids(), []);
  return {
    favorites,
    count: favorites.length,
    isFavorite: useCallback((uuid: string) => readFavoriteSet().has(uuid), []),
    toggle,
    clear,
  };
}

/**
 * 精准按节点 UUID 订阅布尔值快照：
 * 切换某台节点的收藏状态时，仅该张卡片的星标按钮重渲，其余 N-1 张卡片零重渲。
 */
export function useIsNodeFavorite(uuid: string): boolean {
  const getSnapshot = useCallback(() => readFavoriteSet().has(uuid), [uuid]);
  return useSyncExternalStore(subscribe, getSnapshot, () => false);
}
