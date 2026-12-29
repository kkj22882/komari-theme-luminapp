import { describe, expect, it } from "vitest";
import {
  computeIpPurityScenarios,
  evaluateIpPurity,
  mergeIpPurityResults,
  normalizeIpPurityResults,
  normalizeUsageTypeString,
  parseAbuserScoreText,
} from "../ipPurity";

describe("parseAbuserScoreText & normalizeUsageTypeString", () => {
  it("解析 ipapi.is 风格滥用分与各大库 IP 类型代码", () => {
    expect(parseAbuserScoreText("0.0125 (Elevated)")).toEqual({
      score: 0.0125,
      level: "Elevated",
    });
    expect(normalizeUsageTypeString("DCH")).toBe("hosting");
    expect(normalizeUsageTypeString("Data Center/Web Hosting/Transit")).toBe("hosting");
    expect(normalizeUsageTypeString("Fixed Line ISP")).toBe("isp");
    expect(normalizeUsageTypeString("COM")).toBe("business");
    expect(normalizeUsageTypeString("MOB")).toBe("mobile");
    expect(normalizeUsageTypeString("EDU")).toBe("education");
  });
});

describe("evaluateIpPurity", () => {
  it("原生无污染家宽保持 100 极净；干净机房与广播 IP 按主流信任基线合理落入纯净区间", () => {
    const cleanIsp = evaluateIpPurity({
      family: 4,
      usageType: "isp",
      companyType: "isp",
      countryCode: "US",
      registeredCountryCode: "US",
      scamalyticsScore: 0,
      abuseIpdbScore: 0,
      proxyCheckRisk: 0,
      signals: {},
      sources: ["Scamalytics", "IPinfo", "ipapi", "ProxyCheck"],
    });
    expect(cleanIsp.score).toBe(100);
    expect(cleanIsp.level).toBe("excellent");
    expect(cleanIsp.deductions).toEqual([]);

    const cleanDcBroadcast = evaluateIpPurity({
      family: 4,
      usageType: "hosting",
      companyType: "hosting",
      countryCode: "SG",
      registeredCountryCode: "US",
      abuserScore: 0.002,
      abuserLevel: "Low",
      abuseIpdbScore: 0,
      abuseIpdbReports: 0,
      proxyCheckRisk: 12,
      hasRdns: true,
      signals: { datacenter: true },
      sources: ["IPinfo", "ipapi", "IP2Location", "AbuseIPDB", "ProxyCheck"],
    });
    expect(cleanDcBroadcast.score).toBe(79);
    expect(cleanDcBroadcast.level).toBe("good");
    expect(cleanDcBroadcast.usageType).toBe("hosting");
    expect(cleanDcBroadcast.nativeType).toBe("broadcast");
  });

  it("命中 AbuseIPDB / VPN / Proxy / 滥用 / 高风控分时准确扣分并归入低分污染", () => {
    const dirty = evaluateIpPurity({
      family: 4,
      usageType: "hosting",
      countryCode: "DE",
      registeredCountryCode: "DE",
      abuserScore: 0.08,
      abuserLevel: "High",
      abuseIpdbScore: 40,
      abuseIpdbReports: 12,
      proxyCheckRisk: 85,
      signals: {
        datacenter: true,
        proxy: true,
        vpn: true,
        abuser: true,
        crawler: true,
      },
      sources: ["ipapi", "AbuseIPDB", "ProxyCheck"],
    });
    expect(dirty.score).toBeLessThan(20);
    expect(dirty.level).toBe("poor");
    expect(dirty.deductions.some((d) => d.label.includes("AbuseIPDB"))).toBe(true);
    expect(dirty.deductions.some((d) => d.label.includes("Proxy"))).toBe(true);
  });

  it("结合 Scamalytics 连续欺诈分、rDNS 与云机房误标校准，对齐主流站点评分区分度", () => {
    const cleanServerNoRdns = evaluateIpPurity({
      family: 4,
      usageType: "hosting",
      countryCode: "US",
      registeredCountryCode: "US",
      scamalyticsScore: 0,
      scamalyticsRisk: "low",
      proxyCheckRisk: 0,
      hasRdns: false,
      signals: { datacenter: true },
      sources: ["Scamalytics", "ProxyCheck"],
    });
    const cleanCloud = evaluateIpPurity({
      family: 4,
      usageType: "hosting",
      countryCode: "DE",
      registeredCountryCode: "DE",
      scamalyticsScore: 6,
      scamalyticsRisk: "low",
      proxyCheckRisk: 66,
      proxyCheckUncorroboratedDatacenter: true,
      hasRdns: true,
      signals: { datacenter: true },
      sources: ["Scamalytics", "ProxyCheck"],
    });
    const mediumCloud = evaluateIpPurity({
      family: 4,
      usageType: "hosting",
      countryCode: "SG",
      registeredCountryCode: "US",
      scamalyticsScore: 38,
      scamalyticsRisk: "medium",
      proxyCheckRisk: 66,
      proxyCheckUncorroboratedDatacenter: true,
      hasRdns: false,
      signals: { datacenter: true },
      sources: ["Scamalytics", "ProxyCheck"],
    });
    const heavyCloud = evaluateIpPurity({
      family: 4,
      usageType: "hosting",
      countryCode: "US",
      registeredCountryCode: "US",
      scamalyticsScore: 56,
      scamalyticsRisk: "medium",
      proxyCheckRisk: 66,
      proxyCheckUncorroboratedDatacenter: true,
      hasRdns: true,
      signals: { datacenter: true },
      sources: ["Scamalytics", "ProxyCheck"],
    });
    expect(cleanServerNoRdns.score).toBe(81);
    expect(cleanCloud.score).toBe(79);
    expect(mediumCloud.score).toBe(51);
    expect(heavyCloud.score).toBe(51);
    expect(cleanServerNoRdns.score).toBeGreaterThan(mediumCloud.score);
  });

  it("实时 DNSBL 黑名单命中按数量分级扣分（1/2/3+ 家）并标记滥用信号", () => {
    const hit1 = evaluateIpPurity({
      family: 4,
      usageType: "hosting",
      countryCode: "US",
      registeredCountryCode: "US",
      hasRdns: true,
      dnsblChecked: 12,
      dnsblHits: ["Spamhaus"],
      signals: { datacenter: true },
      sources: ["Scamalytics", "DNSBL"],
    });
    const hit2 = evaluateIpPurity({
      family: 4,
      usageType: "hosting",
      countryCode: "US",
      registeredCountryCode: "US",
      hasRdns: true,
      dnsblChecked: 12,
      dnsblHits: ["Spamhaus", "SpamCop"],
      signals: { datacenter: true },
      sources: ["Scamalytics", "DNSBL"],
    });
    const hit3 = evaluateIpPurity({
      family: 4,
      usageType: "hosting",
      countryCode: "US",
      registeredCountryCode: "US",
      hasRdns: true,
      dnsblChecked: 12,
      dnsblHits: ["Spamhaus", "SpamCop", "Barracuda"],
      signals: { datacenter: true },
      sources: ["Scamalytics", "DNSBL"],
    });

    // 基准 85（100 - 15 机房），叠加外部黑名单分级扣分 16 / 24 / 32
    expect(hit1.score).toBe(69);
    expect(hit2.score).toBe(61);
    expect(hit3.score).toBe(53);
    expect(hit1.signals.abuser).toBe(true);
    expect(hit1.dnsblChecked).toBe(12);
    expect(hit1.dnsblHits).toEqual(["Spamhaus"]);
    expect(hit2.deductions.some((d) => d.label.includes("黑名单") && d.points === 24)).toBe(true);
  });

  it("场景适配度在纯净度基础上体现家宽原生与机房广播差异", () => {
    const residential = evaluateIpPurity({
      family: 6,
      usageType: "isp",
      countryCode: "JP",
      registeredCountryCode: "JP",
      signals: {},
      sources: ["ipapi"],
    });
    const dcBroadcast = evaluateIpPurity({
      family: 4,
      usageType: "hosting",
      countryCode: "HK",
      registeredCountryCode: "US",
      signals: { datacenter: true },
      sources: ["ipapi"],
    });
    const rScenarios = computeIpPurityScenarios(residential);
    const dScenarios = computeIpPurityScenarios(dcBroadcast);
    expect(rScenarios.social).toBe(100);
    expect(dScenarios.social).toBeLessThan(rScenarios.social);
    expect(dScenarios.streaming).toBeLessThan(rScenarios.streaming);
  });
});

