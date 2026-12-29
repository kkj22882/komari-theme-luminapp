import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildModuleResetPatch,
  buildThemeBackup,
  deleteThemePreset,
  diffThemeSettings,
  parseThemeBackup,
  readThemePresets,
  saveThemePreset,
  THEME_BACKUP_FORMAT,
} from "@/utils/themeBackup";

function createStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  };
}

beforeEach(() => {
  vi.stubGlobal("window", { localStorage: createStorage() });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("theme settings backup", () => {
  it("round-trips exported settings with a format marker", () => {
    const settings = { defaultAppearance: "dark", nested: { keep: true } };
    const parsed = parseThemeBackup(buildThemeBackup(settings));
    expect(parsed.settings).toEqual(settings);
    expect(parsed.warnings).toEqual([]);
  });

  it("accepts a raw settings object with a warning", () => {
    const parsed = parseThemeBackup('{"surfaceOpacity": 80}');
    expect(parsed.settings).toEqual({ surfaceOpacity: 80 });
    expect(parsed.warnings).toHaveLength(1);
  });

  it("rejects invalid JSON, wrong formats and unsafe-only payloads", () => {
    expect(() => parseThemeBackup("not json")).toThrow("不是有效的 JSON");
    expect(() =>
      parseThemeBackup(
        JSON.stringify({ format: "something-else", settings: { a: 1 } }),
      ),
    ).toThrow("不是 LuminaPP");
    expect(() =>
      parseThemeBackup(
        JSON.stringify({
          format: THEME_BACKUP_FORMAT,
          version: 1,
          settings: { __proto__: { polluted: true } },
        }).replace('"__proto__"', '"__proto__"'),
      ),
    ).toThrow("没有可导入");
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
  });

  it("reports top-level additions, changes, removals and unchanged keys", () => {
    expect(
      diffThemeSettings(
        { keep: true, change: 1, remove: "old" },
        { keep: true, change: 2, add: "new" },
      ),
    ).toEqual({
      added: ["add"],
      changed: ["change"],
      removed: ["remove"],
      unchanged: ["keep"],
    });
  });

  it("builds a clone-only default patch for a module", () => {
    const patch = buildModuleResetPatch("probes");
    expect(patch.routeProbeResults).toEqual({});
    expect(patch.unlockResults).toEqual({});
    expect(patch.routeProbeAutoEnabled).toBe(true);
    (patch.routeProbeResults as Record<string, unknown>).tampered = true;
    expect(buildModuleResetPatch("probes").routeProbeResults).toEqual({});
  });
});

describe("theme presets", () => {
  it("saves, reads and deletes presets in localStorage", () => {
    const saved = saveThemePreset("  Night mode  ", { defaultAppearance: "dark" });
    expect(saved).toHaveLength(1);
    expect(saved[0]?.name).toBe("Night mode");
    expect(readThemePresets()[0]?.settings).toEqual({ defaultAppearance: "dark" });

    const afterDelete = deleteThemePreset(saved[0]!.id);
    expect(afterDelete).toEqual([]);
    expect(readThemePresets()).toEqual([]);
  });

  it("requires a non-empty preset name", () => {
    expect(() => saveThemePreset("   ", {})).toThrow("预设名称");
  });
});
