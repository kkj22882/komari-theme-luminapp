import { describe, expect, it } from "vitest";
import {
  createHomepageMultiPingTaskOverride,
  enabledHomepageMultiPingTaskIds,
  HOMEPAGE_MULTI_PING_MAX_LINES,
  normalizeHomepageMultiPingLines,
  normalizeHomepageMultiPingNodeTaskIds,
  normalizeHomepageMultiPingTaskIds,
  invertHomepagePingTaskBindings,
  hasHomepagePingTaskBinding,
  normalizeHomepagePingTaskBindings,
  resolveHomepagePingSelections,
  resolveHomepageMultiPingTaskIds,
} from "@/utils/pingTasks";

describe("homepage ping task bindings", () => {
  it("accepts only positive decimal safe integers", () => {
    expect(
      normalizeHomepagePingTaskBindings({
        "1e3": ["exponent"],
        "1.5": ["fraction"],
        "0x10": ["hex"],
        "9007199254740992": ["unsafe"],
        "42": ["valid"],
      }),
    ).toEqual({ "42": ["valid"] });
  });

  it("merges IDs that normalize to the same decimal integer", () => {
    expect(
      normalizeHomepagePingTaskBindings({
        "01": ["node-a", "node-b"],
        "1": ["node-b", "node-c"],
      }),
    ).toEqual({ "1": ["node-b", "node-c", "node-a"] });
  });

  it("inverts normalized bindings and gives the lowest task ID precedence", () => {
    expect(
      invertHomepagePingTaskBindings({
        "02": ["node-a"],
        "1": ["node-a", "node-b"],
      }),
    ).toEqual(
      new Map([
        ["node-a", 1],
        ["node-b", 1],
      ]),
    );
  });

  it("reuses the inverted binding index for a stable bindings object", () => {
    const bindings = { "8": ["node-a"], "9": ["node-b"] };
    expect(invertHomepagePingTaskBindings(bindings)).toBe(
      invertHomepagePingTaskBindings(bindings),
    );
  });

  it("reports a binding before overview data has loaded", () => {
    const bindings = { "8": ["node-a"], "9": ["node-b"] };
    expect(hasHomepagePingTaskBinding("node-a", bindings)).toBe(true);
    expect(hasHomepagePingTaskBinding("node-c", bindings)).toBe(false);
  });

  it("normalizes an arbitrary number of global lines in display order", () => {
    expect(normalizeHomepageMultiPingTaskIds(["3", 1, 3, 2, 4])).toEqual([3, 1, 2, 4]);
  });

  it("parses lines with per-line enable flags and upgrades legacy id arrays", () => {
    expect(
      normalizeHomepageMultiPingLines([
        { taskId: 5, enabled: false },
        { taskId: "6" },
        7,
        { taskId: 5, enabled: true },
        { taskId: 0 },
        { taskId: "x" },
      ]),
    ).toEqual([
      { taskId: 5, enabled: false },
      { taskId: 6, enabled: true },
      { taskId: 7, enabled: true },
    ]);
    expect(normalizeHomepageMultiPingLines([3, "1"])).toEqual([
      { taskId: 3, enabled: true },
      { taskId: 1, enabled: true },
    ]);
    expect(enabledHomepageMultiPingTaskIds(normalizeHomepageMultiPingLines([
      { taskId: 5, enabled: false },
      { taskId: 6, enabled: true },
    ]))).toEqual([6]);
  });

  it("caps the line count and drops entries beyond the limit", () => {
    const raw = Array.from({ length: HOMEPAGE_MULTI_PING_MAX_LINES + 4 }, (_, index) => index + 1);
    expect(normalizeHomepageMultiPingTaskIds(raw)).toHaveLength(
      HOMEPAGE_MULTI_PING_MAX_LINES,
    );
    expect(normalizeHomepageMultiPingTaskIds(raw)[0]).toBe(1);
  });

  it("keeps every non-empty per-node override and drops blank entries", () => {
    expect(
      normalizeHomepageMultiPingNodeTaskIds({
        " node-a ": [3, 1, 2],
        "node-b": [1, 1, 2],
        "node-c": ["4", "5", "6", "7"],
        "node-d": [],
        "": [1, 2, 3],
      }),
    ).toEqual({
      "node-a": [3, 1, 2],
      "node-b": [1, 2],
      "node-c": [4, 5, 6, 7],
    });
  });

  it("prefers a node override and otherwise inherits the enabled global order", () => {
    const overrides = { "node-a": [7, 8, 9] };
    expect(resolveHomepageMultiPingTaskIds("node-a", [1, 2, 3], overrides)).toEqual([
      7, 8, 9,
    ]);
    expect(resolveHomepageMultiPingTaskIds("node-b", [1, 2, 3], overrides)).toEqual([
      1, 2, 3,
    ]);
    // 单条线路也是合法配置。
    expect(resolveHomepageMultiPingTaskIds("node-b", [4], overrides)).toEqual([4]);
    expect(resolveHomepageMultiPingTaskIds("node-b", [], overrides)).toEqual([]);
  });

  it("initializes an override once without replacing an existing selection", () => {
    // 新覆盖从全局线路复制,保持顺序,便于只删改其中几条。
    expect(
      createHomepageMultiPingTaskOverride(undefined, [1, 2, 3], [2, 3, 4, 5]),
    ).toEqual([1, 2, 3]);
    expect(
      createHomepageMultiPingTaskOverride([4, 5, 6], [1, 2, 3], [1, 2, 3, 4, 5, 6]),
    ).toBeNull();
    // 全局为空时退回第一个可用任务。
    expect(
      createHomepageMultiPingTaskOverride(undefined, [], [2, 3]),
    ).toEqual([2]);
    expect(createHomepageMultiPingTaskOverride(undefined, [], [])).toBeNull();
  });

  it("uses multi-ping when available and falls back to each node's single binding", () => {
    const multiSelections = resolveHomepagePingSelections(
      ["node-a", "node-b"],
      { "8": ["node-a"], "9": ["node-b"] },
      [3, 1, 2],
    );

    expect(multiSelections.singleTaskIdsByClient).toEqual(new Map());
    expect(multiSelections.multiTaskIdsByClient).toEqual(
      new Map([
        ["node-a", [3, 1, 2]],
        ["node-b", [3, 1, 2]],
      ]),
    );
    expect(multiSelections.requestedTaskIdsByClient).toEqual(
      multiSelections.multiTaskIdsByClient,
    );

    const singleSelections = resolveHomepagePingSelections(
      ["node-a", "node-b"],
      { "8": ["node-a"], "9": ["node-b"] },
    );
    expect(singleSelections.singleTaskIdsByClient).toEqual(
      new Map([
        ["node-a", [8]],
        ["node-b", [9]],
      ]),
    );
    expect(singleSelections.multiTaskIdsByClient).toEqual(new Map());
    expect(singleSelections.requestedTaskIdsByClient).toEqual(
      singleSelections.singleTaskIdsByClient,
    );

    const mixedSelections = resolveHomepagePingSelections(
      ["node-a", "node-b"],
      { "8": ["node-a"], "9": ["node-b"] },
      [],
      { "node-a": [3, 1, 2] },
    );
    expect(mixedSelections.multiTaskIdsByClient).toEqual(
      new Map([["node-a", [3, 1, 2]]]),
    );
    expect(mixedSelections.singleTaskIdsByClient).toEqual(
      new Map([["node-b", [9]]]),
    );
  });
});
