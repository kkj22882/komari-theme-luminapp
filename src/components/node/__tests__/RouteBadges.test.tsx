import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  getAvailableRouteCities,
  resolveCardRouteCity,
  RouteBadges,
} from "@/components/node/RouteBadges";
import { RouteDetailContent } from "@/components/node/RouteDetailPanel";
import { parseOutboundRouteTag } from "@/utils/outboundRoute";
import { parseTransitRoute } from "@/utils/transitRoute";

const MULTI_CITY_RESULTS = {
  beijing: "transit-route:ct=4809.4809,cu=9929,cm=58807@1700000000",
  shanghai: "transit-route:ct=4134.4134,cu=4837,cm=58453@1700000000",
  guangzhou: "transit-route:ct=23764,cu=10099.4837,cm=9808@1700000000",
};

const NOW = 1_700_000_000_000;
const DAY = 24 * 60 * 60 * 1000;

function makeOutbound(now = NOW) {
  return [
    ["sh-bgp", "沪BGP", "CUSTOM", "4809.4809", "38.4"],
    ["gd-cm", "广移", "CM", "58807.58807", "52.5"],
    ["bj-ct", "京电", "CT", "4809.4809", "29.0"],
    ["cd-cu", "蓉联", "CU", "9929.9929", "45.0"],
  ].map(([uuid, label, carrier, asns, rtt]) =>
    parseOutboundRouteTag(
      `outbound-route:asns=${asns};rtt=${rtt};tool=traceroute@1700000000`,
      { uuid, label, carrier: carrier as "CUSTOM" | "CM" | "CT" | "CU" },
      now,
    )!,
  );
}

