import { describe, expect, it } from "vitest";
import type { AlertEvent } from "@/services/alertCenter";
import type { PingRecord, PingTask } from "@/types/komari";
import {
  buildAvailabilityBands,
  buildObservatoryMatrix,
  classifyAvailability,
  filterObservatoryRows,
  isObservatoryHours,
  isObservatoryRowAnomalous,
  parsePingTimeMs,
  selectRecentEvents,
  summarizeObservatory,
  type ObservatoryNodeInput,
} from "@/utils/observatory";

const T0 = 1_764_000_000_000;
const MINUTE = 60_000;

function makeTask(id: number, name: string): PingTask {
  return {
    id,
    interval: 60,
    name,
    loss: 0,
    clients: ["c1"],
    type: "icmp",
    target: "",
    weight: 0,
  };
}

function makeRecord(
  overrides: Partial<PingRecord> & Pick<PingRecord, "task_id" | "time" | "value">,
): PingRecord {
  return { client: "c1", ...overrides };
}

function makeNode(overrides: Partial<ObservatoryNodeInput> = {}): ObservatoryNodeInput {
  return {
    uuid: "alpha",
    name: "Alpha",
    group: "G1",
    region: "US",
    online: true,
    records: [],
    tasks: [],
    ...overrides,
  };
}

function makeEventsFixture() {
  const alpha = makeNode({
    uuid: "alpha",
    name: "Alpha",
    tasks: [makeTask(2, "联通"), makeTask(1, "电信")],
    records: [
      makeRecord({ task_id: 1, time: T0, value: 20, count: 10, loss: 0 }),
      makeRecord({ task_id: 1, time: T0 + MINUTE, value: 40, count: 4, loss: 50 }),
      makeRecord({ task_id: 2, time: T0 + 2 * MINUTE, value: 30, count: 5, loss: 20 }),
    ],
  });
  const beta = makeNode({
    uuid: "beta",
    name: "Beta",
    group: "G2",
    region: "JP",
    online: false,
    tasks: [makeTask(1, "")],
    records: [
      makeRecord({ task_id: 1, time: T0, value: 60, count: 2, loss: 0 }),
      makeRecord({ task_id: 1, time: T0 + MINUTE, value: -1 }),
    ],
  });
  return { alpha, beta };
}

