import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CARD_SURFACE_PRESET_IDS,
  CARD_SURFACE_PRESET_OPTIONS,
  CARD_SURFACE_STORAGE_KEY,
  DEFAULT_CARD_SURFACE_PRESET,
  DEFAULT_MULTI_PING_CHART_STYLE,
  MULTI_PING_CHART_STYLES,
  MULTI_PING_CHART_STYLE_OPTIONS,
  applyCardSurfacePreset,
  isCardSurfacePreset,
  normalizeCardSurfacePreset,
  normalizeMultiPingChartStyle,
  planCardSurfacePresetSync,
} from "@/utils/surfacePresets";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("surfacePresets defaults", () => {
  it("默认表面预设为 classic，默认图表样式为 bars", () => {
    expect(DEFAULT_CARD_SURFACE_PRESET).toBe("classic");
    expect(DEFAULT_MULTI_PING_CHART_STYLE).toBe("bars");
  });

  it("暴露稳定的本地存储键", () => {
    expect(CARD_SURFACE_STORAGE_KEY).toBe("komaritheme:surface");
  });

  it("预设 ID 覆盖四个表面预设，图表样式覆盖两种样式", () => {
    expect([...CARD_SURFACE_PRESET_IDS].sort()).toEqual(
      ["classic", "contrast", "frost", "tint"].sort(),
    );
    expect([...MULTI_PING_CHART_STYLES].sort()).toEqual(["bars", "sparkline"].sort());
  });
});

describe("isCardSurfacePreset", () => {
  it("接受全部四个合法表面预设", () => {
    for (const preset of ["classic", "frost", "tint", "contrast"]) {
      expect(isCardSurfacePreset(preset)).toBe(true);
    }
  });

  it("拒绝未知值、大小写变体与非字符串", () => {
    for (const value of [
      "unknown",
      "CLASSIC",
      "Classic",
      "",
      " classic",
      "classic ",
      null,
      undefined,
      0,
      1,
      false,
      {},
      [],
      ["classic"],
      { value: "classic" },
    ]) {
      expect(isCardSurfacePreset(value)).toBe(false);
      expect(normalizeCardSurfacePreset(value)).toBe(DEFAULT_CARD_SURFACE_PRESET);
    }
  });

  it("合法值归一化后保持原值", () => {
    expect(normalizeCardSurfacePreset("classic")).toBe("classic");
    expect(normalizeCardSurfacePreset("frost")).toBe("frost");
    expect(normalizeCardSurfacePreset("tint")).toBe("tint");
    expect(normalizeCardSurfacePreset("contrast")).toBe("contrast");
  });
});

describe("normalizeMultiPingChartStyle", () => {
  it("接受 bars 与 sparkline", () => {
    expect(normalizeMultiPingChartStyle("bars")).toBe("bars");
    expect(normalizeMultiPingChartStyle("sparkline")).toBe("sparkline");
  });

  it("未知值、类型错误与大小写变体回退到 bars", () => {
    for (const value of [
      "line",
      "SPARKLINE",
      "Sparkline",
      " sparkline",
      "",
      null,
      undefined,
      0,
      true,
      {},
      ["sparkline"],
      { value: "sparkline" },
    ]) {
      expect(normalizeMultiPingChartStyle(value)).toBe(DEFAULT_MULTI_PING_CHART_STYLE);
    }
  });
});

describe("选项列表", () => {
  it("表面预设选项与合法 ID 一一对应，且标签与描述非空唯一", () => {
    expect(CARD_SURFACE_PRESET_OPTIONS.map((option) => option.value)).toEqual([
      ...CARD_SURFACE_PRESET_IDS,
    ]);
    expect(new Set(CARD_SURFACE_PRESET_OPTIONS.map((option) => option.value)).size).toBe(
      CARD_SURFACE_PRESET_IDS.length,
    );
    expect(new Set(CARD_SURFACE_PRESET_OPTIONS.map((option) => option.label)).size).toBe(
      CARD_SURFACE_PRESET_OPTIONS.length,
    );
    for (const option of CARD_SURFACE_PRESET_OPTIONS) {
      expect(isCardSurfacePreset(option.value)).toBe(true);
      expect(option.label.trim().length).toBeGreaterThan(0);
      expect(option.description.trim().length).toBeGreaterThan(0);
    }
  });

  it("图表样式选项与合法样式一一对应，且标签非空", () => {
    expect(MULTI_PING_CHART_STYLE_OPTIONS.map((option) => option.value)).toEqual([
      ...MULTI_PING_CHART_STYLES,
    ]);
    for (const option of MULTI_PING_CHART_STYLE_OPTIONS) {
      expect(MULTI_PING_CHART_STYLES).toContain(option.value);
      expect(option.label.trim().length).toBeGreaterThan(0);
    }
  });
});

