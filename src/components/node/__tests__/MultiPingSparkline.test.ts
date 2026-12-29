import { describe, expect, it } from "vitest";
import type { PingOverviewBucket } from "@/types/komari";
import {
  buildSmoothSparklinePath,
  computeCenteredSparklineRanges,
  computeSparklineRange,
  extractSparklineSeries,
} from "../MultiPingSparkline";

function makeBucket(overrides: Partial<PingOverviewBucket> = {}): PingOverviewBucket {
  return {
    index: 0,
    value: null,
    loss: null,
    total: 0,
    lost: 0,
    startAt: null,
    endAt: null,
    ...overrides,
  };
}

describe("extractSparklineSeries (latency)", () => {
  it("有效值组成单一线段并给出 min/max 与原始桶索引", () => {
    const buckets = [
      makeBucket({ index: 0, value: 12 }),
      makeBucket({ index: 1, value: 8 }),
      makeBucket({ index: 2, value: 30 }),
    ];
    const series = extractSparklineSeries(buckets, "latency");
    expect(series.segments).toEqual([
      [
        { index: 0, value: 12 },
        { index: 1, value: 8 },
        { index: 2, value: 30 },
      ],
    ]);
    expect(series.min).toBe(8);
    expect(series.max).toBe(30);
  });

  it("null 值断开线段且不把空洞当作 0 计入", () => {
    const buckets = [
      makeBucket({ index: 0, value: 10 }),
      makeBucket({ index: 1, value: null }),
      makeBucket({ index: 2, value: 20 }),
      makeBucket({ index: 3, value: 30 }),
      makeBucket({ index: 4, value: null }),
      makeBucket({ index: 5, value: 40 }),
    ];
    const series = extractSparklineSeries(buckets, "latency");
    expect(series.segments).toEqual([
      [{ index: 0, value: 10 }],
      [
        { index: 2, value: 20 },
        { index: 3, value: 30 },
      ],
      [{ index: 5, value: 40 }],
    ]);
    expect(series.min).toBe(10);
    expect(series.max).toBe(40);
  });

  it("延迟 0 是有效值（>= 0），负值与非有限值不画", () => {
    const zero = extractSparklineSeries(
      [makeBucket({ value: 0 }), makeBucket({ value: 5 })],
      "latency",
    );
    expect(zero.segments).toEqual([
      [
        { index: 0, value: 0 },
        { index: 1, value: 5 },
      ],
    ]);
    expect(zero.min).toBe(0);
    expect(zero.max).toBe(5);

    const invalid = extractSparklineSeries(
      [
        makeBucket({ value: -1 }),
        makeBucket({ value: Number.NaN }),
        makeBucket({ value: Number.POSITIVE_INFINITY }),
        makeBucket({ value: 7 }),
      ],
      "latency",
    );
    expect(invalid.segments).toEqual([[{ index: 3, value: 7 }]]);
    expect(invalid.min).toBe(7);
    expect(invalid.max).toBe(7);
  });

  it("延迟取数只看 value，不受 total 为 0 影响", () => {
    const buckets = [
      makeBucket({ value: 12, total: 0 }),
      makeBucket({ value: 18, total: 2 }),
    ];
    const series = extractSparklineSeries(buckets, "latency");
    expect(series.segments).toEqual([
      [
        { index: 0, value: 12 },
        { index: 1, value: 18 },
      ],
    ]);
    expect(series.min).toBe(12);
    expect(series.max).toBe(18);
  });

  it("全部值相等时仍保留线段与相同的 min/max", () => {
    const buckets = [5, 5, 5].map((value) => makeBucket({ value }));
    const series = extractSparklineSeries(buckets, "latency");
    expect(series.segments).toEqual([
      [
        { index: 0, value: 5 },
        { index: 1, value: 5 },
        { index: 2, value: 5 },
      ],
    ]);
    expect(series.min).toBe(5);
    expect(series.max).toBe(5);
  });

  it("单个有效点生成单点线段", () => {
    const buckets = [
      makeBucket({ value: null }),
      makeBucket({ value: 7 }),
      makeBucket({ value: null }),
    ];
    const series = extractSparklineSeries(buckets, "latency");
    expect(series.segments).toEqual([[{ index: 1, value: 7 }]]);
    expect(series.min).toBe(7);
    expect(series.max).toBe(7);
  });

  it("空桶数组与全空桶不产生任何点", () => {
    const empty = extractSparklineSeries([], "latency");
    expect(empty.segments).toEqual([]);
    expect(empty.min).toBeNull();
    expect(empty.max).toBeNull();

    const allNull = extractSparklineSeries(
      [makeBucket(), makeBucket(), makeBucket()],
      "latency",
    );
    expect(allNull.segments).toEqual([]);
    expect(allNull.min).toBeNull();
    expect(allNull.max).toBeNull();
  });
});