describe("observatory matrix", () => {
  it("按任务聚合最新延迟、有效样本加权平均延迟与丢包率，并取任务并集", () => {
    const { alpha, beta } = makeEventsFixture();
    const matrix = buildObservatoryMatrix([alpha, beta]);

    // 任务列是所有响应 tasks 的并集，按 id 升序；空名回退为 `任务 #id`。
    expect(matrix.taskIds).toEqual([1, 2]);
    expect(matrix.taskNames).toEqual({ 1: "电信", 2: "联通" });
    expect(matrix.rows.map((row) => row.uuid)).toEqual(["alpha", "beta"]);

    const alphaRow = matrix.rows[0];
    expect(alphaRow.online).toBe(true);
    expect(alphaRow.error).toBe(false);
    expect(alphaRow.samples).toBe(19);
    expect(alphaRow.validSamples).toBe(16);
    expect(alphaRow.hasLoss).toBe(true);
    expect(alphaRow.averageMs).toBeCloseTo(25, 6);
    expect(alphaRow.latestMs).toBe(30);
    expect(alphaRow.latestTimeMs).toBe(T0 + 2 * MINUTE);
    expect(alphaRow.firstTimeMs).toBe(T0);
    expect(alphaRow.lossPercent).toBeCloseTo((3 / 19) * 100, 6);

    // 任务 1：count 10 loss 0 + count 4 loss 50 → 14 个样本、12 个有效、2 个丢失；
    // 成功样本均值按有效样本加权 = (20*10 + 40*2) / 12。
    const alphaTask1 = alphaRow.cells[1];
    expect(alphaTask1.samples).toBe(14);
    expect(alphaTask1.validSamples).toBe(12);
    expect(alphaTask1.lossPercent).toBeCloseTo((2 / 14) * 100, 6);
    expect(alphaTask1.averageMs).toBeCloseTo(280 / 12, 6);
    expect(alphaTask1.latestMs).toBe(40);
    expect(alphaTask1.latestTimeMs).toBe(T0 + MINUTE);
    expect(alphaTask1.status).toBe("loss");

    const alphaTask2 = alphaRow.cells[2];
    expect(alphaTask2.samples).toBe(5);
    expect(alphaTask2.validSamples).toBe(4);
    expect(alphaTask2.lossPercent).toBeCloseTo(20, 6);
    expect(alphaTask2.averageMs).toBe(30);
    expect(alphaTask2.latestMs).toBe(30);
    expect(alphaTask2.status).toBe("loss");

    // 任务 2 只在 alpha 上有数据：beta 对应单元格是无样本而不是 0 ms。
    const betaRow = matrix.rows[1];
    expect(betaRow.online).toBe(false);
    expect(betaRow.cells[2]).toMatchObject({
      taskId: 2,
      latestMs: null,
      averageMs: null,
      lossPercent: null,
      samples: 0,
      validSamples: 0,
      status: "nodata",
      latestTimeMs: null,
      firstTimeMs: null,
    });

    // 最后一条是 value<=0 的旧格式记录：算丢失，最新延迟为 null，但仍保留窗口均值。
    expect(betaRow.cells[1]).toMatchObject({
      samples: 3,
      validSamples: 2,
      averageMs: 60,
      latestMs: null,
      status: "down",
      latestTimeMs: T0 + MINUTE,
    });
    expect(betaRow.cells[1].lossPercent).toBeCloseTo((1 / 3) * 100, 6);
    expect(betaRow.averageMs).toBe(60);
    expect(betaRow.latestMs).toBeNull();
    expect(betaRow.hasLoss).toBe(true);
  });

  it("summarizeObservatory 汇总在线节点、可观测单元格、加权平均延迟与整体可用率", () => {
    const { alpha, beta } = makeEventsFixture();
    const summary = summarizeObservatory(buildObservatoryMatrix([alpha, beta]));

    expect(summary.onlineNodes).toBe(1);
    expect(summary.observableTasks).toBe(3);
    expect(summary.averageMs).toBeCloseTo(520 / 18, 6);
    expect(summary.availabilityPercent).toBeCloseTo((18 / 22) * 100, 6);
    expect(summary.latestUpdateMs).toBe(T0 + 2 * MINUTE);
  });

  it("空节点、空记录与空任务不伪造 0 ms，并统计在线节点数", () => {
    expect(buildObservatoryMatrix([])).toEqual({ rows: [], taskIds: [], taskNames: {} });
    expect(summarizeObservatory(buildObservatoryMatrix([]))).toEqual({
      onlineNodes: 0,
      observableTasks: 0,
      averageMs: null,
      availabilityPercent: null,
      latestUpdateMs: null,
    });

    const matrix = buildObservatoryMatrix([
      makeNode({ uuid: "", name: "", tasks: [makeTask(5, "")], online: null }),
      makeNode({ uuid: "b", name: "Beta", online: true, error: true }),
    ]);
    expect(matrix.taskIds).toEqual([5]);
    expect(matrix.taskNames[5]).toBe("任务 #5");
    const [first, second] = matrix.rows;
    expect(first.name).toBe("");
    expect(first.online).toBeNull();
    expect(first.cells[5]).toMatchObject({
      latestMs: null,
      averageMs: null,
      lossPercent: null,
      samples: 0,
      status: "nodata",
    });
    expect(first).toMatchObject({
      averageMs: null,
      latestMs: null,
      latestTimeMs: null,
      lossPercent: null,
      hasLoss: false,
      error: false,
    });
    expect(second).toMatchObject({ error: true, online: true, cells: {} });
    expect(summarizeObservatory(matrix)).toEqual({
      onlineNodes: 1,
      observableTasks: 0,
      averageMs: null,
      availabilityPercent: null,
      latestUpdateMs: null,
    });
  });

  it("0 ms 视为亚毫秒成功探测；无 loss 的旧记录由负延迟推导丢包", () => {
    const matrix = buildObservatoryMatrix([
      makeNode({
        uuid: "zero",
        name: "Zero",
        tasks: [makeTask(1, "电信")],
        records: [makeRecord({ task_id: 1, time: T0, value: 0, count: 2, loss: 0 })],
      }),
      makeNode({
        uuid: "legacy",
        name: "Legacy",
        tasks: [makeTask(1, "电信")],
        records: [makeRecord({ task_id: 1, time: T0, value: 35 })],
      }),
      makeNode({
        uuid: "lost",
        name: "Lost",
        tasks: [makeTask(1, "电信")],
        records: [makeRecord({ task_id: 1, time: T0, value: -1 })],
      }),
    ]);
    expect(matrix.rows[0].cells[1]).toMatchObject({
      latestMs: 0,
      averageMs: 0,
      lossPercent: 0,
      samples: 2,
      status: "ok",
    });
    expect(matrix.rows[1].cells[1]).toMatchObject({
      latestMs: 35,
      averageMs: 35,
      lossPercent: 0,
      samples: 1,
      validSamples: 1,
      status: "ok",
    });
    expect(matrix.rows[2].cells[1]).toMatchObject({
      latestMs: null,
      averageMs: null,
      lossPercent: 100,
      samples: 1,
      validSamples: 0,
      status: "down",
    });
  });

  it("时间无法解析的记录整条忽略：不冒充丢失、不计入样本，也不影响同任务的有效记录", () => {
    const matrix = buildObservatoryMatrix([
      makeNode({
        uuid: "bad-time",
        name: "BadTime",
        tasks: [makeTask(1, "电信")],
        records: [
          makeRecord({ task_id: 1, time: "not-a-time" as unknown as number, value: -1, count: 5 }),
          makeRecord({ task_id: 2, time: Number.NaN, value: 10, count: 3 }),
        ],
      }),
      makeNode({
        uuid: "mixed",
        name: "Mixed",
        tasks: [makeTask(1, "电信")],
        records: [
          makeRecord({ task_id: 1, time: "bad", value: 999, count: 4, loss: 50 }),
          makeRecord({ task_id: 1, time: T0, value: 25, count: 1, loss: 0 }),
        ],
      }),
    ]);
    const bad = matrix.rows[0];
    expect(bad).toMatchObject({
      samples: 0,
      validSamples: 0,
      averageMs: null,
      latestMs: null,
      latestTimeMs: null,
      firstTimeMs: null,
      lossPercent: null,
      hasLoss: false,
    });
    expect(bad.cells[1]).toMatchObject({ samples: 0, status: "nodata", latestMs: null });
    expect(bad.cells[2]).toMatchObject({ samples: 0, status: "nodata", latestMs: null });

    const mixed = matrix.rows[1].cells[1];
    expect(mixed).toMatchObject({ samples: 1, validSamples: 1, latestMs: 25, averageMs: 25 });
    expect(mixed.lossPercent).toBe(0);
  });

  it("同一时间戳的多客户端样本按有效样本加权合并最新延迟", () => {
    const matrix = buildObservatoryMatrix([
      makeNode({
        tasks: [makeTask(1, "电信")],
        records: [
          makeRecord({ task_id: 1, time: T0, value: 20, count: 1, loss: 0, client: "c1" }),
          makeRecord({ task_id: 1, time: T0, value: 40, count: 3, loss: 0, client: "c2" }),
        ],
      }),
    ]);
    const cell = matrix.rows[0].cells[1];
    expect(cell.averageMs).toBe(35);
    expect(cell.latestMs).toBe(35);
    expect(cell.samples).toBe(4);
  });
});

