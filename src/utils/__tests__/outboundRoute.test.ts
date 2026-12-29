import { describe, expect, it } from "vitest";
import {
  formatOutboundRouteTitle,
  mergeOutboundRouteResults,
  normalizeOutboundRouteResults,
  normalizeOutboundRouteSources,
  parseOutboundRouteTag,
  resolveNodeOutboundRoutes,
  serializeOutboundRouteTag,
} from "@/utils/outboundRoute";

describe("outboundRoute codec & classification", () => {
  it("序列化并解析去程路由标签，自定义大陆源与运营商源均可准确识别骨干线路", () => {
    const tag = serializeOutboundRouteTag({
      asns: ["4809", "4809"],
      rttMs: 38.42,
      tool: "traceroute",
      measuredAt: 1764050000 * 1000,
    });
    expect(tag).toBe("outbound-route:asns=4809.4809;rtt=38.4;tool=traceroute@1764050000");

    const customEntry = parseOutboundRouteTag(tag, {
      uuid: "sh-bgp",
      label: "沪BGP",
      carrier: "CUSTOM",
    });
    expect(customEntry).not.toBeNull();
    expect(customEntry?.mainLine).toBe("CN2GIA");
    expect(customEntry?.grade).toBe("精品线路");
    expect(customEntry?.rttMs).toBe(38.4);

    const title = formatOutboundRouteTitle(customEntry!);
    expect(title).toContain("沪BGP → 本节点");
    expect(title).toContain("38.4 ms");
  });

  it("规范化探测源与多源合并结果，按配置顺序解析节点去程列表", () => {
    const sources = normalizeOutboundRouteSources([
      { uuid: "sh-bgp", label: "沪BGP", carrier: "CUSTOM" },
      { uuid: "gd-cm", label: "广移", carrier: "CM" },
      { uuid: "sh-bgp", label: "重复应忽略", carrier: "CT" },
    ]);
    expect(sources).toHaveLength(2);

    const merged = mergeOutboundRouteResults(
      mergeOutboundRouteResults({}, "sh-bgp", {
        "tokyo-01": "outbound-route:asns=4809.4809;rtt=34.0@1764050000",
      }),
      "gd-cm",
      {
        "tokyo-01": "outbound-route:asns=58807;rtt=52.5@1764050000",
      },
    );
    const normalized = normalizeOutboundRouteResults(merged);
    const entries = resolveNodeOutboundRoutes("tokyo-01", sources, normalized);

    expect(entries.map((e) => [e.sourceLabel, e.mainLine, e.rttMs])).toEqual([
      ["沪BGP", "CN2GIA", 34],
      ["广移", "CMIN2", 52.5],
    ]);
  });

  it("marks delayed and stale outbound probes in the tooltip instead of presenting them as current", () => {
    const tag = "outbound-route:asns=4809.4809;rtt=38.4;tool=traceroute@1700000000";
    const source = { uuid: "sh-bgp", label: "沪BGP", carrier: "CUSTOM" as const };
    const day = 24 * 60 * 60 * 1000;

    const delayed = parseOutboundRouteTag(tag, source, 1700000000 * 1000 + 2 * day);
    const stale = parseOutboundRouteTag(tag, source, 1700000000 * 1000 + 8 * day);
    expect(delayed?.freshness).toBe("delayed");
    expect(stale?.freshness).toBe("stale");
    expect(formatOutboundRouteTitle(delayed!)).toContain("数据已超过 1 天未更新");
    expect(formatOutboundRouteTitle(stale!)).toContain("数据已超过 7 天未更新");
  });
});
