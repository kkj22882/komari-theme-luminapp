import { describe, expect, it } from "vitest";
import {
  buildModuleResetPatch,
  getThemeSettingModule,
  THEME_SETTING_MODULES,
} from "@/utils/themeBackup";
import {
  DEFAULT_THEME_SETTINGS,
  normalizeThemeSettings,
} from "@/utils/themeSettings";

describe("v1.2.0 展示偏好的归一化", () => {
  it("旧设置缺省时回退到 classic 与 bars，与默认设置一致", () => {
    const settings = normalizeThemeSettings({});
    expect(settings.cardSurfacePreset).toBe("classic");
    expect(settings.multiPingChartStyle).toBe("bars");
    expect(settings.cardSurfacePreset).toBe(DEFAULT_THEME_SETTINGS.cardSurfacePreset);
    expect(settings.multiPingChartStyle).toBe(DEFAULT_THEME_SETTINGS.multiPingChartStyle);
  });

  it("保留全部合法取值，未知值与非字符串回退默认值", () => {
    for (const preset of ["classic", "frost", "tint", "contrast"] as const) {
      expect(
        normalizeThemeSettings({ cardSurfacePreset: preset }).cardSurfacePreset,
      ).toBe(preset);
    }
    for (const style of ["bars", "sparkline"] as const) {
      expect(
        normalizeThemeSettings({ multiPingChartStyle: style }).multiPingChartStyle,
      ).toBe(style);
    }
    for (const invalid of ["glass", "SPARKLINE", 1, null, {}, ["tint"]]) {
      const settings = normalizeThemeSettings({
        cardSurfacePreset: invalid,
        multiPingChartStyle: invalid,
      } as never);
      expect(settings.cardSurfacePreset).toBe("classic");
      expect(settings.multiPingChartStyle).toBe("bars");
    }
  });
});

describe("v1.2.0 展示偏好的备份与模块重置", () => {
  it("cardSurfacePreset 只归入 appearance，multiPingChartStyle 只归入 home", () => {
    const ownersOf = (key: string) =>
      THEME_SETTING_MODULES.filter((module) =>
        (module.keys as readonly string[]).includes(key),
      ).map((module) => module.id);
    expect(ownersOf("cardSurfacePreset")).toEqual(["appearance"]);
    expect(ownersOf("multiPingChartStyle")).toEqual(["home"]);
    expect(getThemeSettingModule("appearance")?.keys).toContain("cardSurfacePreset");
    expect(getThemeSettingModule("home")?.keys).toContain("multiPingChartStyle");
  });

  it("按模块恢复默认时包含新的展示偏好", () => {
    expect(buildModuleResetPatch("appearance").cardSurfacePreset).toBe("classic");
    expect(buildModuleResetPatch("home").multiPingChartStyle).toBe("bars");
  });
});
