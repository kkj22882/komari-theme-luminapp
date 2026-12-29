import { describe, expect, it } from "vitest";
import {
  buildNativeOutboundProbeCommand,
  isPublicIpv4,
  NATIVE_OUTBOUND_OUTPUT_PREFIX,
  parseNativeOutboundProbeOutput,
} from "@/services/outboundRouteProbe";

describe("outboundRouteProbe", () => {
  it("校验公网 IPv4 并构建零单引号、零 [[ 的 POSIX sh 去程追踪脚本", () => {
    expect(isPublicIpv4("1.1.1.1")).toBe(true);
    expect(isPublicIpv4("192.168.1.1")).toBe(false);
    expect(isPublicIpv4("10.0.0.2")).toBe(false);
    expect(isPublicIpv4("127.0.0.1")).toBe(false);

    const cmd = buildNativeOutboundProbeCommand([
      { uuid: "tokyo-01", ip: "198.51.100.10" },
      { uuid: "sg-01", ip: "203.0.113.20" },
      { uuid: "priv-01", ip: "10.0.0.8" },
    ]);

    expect(cmd.startsWith("sh -c '")).toBe(true);
    expect(cmd.endsWith("'")).toBe(true);
    expect(cmd.slice(7, -1)).not.toContain("'");
    expect(cmd).not.toContain("[[");
    expect(cmd).toContain("tokyo-01=198.51.100.10");
    expect(cmd).toContain("sg-01=203.0.113.20");
    expect(cmd).not.toContain("priv-01");
  });

  it("解析 LUMINA_OUTBOUND_V1 输出（含 ASN 与跳点 IPv4 兜底映射）且脱敏不泄露真实 IP", () => {
    const stdout = [
      `${NATIVE_OUTBOUND_OUTPUT_PREFIX}TOOL=traceroute`,
      `${NATIVE_OUTBOUND_OUTPUT_PREFIX}ITEM:tokyo-01=59.43.1.2,59.43.2.3|35.6`,
      `${NATIVE_OUTBOUND_OUTPUT_PREFIX}ITEM:sg-01=4837,10099,218.105.1.1|62.1`,
      `${NATIVE_OUTBOUND_OUTPUT_PREFIX}DONE`,
    ].join("\n");

    const parsed = parseNativeOutboundProbeOutput(stdout, 1764050000 * 1000);
    expect(parsed.status).toBe("ok");
    expect(parsed.tool).toBe("traceroute");
    expect(parsed.updatedByTarget["tokyo-01"]).toBe(
      "outbound-route:asns=4809;rtt=35.6;tool=traceroute@1764050000",
    );
    expect(parsed.updatedByTarget["sg-01"]).toBe(
      "outbound-route:asns=4837.10099.9929;rtt=62.1;tool=traceroute@1764050000",
    );

    const serialized = JSON.stringify(parsed.updatedByTarget);
    expect(serialized).not.toContain("59.43.1.2");
    expect(serialized).not.toContain("218.105.1.1");
    expect(parseNativeOutboundProbeOutput("LUMINA_OUTBOUND_ERR:no-tool").status).toBe("no-tool");
  });
});
