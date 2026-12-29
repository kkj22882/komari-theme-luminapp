import { useId, useMemo, useState } from "react";
import { clsx } from "clsx";
import { ROUTE_PROBE_CITY_LABELS } from "@/utils/routeProbeResults";
import { RouteDetailContent } from "./RouteDetailPanel";
import {
  ROUTE_PROBE_CITIES,
  type RouteProbeCityResults,
  type RouteProbeCitySetting,
} from "@/utils/themeSettings";
import {
  formatTransitRouteTitle,
  parseTransitRoute,
  pickTransitRoute,
  type TransitGrade,
} from "@/utils/transitRoute";
import {
  formatOutboundRouteTitle,
  type OutboundRouteEntry,
} from "@/utils/outboundRoute";

const MEASURED_AT_FORMATTER = new Intl.DateTimeFormat("zh-CN", {
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/** 徽标里只放一个字的运营商标记，全称放在 title 里。 */
const CARRIER_SHORT: Record<string, string> = {
  CT: "电",
  CU: "联",
  CM: "移",
};

export interface CardRouteCitySelection {
  baseCity: RouteProbeCitySetting;
  city: RouteProbeCitySetting;
}

/** 提取该节点在北/上/广中实际有合法回程数据的城市，按固定顺序排列。 */
export function getAvailableRouteCities(
  cityResults?: RouteProbeCityResults,
): RouteProbeCitySetting[] {
  if (!cityResults) return [];
  return ROUTE_PROBE_CITIES.filter((city) => {
    const raw = cityResults[city];
    return Boolean(raw && parseTransitRoute(raw));
  });
}

/**
 * 计算单张卡片当前展示的城市：
 * - 单卡点击后的选择在全局城市不变时保持独立；
 * - 顶部全局切换城市后，单卡随之同步；
 * - 当前节点缺少全局城市数据时，回落到该节点首个可用城市。
 */
export function resolveCardRouteCity(
  available: readonly RouteProbeCitySetting[],
  defaultCity: RouteProbeCitySetting,
  selection: CardRouteCitySelection | null,
): RouteProbeCitySetting {
  if (
    selection &&
    selection.baseCity === defaultCity &&
    available.includes(selection.city)
  ) {
    return selection.city;
  }
  if (available.includes(defaultCity)) return defaultCity;
  return available[0] ?? defaultCity;
}

function gradeKey(grade: TransitGrade | null): "premium" | "quality" | "normal" | "unknown" {
  if (grade === "精品线路") return "premium";
  if (grade === "优质线路") return "quality";
  if (grade === "普通线路") return "normal";
  return "unknown";
}

/**
 * 三网回程线路徽标：三个运营商各显示一条「主要线路」（163 / CN2GIA / CMI / 10099→4837…）。
 * 当节点存在多个探测城市数据时，在回程徽标最前面提供「北 / 上 / 广」独立切换按钮。
 *
 * 没有任何回程数据的节点也保留一个等高的空行，和同排有数据的卡片对齐。
 */
export function RouteBadges({
  tags,
  cityResults,
  outboundEntries,
  defaultCity = "beijing",
  compact = false,
  className,
}: {
  tags?: string | null;
  /** 主题设置里按探测城市保存的结果（新结果优先于节点标签）。 */
  cityResults?: RouteProbeCityResults;
  /** 去程路由条目（由管理员配置的某台或多台大陆 VPS 探测得到）。 */
  outboundEntries?: readonly OutboundRouteEntry[];
  /** 全局选中的默认探测城市。 */
  defaultCity?: RouteProbeCitySetting;
  compact?: boolean;
  className?: string;
}) {
  const [localSelection, setLocalSelection] = useState<CardRouteCitySelection | null>(null);
  const [direction, setDirection] = useState<"in" | "out">("in");
  const [detailsOpen, setDetailsOpen] = useState(false);
  const detailsId = useId();
  const availableCities = useMemo(
    () => getAvailableRouteCities(cityResults),
    [cityResults],
  );
  const activeCity = resolveCardRouteCity(availableCities, defaultCity, localSelection);
  const storedTag = cityResults?.[activeCity];
  const route = useMemo(() => pickTransitRoute(tags, storedTag), [tags, storedTag]);
  const hasInbound = Boolean(route);
  const hasOutbound = Boolean(outboundEntries && outboundEntries.length > 0);
  const activeDirection: "in" | "out" =
    hasInbound && hasOutbound ? direction : hasInbound ? "in" : "out";
  const toggleDetails = () => setDetailsOpen((open) => !open);

  if (!hasInbound && !hasOutbound) {
    return (
      <div
        className={clsx("route-badges", "is-empty", compact && "is-compact", className)}
        aria-hidden
      />
    );
  }

  const inboundSummary = route
    ? `回程：${route.entries
        .map(
          (entry) =>
            `${entry.carrierLabel} ${entry.mainLine}${entry.grade ? `（${entry.grade}）` : ""}`,
        )
        .join("；")}`
    : "";
  const outboundSummary =
    hasOutbound && outboundEntries
      ? `去程：${outboundEntries
          .map(
            (entry) =>
              `${entry.sourceLabel}→${entry.mainLine}${entry.rttMs != null ? `(${Math.round(entry.rttMs)}ms)` : ""}`,
          )
          .join("；")}`
      : "";
  const rowTitle = [inboundSummary, outboundSummary].filter(Boolean).join("\n");

  // 保留两枚完整的源名 / 线路 / RTT；三枚带延迟的徽标在窄卡片里会挤到
  // 主线路完全省略，剩下的条目由显式的 +N 按钮进入明细。
  const visibleOutbound = outboundEntries ? outboundEntries.slice(0, 2) : [];

  return (
    <>
    <div
      className={clsx("route-badges", compact && "is-compact", className)}
      aria-label={activeDirection === "out" ? "去程路由线路" : "三网回程线路"}
      data-direction={activeDirection}
      title={rowTitle}
    >
      {hasInbound && hasOutbound && (
        <div
          className="route-city-switch route-dir-switch"
          role="group"
          aria-label="切换回程与去程线路"
        >
          <button
            type="button"
            data-active={activeDirection === "in" ? "true" : "false"}
            aria-pressed={activeDirection === "in"}
            title="查看三网回程线路"
            onClick={(event) => {
              event.stopPropagation();
              setDirection("in");
            }}
          >
            回
          </button>
          <button
            type="button"
            data-active={activeDirection === "out" ? "true" : "false"}
            aria-pressed={activeDirection === "out"}
            title="查看大陆探测源到本节点的去程线路"
            onClick={(event) => {
              event.stopPropagation();
              setDirection("out");
            }}
          >
            去
          </button>
        </div>
      )}

      {activeDirection === "in" && route ? (
        <>
          {availableCities.length >= 2 && (
            <div
              className="route-city-switch"
              role="group"
              aria-label="切换回程探测城市"
            >
              {availableCities.map((city) => {
                const active = activeCity === city;
                return (
                  <button
                    key={city}
                    type="button"
                    data-active={active ? "true" : "false"}
                    aria-pressed={active}
                    title={`查看${ROUTE_PROBE_CITY_LABELS[city].full}探测的回程线路`}
                    onClick={(event) => {
                      event.stopPropagation();
                      setLocalSelection({ baseCity: defaultCity, city });
                    }}
                  >
                    {ROUTE_PROBE_CITY_LABELS[city].short}
                  </button>
                );
              })}
            </div>
          )}
          {route.entries.map((entry) => (
            <button
              key={entry.carrier}
              type="button"
              className="route-badge"
              data-carrier={entry.carrier}
              data-grade={gradeKey(entry.grade)}
              data-freshness={route.freshness}
              aria-label={`${entry.carrierLabel}回程 ${entry.mainLine}，查看详情`}
              aria-expanded={detailsOpen}
              aria-controls={detailsOpen ? detailsId : undefined}
              title={formatTransitRouteTitle(entry, route, (timeMs) =>
                MEASURED_AT_FORMATTER.format(timeMs),
              )}
              onClick={(event) => {
                event.stopPropagation();
                toggleDetails();
              }}
            >
              <span className="route-badge-carrier" aria-hidden>
                {CARRIER_SHORT[entry.carrier] ?? entry.carrierLabel}
              </span>
              <span className="route-badge-main">{entry.mainLine}</span>
            </button>
          ))}
        </>
      ) : (
        visibleOutbound.map((entry) => (
          <button
            key={entry.sourceUuid}
            type="button"
            className="route-badge is-outbound"
            data-carrier={entry.carrier}
            data-grade={gradeKey(entry.grade)}
            data-freshness={entry.freshness}
            aria-label={`${entry.sourceLabel}去程 ${entry.mainLine}${entry.rttMs !== null ? `，延迟 ${Math.round(entry.rttMs)} 毫秒` : ""}，查看详情`}
            aria-expanded={detailsOpen}
            aria-controls={detailsOpen ? detailsId : undefined}
            title={formatOutboundRouteTitle(entry, (timeMs) =>
              MEASURED_AT_FORMATTER.format(timeMs),
            )}
            onClick={(event) => {
              event.stopPropagation();
              toggleDetails();
            }}
          >
            <span className="route-badge-carrier route-badge-source" aria-hidden>
              <span className="route-badge-source-text">{entry.sourceLabel}</span>
            </span>
            <span className="route-badge-main">{entry.mainLine}</span>
            {entry.rttMs !== null && (
              <span className="route-badge-rtt">{`${Math.round(entry.rttMs)}ms`}</span>
            )}
          </button>
        ))
      )}
      {activeDirection === "out" &&
        outboundEntries &&
        outboundEntries.length > visibleOutbound.length && (
          <button
            type="button"
            className="route-badge-more"
            aria-label={`还有 ${outboundEntries.length - visibleOutbound.length} 条去程线路，查看全部`}
            aria-expanded={detailsOpen}
            aria-controls={detailsOpen ? detailsId : undefined}
            title={`还有 ${outboundEntries.length - visibleOutbound.length} 条去程线路，点击查看全部`}
            onClick={(event) => {
              event.stopPropagation();
              toggleDetails();
            }}
          >
            {`+${outboundEntries.length - visibleOutbound.length}`}
          </button>
        )}
    </div>
    {detailsOpen && activeDirection === "in" && route && (
      <RouteDetailContent
        id={detailsId}
        direction="in"
        city={activeCity}
        route={route}
        now={Date.now()}
        formatTime={(timeMs) => MEASURED_AT_FORMATTER.format(timeMs)}
      />
    )}
    {detailsOpen &&
      activeDirection === "out" &&
      outboundEntries &&
      outboundEntries.length > 0 && (
        <RouteDetailContent
          id={detailsId}
          direction="out"
          entries={outboundEntries}
          now={Date.now()}
          formatTime={(timeMs) => MEASURED_AT_FORMATTER.format(timeMs)}
        />
      )}
    </>
  );
}