describe("availability bands", () => {
  const START = 1_764_000_000_000;
  const HOUR = 3_600_000;
  const WIDTH = HOUR / 5;

  it("均分时间窗，按样本加权可用率并分类；边界记录归入对应桶，窗外忽略", () => {
    const records = [
      makeRecord({ task_id: 1, time: START, value: 50, count: 10, loss: 10 }),
      makeRecord({ task_id: 1, time: START + 1_000, value: -1, count: 10, loss: 100 }),
      makeRecord({ task_id: 1, time: START + WIDTH, value: 20, count: 5, loss: 0 }),
      makeRecord({ task_id: 1, time: START + 2 * WIDTH + 500, value: 20, count: 10, loss: 20 }),
      makeRecord({ task_id: 1, time: START + HOUR, value: 25, count: 10, loss: 0 }),
      makeRecord({ task_id: 1, time: START - 1_000, value: 10, count: 10, loss: 0 }),
      makeRecord({ task_id: 1, time: START + HOUR + 1_000, value: 10, count: 10, loss: 0 }),
    ];
    const bands = buildAvailabilityBands(records, START, START + HOUR, 5);

    expect(bands).toHaveLength(5);
    expect(new Set(bands.map((band) => band.key)).size).toBe(5);
    expect(bands.map((band) => band.start)).toEqual([
      START,
      START + WIDTH,
      START + 2 * WIDTH,
      START + 3 * WIDTH,
      START + 4 * WIDTH,
    ]);
    expect(bands.map((band) => band.end)).toEqual([
      START + WIDTH,
      START + 2 * WIDTH,
      START + 3 * WIDTH,
      START + 4 * WIDTH,
      START + HOUR,
    ]);

    // 桶 0：20 个样本只有 9 个有效 → 45% 异常。
    expect(bands[0]).toMatchObject({
      samples: 20,
      availability: 45,
      level: "down",
    });
    expect(bands[1]).toMatchObject({ samples: 5, availability: 100, level: "healthy" });
    // 桶 2：count 10 loss 20% → 8 个有效，可用率恰为 80，落在波动档。
    expect(bands[2]).toMatchObject({ samples: 10, availability: 80, level: "wobbly" });
    expect(bands[3]).toMatchObject({
      samples: 0,
      availability: null,
      level: "nodata",
    });
    // 恰好等于 rangeEnd 的记录归入最后一个桶。
    expect(bands[4]).toMatchObject({ samples: 10, availability: 100, level: "healthy" });
  });

  it("默认 36 个桶，无样本桶为 nodata，非法时间窗返回空数组", () => {
    const bands = buildAvailabilityBands([], START, START + HOUR);
    expect(bands).toHaveLength(36);
    expect(bands.every((band) => band.availability === null && band.level === "nodata")).toBe(true);
    expect(buildAvailabilityBands([], START, START, 4)).toEqual([]);
    expect(buildAvailabilityBands([], START, START - 1, 4)).toEqual([]);
  });

  it("可用率分类阈值：正常 ≥95、波动 80–95、异常 <80、无数据", () => {
    expect(classifyAvailability(100)).toBe("healthy");
    expect(classifyAvailability(95)).toBe("healthy");
    expect(classifyAvailability(94.999)).toBe("wobbly");
    expect(classifyAvailability(80)).toBe("wobbly");
    expect(classifyAvailability(79.999)).toBe("down");
    expect(classifyAvailability(0)).toBe("down");
    expect(classifyAvailability(null)).toBe("nodata");
    expect(classifyAvailability(Number.NaN)).toBe("nodata");
  });
});

