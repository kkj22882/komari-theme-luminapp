import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { evaluateIpPurity } from "@/utils/ipPurity";
import { IpPurityBadge, IpPurityDetailCard } from "../IpPurityPopover";

describe("IpPurityPopover components", () => {
  const sampleV4 = evaluateIpPurity({
    family: 4,
    usageType: "hosting",
    companyType: "business",
    asn: "AS45102",
    org: "Alibaba Cloud",
    countryCode: "HK",
    registeredCountryCode: "US",
    city: "Hong Kong",
    abuserScore: 0.015,
    abuserLevel: "Elevated",
    abuseIpdbScore: 20,
    abuseIpdbReports: 3,
    proxyCheckRisk: 15,
    signals: { datacenter: true, vpn: false, proxy: false, tor: false, abuser: false, crawler: false },
    databases: [
      { id: "ipinfo", usageType: "hosting", riskLabel: "正常", countryCode: "HK" },
      { id: "ipregistry", usageType: "hosting", companyType: "business", riskLabel: "正常", countryCode: "HK" },
      { id: "ipapi", usageType: "hosting", riskScore: 2, riskLabel: "Elevated", countryCode: "HK" },
      { id: "ip2location", usageType: "hosting", riskLabel: "正常", countryCode: "HK" },
      { id: "abuseipdb", usageType: "hosting", riskScore: 20, riskLabel: "20% (3举报)", countryCode: "HK" },
      { id: "proxycheck", usageType: "hosting", riskScore: 15, riskLabel: "风险 15", countryCode: "HK" },
    ],
    sources: ["IPinfo", "ipregistry", "ipapi", "IP2Location", "AbuseIPDB", "ProxyCheck"],
    measuredAt: Date.parse("2026-11-26T10:00:00+08:00"),
  });

  it("IpPurityBadge 渲染带协议与分数的着色药丸", () => {
    const html = renderToStaticMarkup(<IpPurityBadge entry={sampleV4} />);
    expect(html).toContain("ip-purity-badge");
    expect(html).toContain("is-fair");
    expect(html).toContain(">V4<");
    expect(html).toContain(">64<");
  });

  it("IpPurityDetailCard 渲染评分、双类型、多库对照表（5 大主流库 + ProxyCheck）与场景适配度", () => {
    const html = renderToStaticMarkup(<IpPurityDetailCard entry={sampleV4} />);
    expect(html).toContain("IPv4 纯净度");
    expect(html).toContain("一般");
    expect(html).toContain("广播 IP");
    expect(html).toContain("机房 IDC");
    expect(html).toContain("公司：商业专线");
    expect(html).toContain("ip-purity-db-table");
    expect(html).toContain("IPinfo");
    expect(html).toContain("ipregistry");
    expect(html).toContain("ipapi");
    expect(html).toContain("IP2Location");
    expect(html).toContain("AbuseIPDB");
    expect(html).toContain("ProxyCheck");
    expect(html).toContain("20% (3举报)");
    expect(html).toContain("AI 服务");
    expect(html).toContain("流媒体");
    expect(html).toContain("社媒跨境");
  });
});
