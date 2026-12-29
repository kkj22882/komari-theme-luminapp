import { describe, expect, it } from "vitest";
import {
  isNodeStatusFlashAnimationName,
  resolveStatusFlash,
} from "../nodeStatusFlash";

describe("resolveStatusFlash", () => {
  it("在线与离线相互翻转时返回目标状态微闪", () => {
    expect(resolveStatusFlash("online", "offline", "none", "none")).toBe("offline");
    expect(resolveStatusFlash("offline", "online", "none", "none")).toBe("online");
  });

  it("在线节点从正常进入告警时返回 warning 微闪", () => {
    expect(resolveStatusFlash("online", "online", "none", "warning")).toBe("warning");
  });

  it("稳态、持续告警或首次缺失基线时不触发微闪", () => {
    expect(resolveStatusFlash(null, "online", "none", "warning")).toBeNull();
    expect(resolveStatusFlash("online", "online", "warning", "warning")).toBeNull();
    expect(resolveStatusFlash("online", "online", "warning", "none")).toBeNull();
    expect(resolveStatusFlash("offline", "offline", "none", "warning")).toBeNull();
  });
});

describe("isNodeStatusFlashAnimationName", () => {
  it("仅识别三种微闪动画名称，避免误吞其他子动画", () => {
    expect(isNodeStatusFlashAnimationName("node-status-flash-online")).toBe(true);
    expect(isNodeStatusFlashAnimationName("node-status-flash-offline")).toBe(true);
    expect(isNodeStatusFlashAnimationName("node-status-flash-warning")).toBe(true);
    expect(isNodeStatusFlashAnimationName("node-content-enter")).toBe(false);
  });
});
