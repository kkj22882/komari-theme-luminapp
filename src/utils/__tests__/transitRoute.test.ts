import { describe, expect, it } from "vitest";
import {
  formatTransitRouteTitle,
  isTransitRouteTag,
  parseTransitRoute,
  pickTransitRoute,
} from "@/utils/transitRoute";

const NOW = 1_700_000_000_000;

describe("parseTransitRoute", () => {
  it("parses all three carriers and keeps CT/CU/CM order", () => {
    const route = parseTransitRoute(
      "边缘;transit-route:cm=58453,cu=10099.4837,ct=4809.4837@1700000000",
      NOW,
    );

    expect(route).not.toBeNull();
    expect(route?.entries.map((entry) => entry.carrier)).toEqual(["CT", "CU", "CM"]);
    expect(route?.entries.map((entry) => entry.routeText)).toEqual([
      "4809→4837",
      "10099→4837",
      "CMI",
    ]);
    expect(route?.entries[0].asns).toEqual(["AS4809", "AS4837"]);
    expect(route?.measuredAt).toBe(1_700_000_000_000);
    expect(route?.freshness).toBe("fresh");
  });

  it("uses the ASN short name for a single hop and the raw ASN when unknown", () => {
    const route = parseTransitRoute("transit-route:ct=4134,cm=64500", NOW);
    expect(route?.entries.map((entry) => entry.routeText)).toEqual(["163", "AS64500"]);
  });

  it("marks missing timestamps as unknown and old data as delayed or stale", () => {
    expect(parseTransitRoute("transit-route:ct=4809", NOW)?.freshness).toBe("unknown");
    expect(
      parseTransitRoute("transit-route:ct=4809@1699950000", NOW)?.freshness,
    ).toBe("fresh");
    expect(
      parseTransitRoute("transit-route:ct=4809@1699830000", NOW)?.freshness,
    ).toBe("delayed");
    expect(
      parseTransitRoute("transit-route:ct=4809@1699000000", NOW)?.freshness,
    ).toBe("stale");
  });

  it("returns null when the tag is missing, malformed or has no carrier", () => {
    expect(parseTransitRoute("", NOW)).toBeNull();
    expect(parseTransitRoute("边缘, 高带宽", NOW)).toBeNull();
    expect(parseTransitRoute("transit-route:", NOW)).toBeNull();
    expect(parseTransitRoute("transit-route:xx=4809", NOW)).toBeNull();
    expect(parseTransitRoute("transit-route:ct=abc", NOW)?.entries[0].mainLine).toBe(
      "未识别",
    );
  });

  it("keeps a carrier entry when the tag has an empty value", () => {
    const route = parseTransitRoute("transit-route:ct=4134,cu=,cm=58453", NOW);
    expect(route?.entries.map((entry) => entry.carrier)).toEqual(["CT", "CU", "CM"]);
    expect(route?.entries[1].mainLine).toBe("未识别");
    expect(route?.entries[1].asns).toEqual([]);
    expect(route?.entries[1].grade).toBeNull();

    // 完全没写 cu 时仍然只有两家，不能凭空补一行。
    const missing = parseTransitRoute("transit-route:ct=4134,cm=58453", NOW);
    expect(missing?.entries.map((entry) => entry.carrier)).toEqual(["CT", "CM"]);
  });

  it("dedupes repeated carriers and ignores malformed ASN segments", () => {
    const route = parseTransitRoute("transit-route:ct=4809,ct=9929,xx=abc", NOW);
    expect(route?.entries).toHaveLength(1);
    expect(route?.entries[0].carrier).toBe("CT");
    expect(route?.entries[0].routeText).toBe("CN2");
  });

  it("matches the tag prefix case-insensitively", () => {
    expect(isTransitRouteTag("Transit-Route:ct=4809")).toBe(true);
    expect(isTransitRouteTag("transit-route:")).toBe(true);
    expect(isTransitRouteTag("电信回程")).toBe(false);
  });
});

