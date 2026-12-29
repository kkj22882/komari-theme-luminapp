import { describe, expect, it } from "vitest";
import {
  buildNativeIpPurityCommand,
  NATIVE_IP_PURITY_PREFIX,
  parseNativeIpPurityOutput,
  sanitizeApiKey,
} from "../ipPurityProbe";

describe("buildNativeIpPurityCommand & sanitizeApiKey", () => {
  it("默认免 Key 脚本查询 Scamalytics + IPQuery + ip.guide + 4 大库，无内嵌单引号，填入可选 Key 后启用全部增强库", () => {
    expect(sanitizeApiKey("abc-123_XYZ';rm -rf /")).toBe("abc-123_XYZrm-rf");

    const keyless = buildNativeIpPurityCommand();
    expect(keyless.startsWith("sh -c '")).toBe(true);
    expect(keyless.endsWith("'")).toBe(true);
    // 外层 sh -c '...' 内部不得再包含单引号，确保 POSIX sh / BusyBox 安全执行
    expect(keyless.slice(7, -1)).not.toContain("'");
    expect(keyless).toContain("scamalytics.com/ip/$ip");
    expect(keyless).toContain("api.ipquery.io/$ip");
    expect(keyless).toContain("ip.guide/$ip");
    expect(keyless).toContain("ip-api.com/json/$ip");
    expect(keyless).toContain("api.ipapi.is");
    expect(keyless).toContain("ipinfo.io/widget/demo/$ip");
    expect(keyless).toContain("ipinfo.io");
    expect(keyless).toContain("api.ip2location.io");
    expect(keyless).toContain("proxycheck.io/v2");
    expect(keyless).toContain("check_dnsbl()");
    expect(keyless).toContain("dns.google/resolve");
    expect(keyless).toContain("zen.spamhaus.org");
    expect(keyless).toContain("--connect-timeout 6");
    expect(keyless).toContain("--max-time 12");
    expect(keyless).not.toContain("api.abuseipdb.com");
    expect(keyless).not.toContain("[[");

    const withKeys = buildNativeIpPurityCommand({
      abuseIpdbKey: "abuse-test-key",
      ipregistryKey: "ipreg-test-key",
      ip2locationKey: "ip2-test-key",
      ipinfoToken: "ipinfo-test-token",
      ipapiKey: "ipapi-test-key",
    });
    expect(withKeys).toContain("api.abuseipdb.com/api/v2/check");
    expect(withKeys).toContain("api.ipregistry.co/$ip?key=ipreg-test-key");
    expect(withKeys).toContain("ipinfo.io/$ip/json?token=ipinfo-test-token");
    expect(withKeys).toContain("api.ip2location.io/?ip=$ip&key=ip2-test-key");
    expect(withKeys).toContain("api.ipapi.is/?q=$ip&key=ipapi-test-key");
  });
});