describe("observatory row filtering and sorting", () => {
  function makeRowsFixture() {
    const nodes: ObservatoryNodeInput[] = [
      // 无数据：不算异常。
      makeNode({ uuid: "alpha", name: "Alpha", group: "G1", region: "US" }),
      // 有丢包：异常。
      makeNode({
        uuid: "gamma",
        name: "Gamma",
        group: "G1",
        region: "US",
        tasks: [makeTask(1, "电信")],
        records: [makeRecord({ task_id: 1, time: T0, value: 30, count: 10, loss: 10 })],
      }),
      // 高延迟：异常（平均延迟 110 > 100，最新 20 不高）。
      makeNode({
        uuid: "delta",
        name: "Delta",
        group: "G2",
        region: "JP",
        tasks: [makeTask(1, "电信")],
        records: [
          makeRecord({ task_id: 1, time: T0, value: 200, count: 1, loss: 0 }),
          makeRecord({ task_id: 1, time: T0 + MINUTE, value: 20, count: 1, loss: 0 }),
        ],
      }),
      // 健康但离线：仍是异常。
      makeNode({
        uuid: "beta",
        name: "Beta",
        group: "G2",
        region: "JP",
        online: false,
        tasks: [makeTask(1, "电信")],
        records: [makeRecord({ task_id: 1, time: T0, value: 90, count: 1, loss: 0 })],
      }),
    ];
    return buildObservatoryMatrix(nodes);
  }

  it("仅看异常包含丢包/高延迟/离线，不含无数据，也不含健康节点", () => {
    const matrix = makeRowsFixture();
    const rowByUuid = new Map(matrix.rows.map((row) => [row.uuid, row]));
    expect(isObservatoryRowAnomalous(rowByUuid.get("alpha")!)).toBe(false);
    expect(isObservatoryRowAnomalous(rowByUuid.get("gamma")!)).toBe(true);
    expect(isObservatoryRowAnomalous(rowByUuid.get("delta")!)).toBe(true);
    expect(isObservatoryRowAnomalous(rowByUuid.get("beta")!)).toBe(true);

    const anomalies = filterObservatoryRows(matrix.rows, { onlyAnomalies: true });
    expect(anomalies.map((row) => row.uuid).sort()).toEqual(["beta", "delta", "gamma"]);
    // 自定义阈值只影响高延迟判定：丢包与离线仍是异常，delta 的 110ms 均值不再算高延迟。
    expect(isObservatoryRowAnomalous(rowByUuid.get("delta")!, 150)).toBe(false);
    expect(isObservatoryRowAnomalous(rowByUuid.get("beta")!, 150)).toBe(true);
    expect(isObservatoryRowAnomalous(rowByUuid.get("gamma")!, 150)).toBe(true);

    // 最新延迟单独超过阈值、但平均延迟不高时也算异常。
    const latestOnly = buildObservatoryMatrix([
      makeNode({
        uuid: "latest-only",
        name: "LatestOnly",
        tasks: [makeTask(1, "电信")],
        records: [
          makeRecord({ task_id: 1, time: T0, value: 20, count: 1, loss: 0 }),
          makeRecord({ task_id: 1, time: T0 + MINUTE, value: 130, count: 1, loss: 0 }),
        ],
      }),
    ]).rows[0];
    expect(latestOnly.averageMs).toBe(75);
    expect(latestOnly.latestMs).toBe(130);
    expect(isObservatoryRowAnomalous(latestOnly)).toBe(true);
  });

  it("按名称/分组/地区搜索，按分组筛选并按平均延迟升序（无数据排最后）", () => {
    const matrix = makeRowsFixture();

    expect(
      filterObservatoryRows(matrix.rows, { query: " jp " }).map((row) => row.uuid).sort(),
    ).toEqual(["beta", "delta"]);
    expect(
      filterObservatoryRows(matrix.rows, { query: "g1" }).map((row) => row.uuid).sort(),
    ).toEqual(["alpha", "gamma"]);
    expect(filterObservatoryRows(matrix.rows, { query: "ALPHA" }).map((row) => row.uuid)).toEqual([
      "alpha",
    ]);
    expect(filterObservatoryRows(matrix.rows, { query: "不存在" })).toEqual([]);

    expect(
      filterObservatoryRows(matrix.rows, { group: "G2" }).map((row) => row.uuid).sort(),
    ).toEqual(["beta", "delta"]);

    const byLatency = filterObservatoryRows(matrix.rows, { sort: "latency" });
    expect(byLatency.map((row) => row.uuid)).toEqual(["gamma", "beta", "delta", "alpha"]);
    expect(byLatency[byLatency.length - 1].averageMs).toBeNull();

    const byName = filterObservatoryRows(matrix.rows, { sort: "name" });
    expect(byName.map((row) => row.name)).toEqual(["Alpha", "Beta", "Delta", "Gamma"]);
  });
});