describe("normalizeIpPurityResults & mergeIpPurityResults", () => {
  it("规范化多库列表并保留已有另一栈记录", () => {
    const normalized = normalizeIpPurityResults({
      "node-1": {
        v4: {
          score: 94.2,
          usageType: "hosting",
          companyType: "business",
          nativeType: "native",
          signals: { datacenter: true },
          databases: [
            { id: "ipinfo", usageType: "hosting", riskLabel: "正常", countryCode: "SG" },
            { id: "invalid-db", usageType: "isp" },
          ],
          sources: ["IPinfo", "DNSBL"],
          dnsblChecked: 12,
          dnsblHits: ["Spamhaus", "Spamhaus", "  "],
          measuredAt: 1700000000000,
        },
        v6: { score: "bad" },
      },
    });

    expect(normalized["node-1"]?.v4?.score).toBe(94);
    expect(normalized["node-1"]?.v4?.databases).toHaveLength(1);
    expect(normalized["node-1"]?.v4?.dnsblChecked).toBe(12);
    expect(normalized["node-1"]?.v4?.dnsblHits).toEqual(["Spamhaus"]);
    expect(normalized["node-1"]?.v6).toBeUndefined();

    const merged = mergeIpPurityResults(normalized, {
      "node-1": {
        v6: evaluateIpPurity({
          family: 6,
          usageType: "isp",
          countryCode: "JP",
          registeredCountryCode: "JP",
          signals: {},
          sources: ["ipapi"],
          measuredAt: 1700000001000,
        }),
      },
    });
    expect(merged["node-1"]?.v4?.score).toBe(94);
    expect(merged["node-1"]?.v6?.score).toBe(100);
  });
});
