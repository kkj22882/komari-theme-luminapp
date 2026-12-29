import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildInstanceReportHtml,
  printInstanceReportHtml,
  sanitizeReportFilename,
} from "@/utils/instanceReport";
import { matchesNodeSearchQuery } from "@/utils/nodeSearch";
import type { NodeInfo } from "@/types/komari";

const SAMPLE_NODE: NodeInfo = {
  uuid: "tokyo-01",
  name: "Tokyo <Edge>",
  cpu_name: "AMD EPYC",
  virtualization: "KVM",
  arch: "x86_64",
  cpu_cores: 2,
  os: "Debian 12",
  kernel_version: "6.1",
  gpu_name: "",
  region: "JP",
  public_remark: "CN2 GIA 优化",
  mem_total: 2 * 1024 ** 3,
  swap_total: 0,
  disk_total: 40 * 1024 ** 3,
  weight: 1,
  price: 10,
  billing_cycle: "month",
  auto_renewal: true,
  currency: "USD",
  expired_at: "",
  group: "亚太",
  tags: "日本; CN2",
  hidden: false,
  traffic_limit: 1000 * 1024 ** 3,
  traffic_limit_type: "sum",
  ipv4: "198.51.100.77",
  ipv6: "2001:db8::77",
  created_at: "",
  updated_at: "",
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("instanceReport & nodeSearch", () => {
  it("opens a printable window and immediately severs its opener", () => {
    const documentMock = {
      open: vi.fn(),
      write: vi.fn(),
      close: vi.fn(),
    };
    const popup = {
      document: documentMock,
      opener: {} as unknown,
      focus: vi.fn(),
      print: vi.fn(),
    };
    const open = vi.fn(() => popup);
    vi.stubGlobal("window", {
      open,
      setTimeout: (callback: () => void) => {
        callback();
        return 0;
      },
    });

    printInstanceReportHtml("node-report.html", "<!doctype html><p>ok</p>");

    expect(open).toHaveBeenCalledWith("", "_blank");
    expect(popup.opener).toBeNull();
    expect(documentMock.write).toHaveBeenCalledWith("<!doctype html><p>ok</p>");
    expect(popup.focus).toHaveBeenCalled();
    expect(popup.print).toHaveBeenCalled();
  });

  it("生成脱敏离线 HTML 报告（不含真实 IPv4/IPv6 且转义特殊字符）", () => {
    const html = buildInstanceReportHtml({
      siteName: "LuminaPP Demo",
      node: SAMPLE_NODE,
      routeResults: {
        beijing: "transit-route:ct=4809.4809,cu=9929.9929,cm=58807.58807@1764050000",
      },
      ipPurity: {
        v4: {
          family: 4,
          score: 81,
          level: "good",
          usageType: "hosting",
          nativeType: "native",
          asn: "AS45102",
          org: "Example IDC",
          countryCode: "JP",
          dnsblChecked: 12,
          dnsblHits: [],
          signals: { datacenter: true, proxy: false, vpn: false, tor: false, abuser: false, crawler: false },
          deductions: [{ label: "机房 / 服务器 IP", points: 15 }],
          databases: [{ id: "scamalytics", usageType: "hosting", riskLabel: "欺诈 0 (low)", countryCode: "JP" }],
          sources: ["Scamalytics", "DNSBL"],
          measuredAt: 1764050000000,
        },
      },
      timeZone: "Asia/Shanghai",
      generatedAt: Date.UTC(2026, 10, 27, 8, 0, 0),
    });

    expect(html).toContain("Tokyo &lt;Edge&gt;");
    expect(html).not.toContain("198.51.100.77");
    expect(html).not.toContain("2001:db8::77");
    expect(html).toContain("0/12 纯净");
    expect(html).toContain("Asia/Shanghai");
    expect(sanitizeReportFilename("Tokyo / Edge:01")).toBe("Tokyo---Edge-01-report.html");
  });

  it("支持多词 AND 匹配节点名称、地区、分组、标签与备注", () => {
    expect(matchesNodeSearchQuery(SAMPLE_NODE, "tokyo cn2")).toBe(true);
    expect(matchesNodeSearchQuery(SAMPLE_NODE, "亚太 jp")).toBe(true);
    expect(matchesNodeSearchQuery(SAMPLE_NODE, "tokyo us")).toBe(false);
    expect(matchesNodeSearchQuery(SAMPLE_NODE, "   ")).toBe(true);
  });
});
