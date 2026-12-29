import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

function createStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  };
}

const CONDITION = {
  uuid: "node-a",
  nodeName: "Node A",
  kind: "cpu" as const,
  message: "CPU 95%",
};

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal("window", { localStorage: createStorage() });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("alert center event lifecycle", () => {
  it("creates one event per active condition, resolves it and does not duplicate ticks", async () => {
    const service = await import("@/services/alertCenter");
    const start = 1_700_000_000_000;

    const created = service.ingestAlertConditions([CONDITION], start);
    expect(created).toHaveLength(1);
    expect(service.getAlertEventsSnapshot()).toHaveLength(1);
    expect(service.getAlertEventsSnapshot()[0]).toMatchObject({
      resolvedAt: null,
      acknowledgedAt: null,
    });

    expect(service.ingestAlertConditions([CONDITION], start + 1_000)).toEqual([]);
    expect(service.getAlertEventsSnapshot()).toHaveLength(1);

    service.ingestAlertConditions([], start + 2_000);
    expect(service.getAlertEventsSnapshot()[0]?.resolvedAt).toBe(start + 2_000);

    const reoccurred = service.ingestAlertConditions([CONDITION], start + 3_000);
    expect(reoccurred).toHaveLength(1);
    expect(service.getAlertEventsSnapshot()).toHaveLength(2);
    expect(service.getAlertEventsSnapshot()[0]?.resolvedAt).toBeNull();
  });

  it("acknowledges active events and clears only resolved history", async () => {
    const service = await import("@/services/alertCenter");
    const start = 1_700_000_000_000;
    service.ingestAlertConditions([CONDITION], start);
    const id = service.getAlertEventsSnapshot()[0]!.id;

    service.acknowledgeAlertEvent(id, start + 1_000);
    expect(service.getAlertEventsSnapshot()[0]?.acknowledgedAt).toBe(start + 1_000);

    service.ingestAlertConditions([], start + 2_000);
    service.clearResolvedAlertEvents();
    expect(service.getAlertEventsSnapshot()).toEqual([]);
  });

  it("persists events to localStorage and reloads them in a fresh module", async () => {
    const first = await import("@/services/alertCenter");
    const start = 1_700_000_000_000;
    first.ingestAlertConditions([CONDITION], start);

    vi.resetModules();
    const second = await import("@/services/alertCenter");
    expect(second.getAlertEventsSnapshot()).toHaveLength(1);
    expect(second.getAlertEventsSnapshot()[0]?.nodeName).toBe("Node A");
  });
});