describe("parseNativeIpPurityOutput", () => {
  it("解析全量 7 库 IPv4 + IPv6 输出，汇总多库类型对照且不泄露原始 IP", () => {
    const raw = [
      `${NATIVE_IP_PURITY_PREFIX}V4_SCAM:{"score":0,"risk":"low","blacklisted":false,"vpn":false,"tor":false,"proxy":false,"bot":false,"datacenter":true,"lists":""}`,
      `${NATIVE_IP_PURITY_PREFIX}V4_IPAPI:{"ip":"203.0.113.5","is_datacenter":true,"is_proxy":false,"is_vpn":false,"is_tor":false,"is_abuser":false,"is_crawler":false,"company":{"name":"Alibaba Cloud","type":"hosting","abuser_score":"0.0020 (Low)"},"asn":{"asn":45102,"country":"SG","org":"Alibaba Cloud","type":"hosting"},"location":{"country_code":"SG","city":"Singapore"}}`,
      `${NATIVE_IP_PURITY_PREFIX}V4_IPINFO:{"ip":"203.0.113.5","country":"SG","city":"Singapore","org":"AS45102 Alibaba Cloud"}`,
      `${NATIVE_IP_PURITY_PREFIX}V4_IP2LOC:{"ip":"203.0.113.5","country_code":"SG","asn":"45102","as":"Alibaba Cloud","is_proxy":false,"usage_type":"DCH"}`,
      `${NATIVE_IP_PURITY_PREFIX}V4_IPREG:{"ip":"203.0.113.5","company":{"name":"Alibaba","type":"hosting"},"connection":{"asn":45102,"type":"hosting"},"location":{"country":{"code":"SG"}},"security":{"is_cloud_provider":true,"is_proxy":false,"is_vpn":false,"is_tor":false,"is_abuser":false}}`,
      `${NATIVE_IP_PURITY_PREFIX}V4_ABUSE:{"data":{"abuseConfidenceScore":0,"totalReports":0,"usageType":"Data Center/Web Hosting/Transit","countryCode":"SG","isTor":false}}`,
      `${NATIVE_IP_PURITY_PREFIX}V4_PROXYCHECK:{"status":"ok","203.0.113.5":{"asn":"AS45102","isocode":"SG","proxy":"no","type":"Hosting","risk":10}}`,
      `${NATIVE_IP_PURITY_PREFIX}V6_IPAPI:{"ip":"2001:db8::5","is_datacenter":false,"is_proxy":false,"is_vpn":false,"is_tor":false,"is_abuser":false,"is_crawler":false,"company":{"name":"NTT","type":"isp","abuser_score":"0.0000 (Low)"},"asn":{"asn":2914,"country":"JP","org":"NTT","type":"isp"},"location":{"country_code":"JP","city":"Tokyo"}}`,
      `${NATIVE_IP_PURITY_PREFIX}DONE`,
    ].join("\n");

    const parsed = parseNativeIpPurityOutput(raw, 1700000000000);
    expect(parsed.status).toBe("updated");
    // 原生无污染机房且无 rDNS：100 - 15(机房) - 4(无rDNS) = 81
    expect(parsed.record?.v4?.score).toBe(81);
    expect(parsed.record?.v4?.usageType).toBe("hosting");
    expect(parsed.record?.v4?.databases.map((d) => d.id)).toEqual([
      "scamalytics",
      "ipinfo",
      "ipregistry",
      "ipapi",
      "ip2location",
      "abuseipdb",
      "proxycheck",
    ]);
    // 原生无污染家宽 ISP：保持 100 极净
    expect(parsed.record?.v6?.score).toBe(100);
    expect(parsed.record?.v6?.usageType).toBe("isp");
    const serialized = JSON.stringify(parsed.record);
    expect(serialized).not.toContain("203.0.113.5");
    expect(serialized).not.toContain("2001:db8::5");
  });

  it("校准云机房被 ProxyCheck 一刀切标为 VPN+66 的误报，并兼容免 Key ipapi 精简版与 ip.guide 广播判定", () => {
    const raw = [
      `${NATIVE_IP_PURITY_PREFIX}V4_SCAM:{"score":11,"risk":"low","blacklisted":false,"vpn":false,"tor":false,"proxy":false,"bot":false,"datacenter":true,"lists":""}`,
      `${NATIVE_IP_PURITY_PREFIX}V4_IPQUERY:{"ip":"139.180.192.1","isp":{"asn":"AS20473","org":"The Constant Company, LLC"},"location":{"country_code":"JP","city":"Tokyo"},"risk":{"is_mobile":false,"is_vpn":false,"is_tor":false,"is_proxy":false,"is_datacenter":true,"risk_score":0}}`,
      `${NATIVE_IP_PURITY_PREFIX}V4_IPGUIDE:{"ip":"139.180.192.1","network":{"autonomous_system":{"asn":20473,"organization":"Vultr","country":"US"}}}`,
      `${NATIVE_IP_PURITY_PREFIX}V4_IPAPI:{"ip":"139.180.192.1","company":"Vultr Holdings, LLC","asn":"AS20473 The Constant Company, LLC","city":"Tokyo","country":"Japan"}`,
      `${NATIVE_IP_PURITY_PREFIX}V4_IPINFO:{"ip":"139.180.192.1","country":"JP","city":"Tokyo","org":"AS20473 The Constant Company, LLC"}`,
      `${NATIVE_IP_PURITY_PREFIX}V4_IP2LOC:{"ip":"139.180.192.1","country_code":"JP","asn":"20473","as":"The Constant Company","is_proxy":false}`,
      `${NATIVE_IP_PURITY_PREFIX}V4_PROXYCHECK:{"status":"ok","139.180.192.1":{"asn":"AS20473","isocode":"JP","proxy":"yes","type":"VPN","risk":66}}`,
      `${NATIVE_IP_PURITY_PREFIX}DONE`,
    ].join("\n");

    const parsed = parseNativeIpPurityOutput(raw, 1700000000000);
    expect(parsed.status).toBe("updated");
    const v4 = parsed.record?.v4;
    // 100 - 15(机房) - 6(广播) - 4(无rDNS) - 6(Scam 11) - 3(PC云标) = 66
    expect(v4?.score).toBe(66);
    expect(v4?.signals.vpn).toBe(false);
    expect(v4?.usageType).toBe("hosting");
    expect(v4?.nativeType).toBe("broadcast");
    expect(v4?.registeredCountryCode).toBe("US");
    expect(v4?.scamalyticsScore).toBe(11);
    expect(v4?.databases.find((d) => d.id === "proxycheck")?.riskLabel).toBe("机房标记 (66)");
    expect(v4?.databases.find((d) => d.id === "ipapi")?.riskLabel).toBe("基础档");
  });

  it("识别 Scamalytics Server=Yes 小商家 VPS（无 rDNS），对齐主流站点 81 分而非虚高 100 分", () => {
    const raw = [
      `${NATIVE_IP_PURITY_PREFIX}V4_SCAM:{"score":0,"risk":"low","blacklisted":false,"vpn":false,"tor":false,"proxy":false,"bot":false,"datacenter":true,"lists":""}`,
      `${NATIVE_IP_PURITY_PREFIX}V4_IPQUERY:{"ip":"23.236.78.93","isp":{"asn":"AS0","org":""},"location":{"country_code":"US","city":"Los Angeles"},"risk":{"is_mobile":false,"is_vpn":false,"is_tor":false,"is_proxy":false,"is_datacenter":false,"risk_score":0}}`,
      `${NATIVE_IP_PURITY_PREFIX}V4_IPGUIDE:{"ip":"23.236.78.93","network":{"autonomous_system":{"asn":1054,"organization":"Zont LLC","country":"US"}}}`,
      `${NATIVE_IP_PURITY_PREFIX}V4_IPAPI:{"ip":"23.236.78.93","company":"Aoyou L.L.C","asn":"AS1054 Zont LLC","city":"Los Angeles","country":"United States"}`,
      `${NATIVE_IP_PURITY_PREFIX}V4_IPINFO:{"ip":"23.236.78.93","country":"US","city":"Los Angeles","org":"AS1054 Zont LLC"}`,
      `${NATIVE_IP_PURITY_PREFIX}V4_IP2LOC:{"ip":"23.236.78.93","country_code":"US","asn":"1054","as":"Zont LLC","is_proxy":false}`,
      `${NATIVE_IP_PURITY_PREFIX}V4_PROXYCHECK:{"status":"ok","23.236.78.93":{"asn":"AS1054","isocode":"US","proxy":"no","type":"Business","risk":0}}`,
      `${NATIVE_IP_PURITY_PREFIX}DONE`,
    ].join("\n");

    const parsed = parseNativeIpPurityOutput(raw, 1700000000000);
    expect(parsed.status).toBe("updated");
    const v4 = parsed.record?.v4;
    expect(v4?.usageType).toBe("hosting");
    expect(v4?.hasRdns).toBe(false);
    expect(v4?.score).toBe(81);
    expect(v4?.level).toBe("good");
  });

  it("解析 IPinfo widget/demo 双类型、ip-api.com 免 Key 类型与 Scamalytics 地区/连接类型，消除对照表空白", () => {
    const raw = [
      `${NATIVE_IP_PURITY_PREFIX}V4_SCAM:{"score":0,"risk":"low","blacklisted":false,"vpn":false,"tor":false,"proxy":false,"bot":false,"datacenter":false,"non_dc":false,"cc":"HK","conn":"Corporate","lists":""}`,
      `${NATIVE_IP_PURITY_PREFIX}V4_IPINFO:{"input":"198.51.100.8","data":{"ip":"198.51.100.8","country":"HK","city":"Hong Kong","org":"AS12345 Example IDC","asn":{"asn":"AS12345","type":"hosting"},"company":{"name":"Example Corp","type":"business"},"privacy":{"vpn":false,"proxy":false,"tor":false,"hosting":true},"is_hosting":true,"is_mobile":false}}`,
      `${NATIVE_IP_PURITY_PREFIX}V4_IPAPI:{"status":"success","countryCode":"HK","city":"Hong Kong","isp":"Example IDC","org":"Example IDC","as":"AS12345 Example IDC","reverse":"","mobile":false,"proxy":false,"hosting":true}`,
      `${NATIVE_IP_PURITY_PREFIX}DONE`,
    ].join("\n");

    const parsed = parseNativeIpPurityOutput(raw, 1700000000000);
    expect(parsed.status).toBe("updated");
    const v4 = parsed.record?.v4;
    const scamDb = v4?.databases.find((d) => d.id === "scamalytics");
    const ipinfoDb = v4?.databases.find((d) => d.id === "ipinfo");
    const ipapiDb = v4?.databases.find((d) => d.id === "ipapi");

    expect(scamDb?.usageType).toBe("business");
    expect(scamDb?.countryCode).toBe("HK");
    expect(ipinfoDb?.usageType).toBe("hosting");
    expect(ipinfoDb?.companyType).toBe("business");
    expect(ipinfoDb?.countryCode).toBe("HK");
    expect(ipapiDb?.usageType).toBe("hosting");
    expect(ipapiDb?.riskLabel).toBe("正常");
    expect(ipapiDb?.countryCode).toBe("HK");
  });

  it("解析 V4_DNSBL / V6_DNSBL 实时黑名单输出并纳入扣分与来源列表", () => {
    const raw = [
      `${NATIVE_IP_PURITY_PREFIX}V4_SCAM:{"score":0,"risk":"low","blacklisted":false,"vpn":false,"tor":false,"proxy":false,"bot":false,"datacenter":true,"lists":""}`,
      `${NATIVE_IP_PURITY_PREFIX}V4_IPINFO:{"ip":"198.51.100.9","country":"US","city":"Dallas","org":"AS12345 Example IDC","hostname":"host.example.com"}`,
      `${NATIVE_IP_PURITY_PREFIX}V4_DNSBL:{"checked":12,"hits":"Spamhaus,SpamCop"}`,
      `${NATIVE_IP_PURITY_PREFIX}V6_IPAPI:{"ip":"2001:db8::9","is_datacenter":false,"company":{"type":"isp"},"asn":{"country":"US","type":"isp"},"location":{"country_code":"US"}}`,
      `${NATIVE_IP_PURITY_PREFIX}V6_DNSBL:{"checked":5,"hits":""}`,
      `${NATIVE_IP_PURITY_PREFIX}DONE`,
    ].join("\n");

    const parsed = parseNativeIpPurityOutput(raw, 1700000000000);
    expect(parsed.status).toBe("updated");
    const v4 = parsed.record?.v4;
    const v6 = parsed.record?.v6;

    // 100 - 15(机房，有 rDNS 不扣无 rDNS) - 24(2 家黑名单) = 61
    expect(v4?.score).toBe(61);
    expect(v4?.dnsblChecked).toBe(12);
    expect(v4?.dnsblHits).toEqual(["Spamhaus", "SpamCop"]);
    expect(v4?.signals.abuser).toBe(true);
    expect(v4?.sources).toContain("DNSBL");

    expect(v6?.score).toBe(100);
    expect(v6?.dnsblChecked).toBe(5);
    expect(v6?.dnsblHits).toBeUndefined();
    expect(v6?.sources).toContain("DNSBL");
  });

  it("在无 curl / 无公网 IP / ipwho.is 兜底时返回准确状态", () => {
    expect(parseNativeIpPurityOutput(`${NATIVE_IP_PURITY_PREFIX}NO_CURL`).status).toBe("no-curl");
    expect(parseNativeIpPurityOutput(`${NATIVE_IP_PURITY_PREFIX}NO_IP`).status).toBe("no-ip");

    const fallback = parseNativeIpPurityOutput(
      `${NATIVE_IP_PURITY_PREFIX}V4_IPWHO:{"success":true,"country_code":"US","city":"Los Angeles","connection":{"asn":13335,"org":"Cloudflare"}}`,
    );
    expect(fallback.status).toBe("updated");
    expect(fallback.record?.v4?.sources).toEqual(["ipwho.is"]);
    expect(fallback.record?.v4?.asn).toBe("AS13335");
  });
});
