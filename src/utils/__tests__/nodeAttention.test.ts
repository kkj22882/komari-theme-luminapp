import { describe, expect, it } from "vitest";
import {
  equalAttention,
  evaluateNodeAttention,
  formatLastSeen,
  NO_ATTENTION,
  resolveExpireDays,
  type AttentionInput,
} from "../nodeAttention";

const HEALTHY_ONLINE: AttentionInput = {
  online: true,
  cpuPct: 24,
  ramPct: 40,
  diskPct: 50,
  trafficFraction: 0.35,
  expireDays: 45,
};

describe("evaluateNodeAttention", () => {
  it("健康在线节点不触发告警", () => {
    expect(evaluateNodeAttention(HEALTHY_ONLINE)).toBe(NO_ATTENTION);
  });

  it("触发 5 类机器与配额/到期阈值并返回清晰原因文案", () => {
    const result = evaluateNodeAttention({
      online: true,
      cpuPct: 92.4,
      ramPct: 91,
      diskPct: 95.6,
      trafficFraction: 0.94,
      expireDays: 3,
    });
    expect(result.level).toBe("warning");
    expect(result.hits).toEqual([
      "cpu",
      "memory",
      "disk",
      "traffic",
      "expire",
    ]);
    expect(result.reasons).toEqual([
      "CPU 92%",
      "内存 91%",
      "磁盘 96%",
      "剩余流量 6%",
      "3 天后到期",
    ]);
  });

  it("带滞回缓冲：已命中后跌落到缓冲区内不反复闪烁，低于退出阈值才解除", () => {
    expect(
      evaluateNodeAttention({ ...HEALTHY_ONLINE, cpuPct: 88 }),
    ).toBe(NO_ATTENTION);

    const held = evaluateNodeAttention(
      { ...HEALTHY_ONLINE, cpuPct: 88, trafficFraction: 0.88 },
      ["cpu", "traffic"],
    );
    expect(held.hits).toEqual(["cpu", "traffic"]);

    const cleared = evaluateNodeAttention(
      { ...HEALTHY_ONLINE, cpuPct: 86.9, trafficFraction: 0.86 },
      ["cpu", "traffic"],
    );
    expect(cleared).toBe(NO_ATTENTION);
  });

  it("离线节点屏蔽 CPU/内存/磁盘实时残影，但保留流量与到期告警", () => {
    const result = evaluateNodeAttention({
      online: false,
      cpuPct: 99,
      ramPct: 99,
      diskPct: 99,
      trafficFraction: 1,
      expireDays: -2,
    });
    expect(result.level).toBe("warning");
    expect(result.hits).toEqual(["traffic", "expire"]);
    expect(result.reasons).toEqual(["流量已用尽", "已过期"]);
  });

  it("今日到期与不限量流量边界处理正确", () => {
    const result = evaluateNodeAttention({
      ...HEALTHY_ONLINE,
      trafficFraction: null,
      expireDays: 0,
    });
    expect(result.hits).toEqual(["expire"]);
    expect(result.reasons).toEqual(["今日到期"]);
  });

  it("equalAttention 仅当级别与原因文本完全相同时返回 true", () => {
    const a = evaluateNodeAttention({ ...HEALTHY_ONLINE, cpuPct: 95 });
    const b = evaluateNodeAttention({ ...HEALTHY_ONLINE, cpuPct: 95.2 });
    const c = evaluateNodeAttention({ ...HEALTHY_ONLINE, cpuPct: 96 });
    expect(equalAttention(a, b)).toBe(true);
    expect(equalAttention(a, c)).toBe(false);
    expect(equalAttention(NO_ATTENTION, a)).toBe(false);
  });
});

describe("resolveExpireDays", () => {
  const now = Date.parse("2026-11-26T00:00:00Z");

  it("空值、零值占位与超长 50 年永久机返回 null", () => {
    expect(resolveExpireDays(undefined, now)).toBeNull();
    expect(resolveExpireDays("0001-01-01T00:00:00Z", now)).toBeNull();
    expect(resolveExpireDays("2099-12-31T00:00:00Z", now)).toBeNull();
  });

  it("正确计算未来剩余天数与已过期负天数", () => {
    expect(resolveExpireDays("2026-12-01T00:00:00Z", now)).toBe(5);
    expect(resolveExpireDays("2026-11-25T00:00:00Z", now)).toBe(-1);
  });
});

describe("formatLastSeen", () => {
  const now = Date.parse("2026-11-26T10:00:00+08:00");

  it("无有效时间戳返回 null", () => {
    expect(formatLastSeen(0, now)).toBeNull();
    expect(formatLastSeen(undefined, now)).toBeNull();
  });

  it("按秒/分/小时/天分层格式化相对文案并附带精确悬浮提示", () => {
    expect(formatLastSeen(now - 30_000, now)?.label).toBe("最后在线 刚刚");
    expect(formatLastSeen(now - 12 * 60_000, now)?.label).toBe("最后在线 12 分钟前");
    expect(formatLastSeen(now - 5 * 3600_000, now)?.label).toBe("最后在线 5 小时前");
    const days = formatLastSeen(now - 3 * 86_400_000, now);
    expect(days?.label).toBe("最后在线 3 天前");
    expect(days?.title).toContain("最后上报时间：");
  });
});

describe("stale report attention (假在线检测)", () => {
  it("在线节点超过 3 分钟未上报触发上报停滞提醒，3 分钟内不误报", () => {
    const nowMs = Date.parse("2026-11-27T10:00:00Z");
    const fresh = evaluateNodeAttention({
      online: true,
      cpuPct: 10,
      ramPct: 20,
      diskPct: 30,
      trafficFraction: 0.1,
      expireDays: 30,
      updatedAtMs: nowMs - 60_000,
      nowMs,
    });
    expect(fresh.level).toBe("none");

    const stale = evaluateNodeAttention({
      online: true,
      cpuPct: 10,
      ramPct: 20,
      diskPct: 30,
      trafficFraction: 0.1,
      expireDays: 30,
      updatedAtMs: nowMs - 5 * 60_000,
      nowMs,
    });
    expect(stale.level).toBe("warning");
    expect(stale.hits).toContain("stale");
    expect(stale.reasons).toContain("上报停滞 5 分钟");
  });
});
