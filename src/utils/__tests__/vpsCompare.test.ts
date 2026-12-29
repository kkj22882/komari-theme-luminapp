import { describe, expect, it } from "vitest";
import {
  alignComparisonSeries,
  extractLoadMetricPoints,
  extractPingMetricPoints,
  formatComparisonValue,
  summarizeComparisonPoints,
} from "@/utils/vpsCompare";
import type { LoadRecord, PingRecord } from "@/types/komari";

describe("vpsCompare", () => {
  it("提取负载与 Ping 指标并正确对齐多节点时间桶", () => {
    const t0 = 1764000000;
    const loadA: LoadRecord[] = [
      {
        cpu: 20, gpu: 0, ram: 512, ram_total: 1024, swap: 0, swap_total: 0,
        load: 0.5, temp: 0, gpu_temp: 0, disk: 10, disk_total: 100,
        net_in: 1024, net_out: 2048, net_total_up: 0, net_total_down: 0,
        process: 10, connections: 50, connections_udp: 2, time: t0 * 1000, client: "a",
      },
      {
        cpu: 40, gpu: 0, ram: 768, ram_total: 1024, swap: 0, swap_total: 0,
        load: 0.9, temp: 0, gpu_temp: 0, disk: 12, disk_total: 100,
        net_in: 2048, net_out: 4096, net_total_up: 0, net_total_down: 0,
        process: 10, connections: 80, connections_udp: 2, time: (t0 + 60) * 1000, client: "a",
      },
    ];

    const ramPoints = extractLoadMetricPoints(loadA, "ram");
    expect(ramPoints.map((p) => p.value)).toEqual([50, 75]);
    const stats = summarizeComparisonPoints(ramPoints);
    expect(stats.avg).toBe(62.5);
    expect(stats.latest).toBe(75);
    expect(stats.samples).toBe(2);

    const pingRecs: PingRecord[] = [
      { task_id: 1, time: t0 * 1000, value: 30, client: "a", count: 10, loss: 0 },
      { task_id: 2, time: t0 * 1000, value: 50, client: "a", count: 10, loss: 20 },
    ];
    expect(extractPingMetricPoints(pingRecs, "ping_latency", 1)[0].value).toBe(30);
    expect(extractPingMetricPoints(pingRecs, "ping_loss", 2)[0].value).toBe(20);

    const { aligned } = alignComparisonSeries([
      { uuid: "a", name: "A", points: [{ timeSec: t0, value: 20 }, { timeSec: t0 + 60, value: 40 }] },
      { uuid: "b", name: "B", points: [{ timeSec: t0, value: 60 }, { timeSec: t0 + 60, value: 80 }] },
    ]);
    expect(aligned).toHaveLength(3);
    expect(aligned[0].length).toBeGreaterThanOrEqual(2);
    expect(formatComparisonValue("ping_latency", 42.34)).toBe("42.3 ms");
    expect(formatComparisonValue("cpu", 88.88)).toBe("88.9%");
  });
});
