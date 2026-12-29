import { describe, expect, it } from "vitest";
import {
  detectPingAnomalyEvents,
  pickTopPingAnomalyEvents,
} from "@/utils/pingEvents";
import type { PingRecord } from "@/types/komari";

function makeRecord(taskId: number, sec: number, value: number, loss?: number): PingRecord {
  return {
    task_id: taskId,
    time: sec * 1000,
    value,
    client: "node-a",
    ...(loss !== undefined ? { count: 10, loss } : {}),
  };
}

describe("pingEvents", () => {
  it("平稳延迟且无丢包时不误报异常时段", () => {
    const base = 1764000000;
    const records = Array.from({ length: 12 }, (_, i) =>
      makeRecord(1, base + i * 60, 40 + (i % 3)),
    );
    expect(detectPingAnomalyEvents(records)).toEqual([]);
  });

  it("归并邻近丢包与延迟突增并按严重度排序 Top3", () => {
    const base = 1764000000;
    const records: PingRecord[] = [
      // 正常基线 ~30ms
      ...Array.from({ length: 10 }, (_, i) => makeRecord(1, base + i * 60, 30)),
      // 区间 1：轻度延迟突增（120ms > 30*2.2）
      makeRecord(1, base + 15 * 60, 120),
      makeRecord(1, base + 16 * 60, 135),
      // 区间 2：严重丢包（40%）
      makeRecord(1, base + 40 * 60, 45, 40),
      makeRecord(1, base + 41 * 60, 55, 50),
    ];

    const events = detectPingAnomalyEvents(records, new Map([[1, "广州电信"]]));
    expect(events).toHaveLength(2);
    expect(events[0].kind).toBe("latency");
    expect(events[0].peakMs).toBe(135);
    expect(events[1].kind).toBe("loss");
    expect(events[1].severity).toBe("critical");
    expect(events[1].affectedTaskNames).toEqual(["广州电信"]);

    const top1 = pickTopPingAnomalyEvents(events, 1);
    expect(top1[0].severity).toBe("critical");
  });
});
