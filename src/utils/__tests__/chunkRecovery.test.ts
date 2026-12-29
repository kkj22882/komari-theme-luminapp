import { describe, expect, it, vi } from "vitest";
import {
  isDynamicImportError,
  tryRecoverChunkLoadError,
} from "@/utils/chunkRecovery";

function memoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };
}

describe("chunkRecovery", () => {
  it("recognizes browser dynamic import failure messages", () => {
    expect(
      isDynamicImportError(
        new TypeError("Failed to fetch dynamically imported module: https://example.com/assets/Instance-abc.js"),
      ),
    ).toBe(true);
    expect(isDynamicImportError(new Error("Importing a module script failed."))).toBe(true);
    expect(isDynamicImportError(new Error("Network error"))).toBe(false);
    expect(isDynamicImportError(null)).toBe(false);
  });

  it("reloads once and enforces a 30s cooldown to prevent infinite reload loops", () => {
    const storage = memoryStorage();
    const reload = vi.fn();
    const err = new TypeError("Failed to fetch dynamically imported module: /assets/x.js");

    expect(tryRecoverChunkLoadError(err, { now: 100_000, storage, reload })).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);

    // 30 秒内再次失败不再刷新，避免无限循环。
    expect(tryRecoverChunkLoadError(err, { now: 115_000, storage, reload })).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);

    // 超过 30 秒后允许再次自愈。
    expect(tryRecoverChunkLoadError(err, { now: 135_000, storage, reload })).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it("ignores non-chunk errors", () => {
    const storage = memoryStorage();
    const reload = vi.fn();
    expect(tryRecoverChunkLoadError(new Error("boom"), { now: 100_000, storage, reload })).toBe(
      false,
    );
    expect(reload).not.toHaveBeenCalled();
  });
});
