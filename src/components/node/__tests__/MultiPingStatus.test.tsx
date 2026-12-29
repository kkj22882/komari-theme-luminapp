import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import type { HomepagePingDisplayLine } from "@/types/komari";
import { MultiPingStatus } from "../MultiPingStatus";
import { AttentionReasons } from "../AttentionReasons";
import {
  CompactNodeCardSkeleton,
  MiniNodeCardSkeleton,
  NodeCardSkeleton,
  NodeListRowSkeleton,
} from "../NodeCardSkeleton";

function renderWithQuery(node: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, enabled: false } },
  });
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>{node}</QueryClientProvider>,
  );
}

function makeLine(
  overrides: Partial<HomepagePingDisplayLine> & { taskId: number; taskName: string },
): HomepagePingDisplayLine {
  return {
    client: "node-1",
    isAssigned: true,
    loadState: "ready",
    lastValue: 42,
    samples: [],
    max: 100,
    loss: 0,
    buckets: [],
    ...overrides,
  };
}

function makeLatencyBuckets(values: number[]): HomepagePingDisplayLine["buckets"] {
  return values.map((value, index) => ({
    index,
    value,
    loss: 0,
    total: 10,
    lost: 0,
    startAt: null,
    endAt: null,
  }));
}

describe("MultiPingStatus", () => {
  it("空线路数组不渲染内容", () => {
    const html = renderWithQuery(<MultiPingStatus lines={[]} density="large" />);
    expect(html).toBe("");
  });

  it("柱条模式下每条线路按上字下条左右对称双柱条渲染：左列（线路名+延迟值/延迟柱）| 右列（丢包值/丢包柱）", () => {
    const html = renderWithQuery(
      <MultiPingStatus
        density="large"
        lines={[
          makeLine({ taskId: 1, taskName: "北京电信", lastValue: 38.4, loss: 0 }),
          makeLine({ taskId: 2, taskName: "上海联通", lastValue: 61.8, loss: 3.4 }),
          makeLine({
            taskId: 3,
            taskName: "广东移动",
            isAssigned: false,
            lastValue: null,
            loss: null,
          }),
        ]}
      />,
    );

    expect(html).toContain("multi-ping-row");
    expect(html).toContain("multi-ping-col is-latency");
    expect(html).toContain("multi-ping-col is-loss");
    expect(html).toContain("北京电信");
    expect(html).toContain("38<small>ms</small>");
    expect(html).toContain("上海联通");
    expect(html).toContain("62<small>ms</small>");
    expect(html).toContain("3.4<small>%</small>");
    expect(html).toContain("广东移动");
    expect(html).toContain("未绑");
    // 确认对称双列结构顺序：名称 -> 延迟数值 -> 延迟柱条 -> 丢包数值 -> 丢包柱条
    const firstName = html.indexOf("北京电信");
    const firstLatency = html.indexOf("38<small>ms</small>");
    const firstBuckets = html.indexOf("multi-ping-buckets");
    const firstLoss = html.indexOf("0.0<small>%</small>");
    const secondBuckets = html.indexOf("multi-ping-buckets", firstBuckets + 1);
    expect(firstName).toBeLessThan(firstLatency);
    expect(firstLatency).toBeLessThan(firstBuckets);
    expect(firstBuckets).toBeLessThan(firstLoss);
    expect(firstLoss).toBeLessThan(secondBuckets);
  });

  it("折线模式下每条线路单行内联：圆点 → 线路名 → 延迟值 → 延迟折线 → 丢包标签 → 丢包值", () => {
    const html = renderWithQuery(
      <MultiPingStatus
        density="large"
        chartStyle="sparkline"
        lines={[
          makeLine({ taskId: 1, taskName: "北京电信", lastValue: 38.4, loss: 0 }),
          makeLine({ taskId: 2, taskName: "上海联通", lastValue: 61.8, loss: 3.4 }),
        ]}
      />,
    );

    expect(html).toContain("multi-ping-row is-sparkline");
    expect(html).toContain("multi-ping-line");
    expect(html).toContain("multi-ping-dot");
    expect(html).not.toContain("multi-ping-col is-latency");
    expect(html).not.toContain("multi-ping-col is-loss");
    expect(html).not.toContain("丢包趋势");
    expect(html.match(/class="multi-ping-loss-label"/g)).toHaveLength(2);

    const firstRowStart = html.indexOf("multi-ping-row is-sparkline");
    const secondRowStart = html.indexOf("multi-ping-row is-sparkline", firstRowStart + 1);
    expect(secondRowStart).toBeGreaterThan(firstRowStart);
    const firstRow = html.slice(firstRowStart, secondRowStart);

    const dot = firstRow.indexOf("multi-ping-dot");
    // title 属性里也会出现线路名；这里只检查可见名称节点，避免把属性文本当成布局元素。
    const name = firstRow.indexOf(">北京电信</span>");
    const latency = firstRow.indexOf("38<small>ms</small>");
    const latencyBuckets = firstRow.indexOf("multi-ping-buckets is-latency");
    const sparkline = firstRow.indexOf("multi-ping-sparkline", latencyBuckets);
    const lossLabel = firstRow.indexOf(">丢包</span>");
    const loss = firstRow.indexOf("0.0<small>%</small>");
    expect(dot).toBeGreaterThan(-1);
    expect(dot).toBeLessThan(name);
    expect(name).toBeLessThan(latency);
    expect(latency).toBeLessThan(latencyBuckets);
    expect(latencyBuckets).toBeLessThan(sparkline);
    expect(sparkline).toBeLessThan(lossLabel);
    expect(lossLabel).toBeLessThan(loss);
  });

  it("折线模式下每行以自身数据中点为垂直中心，绝对延迟相差很大也与文字同行居中", () => {
    const html = renderWithQuery(
      <MultiPingStatus
        density="large"
        chartStyle="sparkline"
        lines={[
          makeLine({
            taskId: 1,
            taskName: "广东电信",
            lastValue: 110,
            buckets: makeLatencyBuckets([100, 120]),
          }),
          makeLine({
            taskId: 2,
            taskName: "Cloudflare",
            lastValue: 320,
            buckets: makeLatencyBuckets([300, 340]),
          }),
        ]}
      />,
    );
    const paths = [...html.matchAll(/\bd="([^"]+)"/g)].map((match) => match[1]);
    expect(paths).toHaveLength(2);
    for (const path of paths) {
      const start = path.match(/^M\s+[\d.-]+\s+([\d.-]+)/);
      const end = path.match(/([\d.-]+)\s+([\d.-]+)\s*$/);
      expect(start).not.toBeNull();
      expect(end).not.toBeNull();
      const startY = Number(start?.[1]);
      const endY = Number(end?.[2]);
      expect((startY + endY) / 2).toBeCloseTo(12, 2);
    }
  });

  it("折线样式固定文字组与丢包列宽，且图表盒与 SVG 同高，保证各行折线起止和中心线一致", () => {
    const css = readFileSync(
      new URL("../../../styles/node-card.css", import.meta.url),
      "utf8",
    );
    expect(css).toMatch(/\.multi-ping-line\s*\{[^}]*flex:\s*0 0 112px/);
    expect(css).toMatch(
      /\.multi-ping-status\.is-compact \.multi-ping-line\s*\{[^}]*flex-basis:\s*108px/,
    );
    expect(css).toMatch(/\.multi-ping-loss\s*\{[^}]*flex:\s*0 0 56px/);
    expect(css).toMatch(
      /\.multi-ping-status\.is-compact \.multi-ping-loss\s*\{[^}]*flex-basis:\s*52px/,
    );
    expect(css).toMatch(
      /\.multi-ping-row\.is-sparkline \.multi-ping-buckets\s*\{[^}]*height:\s*22px/,
    );
    expect(css).toMatch(
      /\.multi-ping-status\.is-compact \.multi-ping-row\.is-sparkline \.multi-ping-buckets\s*\{[^}]*height:\s*18px/,
    );
  });
});

describe("AttentionReasons & Skeletons", () => {
  it("AttentionReasons 在无告警时零输出，有告警时拼接全部原因", () => {
    expect(
      renderToStaticMarkup(
        <AttentionReasons attention={{ level: "none", hits: [], reasons: [] }} />,
      ),
    ).toBe("");

    const html = renderToStaticMarkup(
      <AttentionReasons
        attention={{
          level: "warning",
          hits: ["cpu", "expire"],
          reasons: ["CPU 95%", "3 天后到期"],
        }}
        variant="compact"
      />,
    );
    expect(html).toContain("attention-reasons is-compact");
    expect(html).toContain("CPU 95% · 3 天后到期");
  });

  it("四档骨架屏正常渲染且带 aria-busy", () => {
    expect(renderToStaticMarkup(<NodeCardSkeleton />)).toContain('aria-busy="true"');
    expect(renderToStaticMarkup(<CompactNodeCardSkeleton />)).toContain('aria-busy="true"');
    expect(renderToStaticMarkup(<MiniNodeCardSkeleton />)).toContain('aria-busy="true"');
    expect(renderToStaticMarkup(<NodeListRowSkeleton />)).toContain('aria-busy="true"');
  });
});