describe("extractSparklineSeries (loss)", () => {
  it("total > 0 的丢包值组成线段并支持 0 丢包", () => {
    const buckets = [
      makeBucket({ loss: 0, total: 3, lost: 0 }),
      makeBucket({ loss: 25, total: 4, lost: 1 }),
      makeBucket({ loss: 50, total: 2, lost: 1 }),
    ];
    const series = extractSparklineSeries(buckets, "loss");
    expect(series.segments).toEqual([
      [
        { index: 0, value: 0 },
        { index: 1, value: 25 },
        { index: 2, value: 50 },
      ],
    ]);
    expect(series.min).toBe(0);
    expect(series.max).toBe(50);
  });

  it("total 为 0 的零样本桶断开线段，不会把无样本当作 0 丢包", () => {
    const buckets = [
      makeBucket({ loss: 10, total: 5 }),
      makeBucket({ loss: 0, total: 0 }),
      makeBucket({ loss: 20, total: 5 }),
      makeBucket({ loss: null, total: 0 }),
      makeBucket({ loss: 30, total: 5 }),
    ];
    const series = extractSparklineSeries(buckets, "loss");
    expect(series.segments).toEqual([
      [{ index: 0, value: 10 }],
      [{ index: 2, value: 20 }],
      [{ index: 4, value: 30 }],
    ]);
    expect(series.min).toBe(10);
    expect(series.max).toBe(30);
  });

  it("loss 为 null 或非有限值时断开线段", () => {
    const buckets = [
      makeBucket({ loss: null, total: 5 }),
      makeBucket({ loss: Number.NaN, total: 5 }),
      makeBucket({ loss: Number.POSITIVE_INFINITY, total: 5 }),
      makeBucket({ loss: 5, total: 5 }),
    ];
    const series = extractSparklineSeries(buckets, "loss");
    expect(series.segments).toEqual([[{ index: 3, value: 5 }]]);
    expect(series.min).toBe(5);
    expect(series.max).toBe(5);
  });

  it("全部丢包为 0 时保留线段且 min/max 同为 0", () => {
    const buckets = [0, 0].map((loss) => makeBucket({ loss, total: 2 }));
    const series = extractSparklineSeries(buckets, "loss");
    expect(series.segments).toEqual([
      [
        { index: 0, value: 0 },
        { index: 1, value: 0 },
      ],
    ]);
    expect(series.min).toBe(0);
    expect(series.max).toBe(0);
  });

  it("空桶数组不产生任何点", () => {
    const empty = extractSparklineSeries([], "loss");
    expect(empty.segments).toEqual([]);
    expect(empty.min).toBeNull();
    expect(empty.max).toBeNull();
  });
});

describe("extractSparklineSeries active accessor", () => {
  it("active(index) 准确报告有值桶，越界与负索引为 false", () => {
    const buckets = [
      makeBucket({ index: 0, value: 10, loss: 1, total: 4 }),
      makeBucket({ index: 1, value: null, loss: 0, total: 0 }),
      makeBucket({ index: 2, value: 20, loss: 2, total: 4 }),
    ];
    const latency = extractSparklineSeries(buckets, "latency");
    expect(latency.active(0)).toBe(true);
    expect(latency.active(1)).toBe(false);
    expect(latency.active(2)).toBe(true);
    expect(latency.active(-1)).toBe(false);
    expect(latency.active(3)).toBe(false);
    expect(latency.active(Number.NaN)).toBe(false);

    const loss = extractSparklineSeries(buckets, "loss");
    expect(loss.active(0)).toBe(true);
    expect(loss.active(1)).toBe(false);
    expect(loss.active(2)).toBe(true);
    expect(loss.active(-1)).toBe(false);
    expect(loss.active(3)).toBe(false);
  });

  it("空数组的 active 对任意索引均返回 false", () => {
    const empty = extractSparklineSeries([], "latency");
    expect(empty.active(0)).toBe(false);
    expect(empty.active(-1)).toBe(false);
    expect(empty.active(100)).toBe(false);
  });
});