describe("route grading", () => {
  it("grades telecom CN2 routes like the Transit theme", () => {
    const mixed = parseTransitRoute("transit-route:ct=4809.4837", NOW);
    expect(mixed?.entries[0].grade).toBe("优质线路");
    expect(mixed?.entries[0].gradeLabel).toBe("电信CN2混合");

    const gia = parseTransitRoute("transit-route:ct=4809.4809.4837", NOW);
    expect(gia?.entries[0].grade).toBe("精品线路");
    expect(gia?.entries[0].gradeLabel).toBe("电信CN2GIA");

    const cn2gt = parseTransitRoute("transit-route:ct=4134.4809.4809", NOW);
    expect(cn2gt?.entries[0].grade).toBe("优质线路");
    expect(cn2gt?.entries[0].gradeLabel).toBe("电信CN2GT");

    const ctgnet = parseTransitRoute("transit-route:ct=23764", NOW);
    expect(ctgnet?.entries[0].grade).toBe("精品线路");
    expect(ctgnet?.entries[0].gradeLabel).toBe("电信CTGNET");

    const c163 = parseTransitRoute("transit-route:ct=4134.4134", NOW);
    expect(c163?.entries[0].grade).toBe("普通线路");
    expect(c163?.entries[0].gradeLabel).toBe("电信163");
  });

  it("grades unicom and mobile routes like the Transit theme", () => {
    expect(parseTransitRoute("transit-route:cu=9929", NOW)?.entries[0].grade).toBe("精品线路");
    expect(parseTransitRoute("transit-route:cu=10099.4837", NOW)?.entries[0].grade).toBe(
      "优质线路",
    );
    expect(parseTransitRoute("transit-route:cu=4837.4837", NOW)?.entries[0].grade).toBe(
      "普通线路",
    );

    expect(parseTransitRoute("transit-route:cm=58807", NOW)?.entries[0].grade).toBe("精品线路");
    expect(parseTransitRoute("transit-route:cm=58453", NOW)?.entries[0].grade).toBe("普通线路");
    expect(parseTransitRoute("transit-route:cm=9808", NOW)?.entries[0].grade).toBe("普通线路");
  });

  it("leaves the grade empty when no known backbone ASN is present", () => {
    const route = parseTransitRoute("transit-route:ct=64500", NOW);
    expect(route?.entries[0].grade).toBeNull();
    expect(route?.entries[0].gradeLabel).toBe("未见电信骨干");
  });
});

describe("formatTransitRouteTitle", () => {
  it("lists ASN names, measuring time and freshness warning", () => {
    const route = parseTransitRoute("transit-route:cu=10099.4837@1699000000", NOW);
    expect(route).not.toBeNull();
    const title = formatTransitRouteTitle(
      route!.entries[0],
      route!,
      (timeMs) => `T${timeMs}`,
    );
    expect(title).toContain("联通回程：联通 CUG → 联通 4837");
    expect(title).toContain("线路分级：优质线路（联通CUG）");
    expect(title).toContain("采集于 T1699000000000");
    expect(title).toContain("超过 7 天");
  });
});

