import { describe, expect, it } from "vitest";
import { computeScrollMetrics } from "../ThemeScrollRail";

describe("computeScrollMetrics", () => {
  it("不可滚动页面返回 0 进度且同时处于顶部与底部", () => {
    expect(computeScrollMetrics(0, 800, 900)).toEqual({
      progress: 0,
      maxScroll: 0,
      atTop: true,
      atBottom: true,
    });
  });

  it("在顶部、中部、底部及越界位置给出精确进度与边界状态", () => {
    expect(computeScrollMetrics(0, 3000, 1000)).toEqual({
      progress: 0,
      maxScroll: 2000,
      atTop: true,
      atBottom: false,
    });

    expect(computeScrollMetrics(1000, 3000, 1000)).toEqual({
      progress: 0.5,
      maxScroll: 2000,
      atTop: false,
      atBottom: false,
    });

    expect(computeScrollMetrics(2000, 3000, 1000)).toEqual({
      progress: 1,
      maxScroll: 2000,
      atTop: false,
      atBottom: true,
    });

    expect(computeScrollMetrics(2500, 3000, 1000)).toEqual({
      progress: 1,
      maxScroll: 2000,
      atTop: false,
      atBottom: true,
    });
  });
});