describe("RouteBadges card city switcher", () => {
  it("lists only cities with valid transit-route data in Beijing/Shanghai/Guangzhou order", () => {
    expect(getAvailableRouteCities(MULTI_CITY_RESULTS)).toEqual([
      "beijing",
      "shanghai",
      "guangzhou",
    ]);
    expect(
      getAvailableRouteCities({
        beijing: "invalid-tag",
        guangzhou: MULTI_CITY_RESULTS.guangzhou,
        shanghai: MULTI_CITY_RESULTS.shanghai,
      }),
    ).toEqual(["shanghai", "guangzhou"]);
    expect(getAvailableRouteCities(undefined)).toEqual([]);
  });

  it("keeps per-card city override independent until global city changes", () => {
    const available = ["beijing", "shanghai", "guangzhou"] as const;

    expect(resolveCardRouteCity([...available], "beijing", null)).toBe("beijing");
    expect(
      resolveCardRouteCity([...available], "beijing", {
        baseCity: "beijing",
        city: "guangzhou",
      }),
    ).toBe("guangzhou");
    // 全局切换为上海后，卡片同步跟随全局而不是停在旧的单卡选择。
    expect(
      resolveCardRouteCity([...available], "shanghai", {
        baseCity: "beijing",
        city: "guangzhou",
      }),
    ).toBe("shanghai");
    // 当前节点缺失全局城市数据时，自动回落到首个可用城市。
    expect(resolveCardRouteCity(["shanghai", "guangzhou"], "beijing", null)).toBe(
      "shanghai",
    );
  });

  it("renders 北/上/广 buttons before the route badges when multiple cities are available", () => {
    const html = renderToStaticMarkup(
      <RouteBadges cityResults={MULTI_CITY_RESULTS} defaultCity="shanghai" />,
    );

    const switchIdx = html.indexOf("route-city-switch");
    const firstBadgeIdx = html.indexOf("route-badge\"");
    expect(switchIdx).toBeGreaterThan(-1);
    expect(firstBadgeIdx).toBeGreaterThan(switchIdx);
    expect(html).toContain(">北</button>");
    expect(html).toContain(">上</button>");
    expect(html).toContain(">广</button>");
    expect(html).toContain('data-active="true" aria-pressed="true" title="查看上海探测的回程线路">上</button>');
    // 展示的是上海对应的线路（163 / 4837 / CMI），而非北京的 CN2GIA。
    expect(html).toContain("163");
    expect(html).not.toContain("CN2GIA");
  });

  it("hides the city switcher when fewer than two cities have probe results", () => {
    const singleCityHtml = renderToStaticMarkup(
      <RouteBadges
        cityResults={{ beijing: MULTI_CITY_RESULTS.beijing }}
        defaultCity="beijing"
      />,
    );
    expect(singleCityHtml).not.toContain("route-city-switch");
    expect(singleCityHtml).toContain("CN2GIA");

    const tagOnlyHtml = renderToStaticMarkup(
      <RouteBadges tags={MULTI_CITY_RESULTS.beijing} defaultCity="beijing" />,
    );
    expect(tagOnlyHtml).not.toContain("route-city-switch");
    expect(tagOnlyHtml).toContain("CN2GIA");
  });

  it("keeps compact class and switcher intact for compact/mini cards", () => {
    const html = renderToStaticMarkup(
      <RouteBadges cityResults={MULTI_CITY_RESULTS} defaultCity="beijing" compact />,
    );
    expect(html).toContain("route-badges is-compact");
    expect(html).toContain("route-city-switch");
  });

  it("shows outbound latency and a source label wider than one character without hiding the direction", () => {
    const html = renderToStaticMarkup(
      <RouteBadges outboundEntries={[makeOutbound()[0]!]} defaultCity="beijing" />,
    );

    expect(html).toContain('data-direction="out"');
    expect(html).toContain('class="route-badge is-outbound"');
    expect(html).toContain(">沪BGP</span>");
    expect(html).toContain('class="route-badge-rtt">38ms</span>');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain("route-detail-panel");
  });

  it("keeps the inbound default and caps outbound chips with an explicit overflow button", () => {
    const inboundHtml = renderToStaticMarkup(
      <RouteBadges
        cityResults={{ beijing: MULTI_CITY_RESULTS.beijing }}
        outboundEntries={makeOutbound()}
        defaultCity="beijing"
      />,
    );
    expect(inboundHtml).toContain('data-direction="in"');
    expect(inboundHtml).toContain("route-dir-switch");
    expect(inboundHtml).not.toContain('class="route-badge is-outbound"');

    const outboundHtml = renderToStaticMarkup(
      <RouteBadges outboundEntries={makeOutbound()} defaultCity="beijing" />,
    );
    expect((outboundHtml.match(/class="route-badge is-outbound"/g) ?? []).length).toBe(2);
    expect(outboundHtml).toContain('class="route-badge-more"');
    expect(outboundHtml).toContain(">+2</button>");
    expect(outboundHtml).toContain("还有 2 条去程线路");
  });

  it("provides a touch-accessible inbound detail view with full chain and staleness state", () => {
    const route = parseTransitRoute(MULTI_CITY_RESULTS.beijing, NOW + 8 * DAY)!;
    const html = renderToStaticMarkup(
      <RouteDetailContent
        id="route-details-test"
        direction="in"
        city="beijing"
        route={route}
        now={NOW + 8 * DAY}
        formatTime={() => "12-11 12:00"}
      />,
    );

    expect(html).toContain('id="route-details-test"');
    expect(html).toContain('role="region"');
    expect(html).toContain('aria-label="北京回程详情"');
    expect(html).toContain("北京 · 回程详情");
    expect(html).toContain('data-freshness="stale"');
    expect(html).toContain(">超过 7 天</span>");
    expect(html).toContain("8 天前");
    expect(html).toContain("采集于 12-11 12:00");
    expect(html).toContain("电信 CN2");
    expect(html).toContain("电信CN2GIA");
    expect(html).toContain("重新检测");
  });

  it("lists every outbound source in the detail view with latency, tool and per-source freshness", () => {
    const html = renderToStaticMarkup(
      <RouteDetailContent
        id="route-details-test"
        direction="out"
        entries={makeOutbound(NOW + 2 * DAY)}
        now={NOW + 2 * DAY}
        formatTime={() => "11-15 06:13"}
      />,
    );

    expect(html).toContain('aria-label="去程详情"');
    expect(html).toContain("去程详情 · 4 个探测源");
    expect(html).toContain("蓉联 → 本节点");
    expect(html).toContain("沪BGP → 本节点");
    expect(html).toContain("38.4 ms");
    expect(html).toContain("检测于 11-15 06:13");
    expect(html).toContain("工具 traceroute");
    expect(
      (html.match(/class="route-detail-item"[^>]*data-freshness="delayed"/g) ?? []).length,
    ).toBe(4);
  });
});
