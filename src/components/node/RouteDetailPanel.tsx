import { ROUTE_PROBE_CITY_LABELS } from "@/utils/routeProbeResults";
import {
  formatRouteAge,
  getRouteFreshnessHint,
  getRouteFreshnessLabel,
} from "@/utils/routeFreshness";
import type { OutboundRouteEntry } from "@/utils/outboundRoute";
import type { RouteProbeCitySetting } from "@/utils/themeSettings";
import type { TransitRouteInfo } from "@/utils/transitRoute";

type TimeFormatter = (timeMs: number) => string;

type RouteDetailContentProps =
  | {
      id?: string;
      direction: "in";
      city: RouteProbeCitySetting;
      route: TransitRouteInfo;
      formatTime: TimeFormatter;
      now?: number;
    }
  | {
      id?: string;
      direction: "out";
      entries: readonly OutboundRouteEntry[];
      formatTime: TimeFormatter;
      now?: number;
    };

/**
 * 回 / 去程的完整线路明细。卡片一行放不下的 ASN 链路、分级依据、延迟和
 * 探测时效都在这里展开，触屏和键盘用户无需依赖悬浮 title。
 */
export function RouteDetailContent(props: RouteDetailContentProps) {
  if (props.direction === "in") {
    const { id, city, route, formatTime, now = Date.now() } = props;
    const cityName = ROUTE_PROBE_CITY_LABELS[city].full;
    return (
      <section
        id={id}
        className="route-detail-panel"
        data-direction="in"
        role="region"
        aria-label={`${cityName}回程详情`}
      >
        <div className="route-detail-head">
          <span className="route-detail-heading">{`${cityName} · 回程详情`}</span>
          <span className="route-detail-freshness" data-freshness={route.freshness}>
            {getRouteFreshnessLabel(route.freshness)}
          </span>
        </div>
        <div className="route-detail-meta">
          <span>
            {route.measuredAt !== null
              ? `采集于 ${formatTime(route.measuredAt)}`
              : "采集时间未知"}
          </span>
          {route.measuredAt !== null && <span>{formatRouteAge(route.measuredAt, now)}</span>}
        </div>
        <p className="route-detail-hint">{getRouteFreshnessHint(route.freshness)}</p>
        <div className="route-detail-list">
          {route.entries.map((entry) => (
            <div
              key={entry.carrier}
              className="route-detail-item"
              data-carrier={entry.carrier}
            >
              <div className="route-detail-title">
                <span className="route-detail-name">
                  {`${entry.carrierLabel} · ${entry.mainLine}`}
                </span>
                <span className="route-detail-grade">{entry.grade ?? "未判定"}</span>
              </div>
              <div className="route-detail-route">
                <span>
                  {entry.asnLabels.length > 0
                    ? entry.asnLabels.join(" → ")
                    : "未识别到骨干网跳点"}
                </span>
                <span className="route-detail-class">{entry.gradeLabel}</span>
              </div>
            </div>
          ))}
        </div>
      </section>
    );
  }

  const { id, entries, formatTime, now = Date.now() } = props;
  return (
    <section
      id={id}
      className="route-detail-panel"
      data-direction="out"
      role="region"
      aria-label="去程详情"
    >
      <div className="route-detail-head">
        <span className="route-detail-heading">{`去程详情 · ${entries.length} 个探测源`}</span>
        <span className="route-detail-count">探测源 → 本节点</span>
      </div>
      <p className="route-detail-hint">
        按探测源分别列出去程链路与延迟，每个源的时效单独标注。
      </p>
      <div className="route-detail-list">
        {entries.map((entry) => (
          <div
            key={entry.sourceUuid}
            className="route-detail-item"
            data-carrier={entry.carrier}
            data-freshness={entry.freshness}
          >
            <div className="route-detail-title">
              <span className="route-detail-name">{`${entry.sourceLabel} → 本节点`}</span>
              <span className="route-detail-freshness" data-freshness={entry.freshness}>
                {getRouteFreshnessLabel(entry.freshness)}
              </span>
            </div>
            <div className="route-detail-metrics">
              <span className="route-detail-main">{entry.mainLine}</span>
              <span className="route-detail-grade">{entry.grade ?? "未判定"}</span>
              {entry.rttMs !== null && (
                <span className="route-detail-rtt">{`${entry.rttMs.toFixed(1)} ms`}</span>
              )}
            </div>
            <div className="route-detail-route">
              <span>
                {entry.asnLabels.length > 0
                  ? entry.asnLabels.join(" → ")
                  : "未识别到骨干网跳点"}
              </span>
              <span className="route-detail-class">{entry.gradeLabel}</span>
            </div>
            <div className="route-detail-meta">
              <span>
                {entry.measuredAt !== null
                  ? `检测于 ${formatTime(entry.measuredAt)}`
                  : "检测时间未知"}
              </span>
              {entry.measuredAt !== null && <span>{formatRouteAge(entry.measuredAt, now)}</span>}
              {entry.tool && <span>{`工具 ${entry.tool}`}</span>}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
