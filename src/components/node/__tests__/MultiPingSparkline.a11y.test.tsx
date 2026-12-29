import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { PingOverviewBucket } from "@/types/komari";
import { MultiPingSparkline } from "../MultiPingSparkline";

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

describe("MultiPingSparkline 无障碍输出", () => {
  it("以 role=img 暴露最新/最高/最低/有效样本概括，并关联逐桶文本列表", () => {
    const html = renderToStaticMarkup(
      <MultiPingSparkline
        buckets={[
          makeBucket({ index: 0, value: 10 }),
          makeBucket({ index: 1, value: null }),
          makeBucket({ index: 2, value: 20 }),
        ]}
        kind="latency"
        height={22}
        color="currentColor"
        label="北京电信延迟趋势"
      />,
    );

    expect(html).toContain('role="img"');
    expect(html).toContain(
      'aria-label="北京电信延迟趋势：最新 20 ms，最高 20 ms，最低 10 ms，有效样本 2 个"',
    );
    expect(html).toMatch(/aria-describedby="([^"]+)"/);
    expect(html).toContain('class="sr-only multi-ping-sparkline-samples"');
    expect(html).toContain("延迟逐桶样本：");
    expect(html).toContain("10 ms；");
    expect(html).toContain("20 ms；");
    expect(html).not.toContain('aria-hidden="true"');
  });

  it("无有效样本时给出可读空态，空桶数组不输出空的描述列表", () => {
    const emptyBuckets = renderToStaticMarkup(
      <MultiPingSparkline
        buckets={[]}
        kind="loss"
        height={18}
        color="currentColor"
      />,
    );
    expect(emptyBuckets).toContain('aria-label="丢包折线图：暂无有效样本"');
    expect(emptyBuckets).not.toContain("aria-describedby");
    expect(emptyBuckets).not.toContain("multi-ping-sparkline-samples");
  });

  it("连续样本渲染保形三次 path，无值桶处拆成独立分段而不再输出 polyline", () => {
    const html = renderToStaticMarkup(
      <MultiPingSparkline
        buckets={[
          makeBucket({ index: 0, value: 10 }),
          makeBucket({ index: 1, value: 20 }),
          makeBucket({ index: 2, value: 12 }),
          makeBucket({ index: 3, value: null }),
          makeBucket({ index: 4, value: 15 }),
          makeBucket({ index: 5, value: 18 }),
        ]}
        kind="latency"
        height={22}
        color="currentColor"
      />,
    );

    expect(html).not.toContain("<polyline");
    const paths = html.match(/<path[^>]*>/g) ?? [];
    expect(paths).toHaveLength(2);
    for (const path of paths) {
      expect(path).toContain('fill="none"');
      expect(path).toContain('stroke-width="1.4"');
      expect(path).toContain('vector-effect="non-scaling-stroke"');
      expect(path.match(/\bM\b/g)).toHaveLength(1);
    }
    const firstPath = paths[0] ?? "";
    const secondPath = paths[1] ?? "";
    expect(firstPath.match(/\bC\b/g)).toHaveLength(2);
    expect(secondPath.match(/\bC\b/g)).toHaveLength(1);
  });

  it("单个有效点继续画短线，多个孤立点不会被连成一条曲线", () => {
    const html = renderToStaticMarkup(
      <MultiPingSparkline
        buckets={[
          makeBucket({ index: 0, value: 10 }),
          makeBucket({ index: 1, value: null }),
          makeBucket({ index: 2, value: 20 }),
          makeBucket({ index: 3, value: null }),
          makeBucket({ index: 4, value: 15 }),
        ]}
        kind="latency"
        height={22}
        color="currentColor"
      />,
    );
    expect(html).not.toContain("<path");
    expect(html.match(/<line\b/g) ?? []).toHaveLength(3);
  });

  it("range 同时作用于曲线与悬停点，未传时沿用本线路的最小跨度范围", () => {
    const buckets = [
      makeBucket({ index: 0, value: 0 }),
      makeBucket({ index: 1, value: 10 }),
    ];
    const own = renderToStaticMarkup(
      <MultiPingSparkline
        buckets={buckets}
        kind="latency"
        height={22}
        color="currentColor"
        hoveredIndex={1}
      />,
    );
    const shared = renderToStaticMarkup(
      <MultiPingSparkline
        buckets={buckets}
        kind="latency"
        height={22}
        color="currentColor"
        hoveredIndex={1}
        range={{ min: 0, max: 100 }}
      />,
    );
    const dOf = (html: string) => html.match(/\bd="([^"]+)"/)?.[1];
    expect(dOf(shared)).toBeTruthy();
    expect(dOf(shared)).not.toBe(dOf(own));
    expect(own).toContain("top:10.416");
    expect(shared).toContain("top:81.666");
  });
});