describe("main line label", () => {
  it("uses the classification short name and falls back to the ASN chain", () => {
    expect(parseTransitRoute("transit-route:ct=4134.4134", NOW)?.entries[0].mainLine).toBe(
      "163",
    );
    expect(
      parseTransitRoute("transit-route:cu=10099.4837", NOW)?.entries[0].mainLine,
    ).toBe("CUG");
    expect(parseTransitRoute("transit-route:cm=58453", NOW)?.entries[0].mainLine).toBe("CMI");
    expect(
      parseTransitRoute("transit-route:ct=4809.4809.4837", NOW)?.entries[0].mainLine,
    ).toBe("CN2GIA");
    expect(parseTransitRoute("transit-route:ct=64500", NOW)?.entries[0].mainLine).toBe(
      "AS64500",
    );
  });

  it("recognizes a cross-carrier backbone as a real line (三网 CN2GIA / 9929 / 4837 / CMIN2)", () => {
    // 联通目标整条回程走电信 CN2GIA：这是「三网 CN2GIA」，不是「未见联通骨干」。
    const unicomViaCn2 = parseTransitRoute(
      "transit-route:cu=4809.4809.4837",
      NOW,
    )?.entries[0];
    expect(unicomViaCn2?.carrier).toBe("CU");
    expect(unicomViaCn2?.carrierLabel).toBe("联通");
    expect(unicomViaCn2?.grade).toBe("精品线路");
    expect(unicomViaCn2?.gradeLabel).toBe("电信CN2GIA");
    expect(unicomViaCn2?.mainLine).toBe("CN2GIA");

    // 三网 9929：电信槽位走联通的 9929。
    const telecomVia9929 = parseTransitRoute("transit-route:ct=9929", NOW)?.entries[0];
    expect(telecomVia9929?.grade).toBe("精品线路");
    expect(telecomVia9929?.gradeLabel).toBe("联通9929");
    expect(telecomVia9929?.mainLine).toBe("9929");

    // 三网 4837：移动槽位走联通 4837。
    const mobileVia4837 = parseTransitRoute(
      "transit-route:cm=4837.4837",
      NOW,
    )?.entries[0];
    expect(mobileVia4837?.grade).toBe("普通线路");
    expect(mobileVia4837?.gradeLabel).toBe("联通4837");
    expect(mobileVia4837?.mainLine).toBe("4837");

    // 三网 CMIN2：电信槽位走移动 CMIN2。
    const telecomViaCmin2 = parseTransitRoute(
      "transit-route:ct=58807",
      NOW,
    )?.entries[0];
    expect(telecomViaCmin2?.grade).toBe("精品线路");
    expect(telecomViaCmin2?.gradeLabel).toBe("移动CMIN2");
    expect(telecomViaCmin2?.mainLine).toBe("CMIN2");
  });

  it("collapses a repeated cross-carrier chain into one line name", () => {
    const entry = parseTransitRoute("transit-route:cu=23764.23764.4134", NOW)?.entries[0];
    expect(entry?.carrier).toBe("CU");
    expect(entry?.gradeLabel).toBe("电信CTGNET");
    expect(entry?.mainLine).toBe("CTGNET");
  });

  it("keeps a destination-only ASN instead of claiming a missing backbone", () => {
    const entry = parseTransitRoute("transit-route:cu=4837", NOW)?.entries[0];
    expect(entry?.grade).toBeNull();
    expect(entry?.gradeLabel).toBe("仅见联通目的网");
    expect(entry?.mainLine).toBe("4837");
  });
});

describe("pickTransitRoute", () => {
  it("prefers the newer stored result over the node tag", () => {
    const stored = "transit-route:ct=4809.4809.4837@1700000000";
    const node = "transit-route:ct=4134.4134@1699000000";
    const picked = pickTransitRoute(node, stored, NOW);
    expect(picked?.entries[0].gradeLabel).toBe("电信CN2GIA");
    expect(picked?.measuredAt).toBe(1_700_000_000_000);
  });

  it("keeps the newer node tag and falls back when one side is missing", () => {
    const fresh = "transit-route:ct=4809.4809.4837@1700000000";
    const stale = "transit-route:ct=4134.4134@1699000000";
    expect(pickTransitRoute(fresh, stale, NOW)?.entries[0].gradeLabel).toBe("电信CN2GIA");
    expect(pickTransitRoute(null, stale, NOW)?.measuredAt).toBe(1_699_000_000_000);
    expect(pickTransitRoute(stale, null, NOW)?.measuredAt).toBe(1_699_000_000_000);
    expect(pickTransitRoute(null, null, NOW)).toBeNull();
  });

  it("prefers the stored result when neither side has a timestamp", () => {
    const picked = pickTransitRoute("transit-route:ct=4134.4134", "transit-route:ct=4809.4809", NOW);
    expect(picked?.entries[0].gradeLabel).toBe("电信CN2GIA");
  });
});