describe("observatory recent events", () => {
  const NOW = 2_000_000_000_000;

  function makeEvent(
    id: string,
    kind: AlertEvent["kind"],
    startedAgoMs: number,
    resolvedAgoMs: number | null,
  ): AlertEvent {
    return {
      id,
      uuid: "u1",
      nodeName: "Node 1",
      kind,
      message: `${kind} 事件`,
      startedAt: NOW - startedAgoMs,
      resolvedAt: resolvedAgoMs == null ? null : NOW - resolvedAgoMs,
      acknowledgedAt: null,
    };
  }

  it("只保留 offline：已恢复且持续 ≥5 分钟，或仍未恢复；按开始时间倒序", () => {
    const events = [
      makeEvent("long-recovered", "offline", 30 * MINUTE, 15 * MINUTE),
      makeEvent("short-recovered", "offline", 3 * MINUTE, 1 * MINUTE),
      makeEvent("ongoing-short", "offline", 2 * MINUTE, null),
      makeEvent("cpu-event", "cpu", 20 * MINUTE, 10 * MINUTE),
      makeEvent("probe-event", "probeFailure", 20 * MINUTE, null),
      makeEvent("exact-five", "offline", 10 * MINUTE, 5 * MINUTE),
      makeEvent("ongoing-long", "offline", 20 * MINUTE, null),
    ];
    const selected = selectRecentEvents(events, 5 * MINUTE, NOW);

    expect(selected.map((event) => event.id)).toEqual([
      "ongoing-short",
      "exact-five",
      "ongoing-long",
      "long-recovered",
    ]);
    expect(selected[0]).toMatchObject({
      durationMs: 2 * MINUTE,
      ongoing: true,
      startedAt: NOW - 2 * MINUTE,
      resolvedAt: null,
      kind: "offline",
      uuid: "u1",
      nodeName: "Node 1",
    });
    expect(selected[1].durationMs).toBe(5 * MINUTE);
    expect(selected[2]).toMatchObject({ durationMs: 20 * MINUTE, ongoing: true });
    expect(selected[3]).toMatchObject({ durationMs: 15 * MINUTE, ongoing: false });
    expect(selected.every((event) => event.kind === "offline")).toBe(true);
    expect(selected.every((event) => !event.ongoing || event.resolvedAt === null)).toBe(true);
  });

  it("最多返回 8 条，并支持自定义截断数量", () => {
    const events = Array.from({ length: 12 }, (_, index) =>
      makeEvent(`e-${index}`, "offline", (index + 1) * 2 * MINUTE, null),
    );
    const selected = selectRecentEvents(events, 5 * MINUTE, NOW);
    expect(selected).toHaveLength(8);
    expect(selected[0].id).toBe("e-0");
    expect(selectRecentEvents(events, 5 * MINUTE, NOW, 3).map((event) => event.id)).toEqual([
      "e-0",
      "e-1",
      "e-2",
    ]);
    expect(selectRecentEvents([], 5 * MINUTE, NOW)).toEqual([]);
  });
});

describe("observatory time and range helpers", () => {
  it("Ping 时间统一解析为毫秒：支持秒、毫秒、ISO 字符串与数字字符串", () => {
    expect(parsePingTimeMs(T0)).toBe(T0);
    expect(parsePingTimeMs(T0 / 1000)).toBe(T0);
    expect(parsePingTimeMs(String(T0))).toBe(T0);
    expect(parsePingTimeMs(String(T0 / 1000))).toBe(T0);
    expect(parsePingTimeMs("2026-01-01T00:00:00.000Z")).toBe(Date.parse("2026-01-01T00:00:00.000Z"));
    expect(parsePingTimeMs("not-a-time")).toBeNull();
    expect(parsePingTimeMs("")).toBeNull();
    expect(parsePingTimeMs(Number.NaN)).toBeNull();
  });

  it("时间范围仅接受 1h / 6h / 24h / 7d", () => {
    expect([1, 6, 24, 168].every((hours) => isObservatoryHours(hours))).toBe(true);
    expect([0, 2, 12, 720].some((hours) => isObservatoryHours(hours))).toBe(false);
  });
});
