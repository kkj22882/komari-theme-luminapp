import { describe, expect, it } from "vitest";
import {
  buildNodeHardwareBadges,
  buildNodeRuntimeBadges,
  formatCompactCapacity,
  isMainlandChinaNode,
  shortenCpuName,
  shortenGpuName,
  shortenKernelVersion,
} from "@/utils/nodeSpecBadges";

const GIB = 1024 ** 3;
const TIB = 1024 ** 4;

describe("nodeSpecBadges", () => {
  it("formats compact capacities cleanly", () => {
    expect(formatCompactCapacity(512 * 1024 ** 2)).toBe("512M");
    expect(formatCompactCapacity(8 * GIB)).toBe("8G");
    expect(formatCompactCapacity(1.5 * TIB)).toBe("1.5T");
    expect(formatCompactCapacity(0)).toBe("");
  });

  it("shortens common CPU, GPU, and kernel strings", () => {
    expect(shortenCpuName("AMD EPYC 7B13 64-Core Processor")).toBe("EPYC 7B13");
    expect(shortenCpuName("Intel(R) Xeon(R) Gold 6338 CPU @ 2.00GHz")).toBe("Xeon 6338");
    expect(shortenGpuName("NVIDIA GeForce RTX 4090")).toBe("RTX 4090");
    expect(shortenKernelVersion("6.1.0-21-amd64")).toBe("Linux 6.1");
  });

  it("builds hardware spec badges for route-less nodes with density limits", () => {
    const node = {
      region: "CN",
      cpu_cores: 4,
      cpu_name: "Intel(R) Xeon(R) Gold 6338 CPU @ 2.00GHz",
      mem_total: 8 * GIB,
      disk_total: 200 * GIB,
      virtualization: "KVM",
    };

    expect(
      buildNodeHardwareBadges(node, "large").map((badge) => [badge.prefix, badge.label]),
    ).toEqual([
      ["核", "4C"],
      ["存", "8G"],
      ["盘", "200G"],
      [undefined, "KVM"],
    ]);

    expect(buildNodeHardwareBadges(node, "mini")).toHaveLength(3);
  });

  it("builds runtime badges with mainland CN tag and environment summary without GPU", () => {
    const cnNode = {
      region: "CN",
      cpu_name: "Intel(R) Xeon(R) Gold 6338 CPU @ 2.00GHz",
      arch: "x86_64",
      kernel_version: "6.1.0-21-amd64",
      gpu_name: "NVIDIA GK208B [GeForce GT 710]",
    };

    expect(isMainlandChinaNode("CN")).toBe(true);
    expect(isMainlandChinaNode("HK")).toBe(false);

    expect(buildNodeRuntimeBadges(cnNode, "large").map((badge) => badge.label)).toEqual([
      "中国大陆",
      "Xeon 6338",
      "x86_64",
      "Linux 6.1",
    ]);

    expect(buildNodeRuntimeBadges(cnNode, "mini").map((badge) => badge.label)).toEqual([
      "国内",
      "Xeon 6338",
    ]);
  });
});