function parseCubicPath(path: string) {
  const numbers = (path.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
  const start = { x: numbers[0], y: numbers[1] };
  const cubics: Array<{
    controlX1: number;
    controlY1: number;
    controlX2: number;
    controlY2: number;
    endX: number;
    endY: number;
  }> = [];
  for (let i = 2; i + 5 < numbers.length; i += 6) {
    cubics.push({
      controlX1: numbers[i],
      controlY1: numbers[i + 1],
      controlX2: numbers[i + 2],
      controlY2: numbers[i + 3],
      endX: numbers[i + 4],
      endY: numbers[i + 5],
    });
  }
  return { start, cubics };
}

describe("buildSmoothSparklinePath", () => {
  it("连续点生成一条 M 开头的三次曲线，逐点经过采样点", () => {
    const points = [10, 22, 12, 20, 8].map((y, index) => ({ x: index * 12, y }));
    const path = buildSmoothSparklinePath(points);

    expect(path.startsWith("M ")).toBe(true);
    expect(path.match(/\bM\b/g)).toHaveLength(1);
    const { start, cubics } = parseCubicPath(path);
    expect(start.x).toBeCloseTo(points[0].x, 2);
    expect(start.y).toBeCloseTo(points[0].y, 2);
    expect(cubics).toHaveLength(points.length - 1);
    cubics.forEach((cubic, index) => {
      expect(cubic.endX).toBeCloseTo(points[index + 1].x, 2);
      expect(cubic.endY).toBeCloseTo(points[index + 1].y, 2);
    });
  });

  it("每个区间的控制点都不超出两端采样值的范围，平滑不制造虚假峰谷", () => {
    for (const ys of [
      [10, 22, 12, 20, 8],
      [0, 2, 10, 11, 24],
      [20, 20, 2, 2, 20],
    ]) {
      const points = ys.map((y, index) => ({ x: index * 15, y }));
      const { cubics } = parseCubicPath(buildSmoothSparklinePath(points));
      cubics.forEach((cubic, index) => {
        const low = Math.min(points[index].y, points[index + 1].y) - 0.011;
        const high = Math.max(points[index].y, points[index + 1].y) + 0.011;
        expect(cubic.controlY1).toBeGreaterThanOrEqual(low);
        expect(cubic.controlY1).toBeLessThanOrEqual(high);
        expect(cubic.controlY2).toBeGreaterThanOrEqual(low);
        expect(cubic.controlY2).toBeLessThanOrEqual(high);
      });
    }
  });

  it("两个点退化为一段直线，单点和空输入不产生曲线", () => {
    const straight = buildSmoothSparklinePath([
      { x: 0, y: 10 },
      { x: 30, y: 20 },
    ]);
    expect(straight.match(/\bM\b/g)).toHaveLength(1);
    expect(straight.match(/\bC\b/g)).toHaveLength(1);
    const { cubics } = parseCubicPath(straight);
    expect(cubics[0].controlY1).toBeCloseTo(10 + 10 / 3, 2);
    expect(cubics[0].controlY2).toBeCloseTo(20 - 10 / 3, 2);

    expect(buildSmoothSparklinePath([{ x: 12, y: 5 }])).toBe("M 12 5");
    expect(buildSmoothSparklinePath([])).toBe("");
  });
});

describe("computeSparklineRange", () => {
  it("多条线路一起求全局跨度时取整体数据最值，跨度足够时不额外缩放", () => {
    const first = extractSparklineSeries(
      [makeBucket({ value: 153 }), makeBucket({ value: 155 })],
      "latency",
    );
    const second = extractSparklineSeries(
      [makeBucket({ value: 163 }), makeBucket({ value: 167 })],
      "latency",
    );
    expect(computeSparklineRange([first, second], "latency")).toEqual({
      min: 153,
      max: 167,
    });
  });

  it("跨度太小时围绕中点补足：延迟至少 10 ms、丢包至少 2 个百分点", () => {
    const latency = extractSparklineSeries(
      [makeBucket({ value: 153 }), makeBucket({ value: 154 })],
      "latency",
    );
    expect(computeSparklineRange([latency], "latency")).toEqual({
      min: 148.5,
      max: 158.5,
    });

    const loss = extractSparklineSeries(
      [
        makeBucket({ loss: 0, total: 2 }),
        makeBucket({ loss: 1, total: 2 }),
      ],
      "loss",
    );
    expect(computeSparklineRange([loss], "loss")).toEqual({ min: -0.5, max: 1.5 });
  });

  it("全部线路都没有有效样本时返回 null", () => {
    expect(computeSparklineRange([], "latency")).toBeNull();
    const empty = extractSparklineSeries(
      [makeBucket({ loss: 12, total: 0 })],
      "loss",
    );
    expect(computeSparklineRange([empty], "loss")).toBeNull();
  });
});

describe("computeCenteredSparklineRanges", () => {
  it("各线路共享垂直跨度，但每行以自身数据中点居中，高/低延迟线路不再贴顶或贴底", () => {
    const low = extractSparklineSeries(
      [makeBucket({ value: 100 }), makeBucket({ value: 120 })],
      "latency",
    );
    const high = extractSparklineSeries(
      [makeBucket({ value: 300 }), makeBucket({ value: 340 })],
      "latency",
    );
    const empty = extractSparklineSeries([makeBucket({ value: null })], "latency");

    expect(computeCenteredSparklineRanges([low, high, empty], "latency")).toEqual([
      { min: -10, max: 230 },
      { min: 200, max: 440 },
      null,
    ]);
  });

  it("整体跨度不足最小跨度时仍共享最小跨度并逐行居中；丢包使用自己的最小跨度", () => {
    const low = extractSparklineSeries(
      [makeBucket({ value: 10 }), makeBucket({ value: 12 })],
      "latency",
    );
    const high = extractSparklineSeries(
      [makeBucket({ value: 15 }), makeBucket({ value: 17 })],
      "latency",
    );
    expect(computeCenteredSparklineRanges([low, high], "latency")).toEqual([
      { min: 6, max: 16 },
      { min: 11, max: 21 },
    ]);

    const loss = extractSparklineSeries(
      [makeBucket({ loss: 0, total: 2 }), makeBucket({ loss: 1, total: 2 })],
      "loss",
    );
    expect(computeCenteredSparklineRanges([loss], "loss")).toEqual([
      { min: -0.5, max: 1.5 },
    ]);
    expect(computeCenteredSparklineRanges([], "latency")).toEqual([]);
  });
});