describe("applyCardSurfacePreset", () => {
  it("在 node 环境（无 document）调用不会抛错，无论入参是否合法", () => {
    expect(typeof document).toBe("undefined");
    expect(() => applyCardSurfacePreset("classic")).not.toThrow();
    expect(() => applyCardSurfacePreset("frost")).not.toThrow();
    expect(() => applyCardSurfacePreset("tint")).not.toThrow();
    expect(() => applyCardSurfacePreset("contrast")).not.toThrow();
    expect(() => applyCardSurfacePreset("garbage")).not.toThrow();
    expect(() => applyCardSurfacePreset(null)).not.toThrow();
    expect(() => applyCardSurfacePreset(undefined)).not.toThrow();
  });
});

describe("applyCardSurfacePreset DOM 与存储", () => {
  function stubSurfaceDom() {
    const setAttribute = vi.fn();
    const removeAttribute = vi.fn();
    const setItem = vi.fn();
    vi.stubGlobal("document", {
      documentElement: { setAttribute, removeAttribute },
    });
    vi.stubGlobal("window", { localStorage: { setItem } });
    return { setAttribute, removeAttribute, setItem };
  }

  it("classic 移除属性，并默认把 classic 写入首帧提示", () => {
    const dom = stubSurfaceDom();
    applyCardSurfacePreset("classic");
    expect(dom.removeAttribute).toHaveBeenCalledWith("data-card-surface");
    expect(dom.setAttribute).not.toHaveBeenCalled();
    expect(dom.setItem).toHaveBeenCalledWith(CARD_SURFACE_STORAGE_KEY, "classic");
  });

  it("非经典预设置属性并持久化，非法值回退为 classic", () => {
    const dom = stubSurfaceDom();
    applyCardSurfacePreset("frost");
    expect(dom.setAttribute).toHaveBeenCalledWith("data-card-surface", "frost");
    expect(dom.setItem).toHaveBeenLastCalledWith(CARD_SURFACE_STORAGE_KEY, "frost");

    applyCardSurfacePreset("not-a-preset");
    expect(dom.removeAttribute).toHaveBeenCalledWith("data-card-surface");
    expect(dom.setItem).toHaveBeenLastCalledWith(CARD_SURFACE_STORAGE_KEY, "classic");
  });

  it("persist=false 只改当前页面 DOM，不覆盖已保存的首帧提示", () => {
    const dom = stubSurfaceDom();
    applyCardSurfacePreset("tint", { persist: false });
    expect(dom.setAttribute).toHaveBeenCalledWith("data-card-surface", "tint");
    expect(dom.setItem).not.toHaveBeenCalled();
  });
});

describe("planCardSurfacePresetSync", () => {
  const base = {
    cardSurfacePreset: "frost" as const,
    isReady: false,
    isError: false,
    isPreviewDraft: false,
  };

  it("config 尚未到达时不应用，保留内联脚本的首帧属性与存储提示", () => {
    expect(planCardSurfacePresetSync(base)).toBeNull();
  });

  it("正常 ready 时应用并持久化", () => {
    expect(
      planCardSurfacePresetSync({ ...base, isReady: true }),
    ).toEqual({ preset: "frost", persist: true });
  });

  it("草稿预览应用预设但不持久化；配置读取失败时只更新 DOM", () => {
    expect(
      planCardSurfacePresetSync({
        ...base,
        isReady: true,
        isPreviewDraft: true,
      }),
    ).toEqual({ preset: "frost", persist: false });
    expect(
      planCardSurfacePresetSync({ ...base, isReady: true, isError: true }),
    ).toEqual({ preset: "frost", persist: false });
  });
});
