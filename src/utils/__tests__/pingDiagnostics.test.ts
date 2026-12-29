import { describe, expect, it } from "vitest";
import {
  diagnoseHomepagePingBindings,
  isRestrictedPingTarget,
} from "@/utils/pingDiagnostics";

describe("pingDiagnostics", () => {
  it("识别常见私有内网、回环与链路本地目标并放行公网目标", () => {
    expect(isRestrictedPingTarget("127.0.0.1")).toBe(true);
    expect(isRestrictedPingTarget("http://localhost:8080/health")).toBe(true);
    expect(isRestrictedPingTarget("10.0.0.5")).toBe(true);
    expect(isRestrictedPingTarget("172.16.10.2")).toBe(true);
    expect(isRestrictedPingTarget("192.168.1.1")).toBe(true);
    expect(isRestrictedPingTarget("[::1]:443")).toBe(true);
    expect(isRestrictedPingTarget("fe80::1")).toBe(true);

    expect(isRestrictedPingTarget("1.1.1.1")).toBe(false);
    expect(isRestrictedPingTarget("223.5.5.5")).toBe(false);
    expect(isRestrictedPingTarget("https://www.cloudflare.com")).toBe(false);
  });

  it("汇总绑定到首页的私有目标及其受影响节点", () => {
    const issues = diagnoseHomepagePingBindings({
      tasks: [
        { id: 1, name: "内网测试", target: "192.168.1.10", type: "icmp", interval: 60, weight: 0, loss: 0, clients: [] },
        { id: 2, name: "广州电信", target: "202.96.128.86", type: "icmp", interval: 60, weight: 0, loss: 0, clients: [] },
      ],
      bindings: { "1": ["node-a"], "2": ["node-b"] },
      clients: [
        { uuid: "node-a", name: "Tokyo-1" },
        { uuid: "node-b", name: "SG-1" },
      ],
    });
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      taskId: 1,
      taskName: "内网测试",
      target: "192.168.1.10",
      affectedClientNames: ["Tokyo-1"],
    });
  });
});
