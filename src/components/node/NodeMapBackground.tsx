import { memo, useMemo, useState, type CSSProperties } from "react";
import worldMap from "@/assets/world-map.json";
import { Flag } from "@/components/ui/Flag";
import { useNodeMeta, useNodeMetrics } from "@/hooks/useNode";
import { formatByteRate } from "@/utils/format";
import { getCountryCodeFromRegion } from "@/utils/geo";
import { speedRateColor } from "@/utils/metricTone";
import { NodeMapMeteors } from "./NodeMapMeteors";

const coordinates: Record<string, number[]> = worldMap.points;
const regionNames = new Intl.DisplayNames(["zh-Hans"], { type: "region" });
const POPOVER_NODE_LIMIT = 6;

export interface MapNodeSummary {
  uuid: string;
  region: string;
  online: boolean | null;
  netUp?: number;
  netDown?: number;
}

interface RegionBucket {
  code: string;
  total: number;
  online: number;
  offline: number;
  uuids: string[];
}

function formatRegionLabel(code: string, fallback?: string): string {
  if (code.length === 2) {
    try {
      return regionNames.of(code) ?? fallback ?? code;
    } catch {
      return fallback ?? code;
    }
  }
  return fallback ?? code;
}

function formatCompactRate(bytesPerSec: number): string {
  if (!bytesPerSec || !Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return "0B/s";
  const { value, unit } = formatByteRate(bytesPerSec);
  return `${value}${unit.replace("/s", "")}`;
}

const CountryShapes = memo(function CountryShapes({
  regions,
  hoveredCode,
  selectedCode,
  onHover,
  onSelect,
}: {
  regions: Map<string, RegionBucket>;
  hoveredCode: string | null;
  selectedCode: string | null;
  onHover: (code: string | null) => void;
  onSelect?: (code: string) => void;
}) {
  return worldMap.countries.map(({ code, name, path }) => {
    const region = regions.get(code);
    const label = formatRegionLabel(code, name);
    const hasNodes = Boolean(region);
    const interactive = hasNodes && Boolean(onSelect);
    return (
      <path
        key={name}
        d={path}
        className="node-map-country"
        data-has-nodes={hasNodes ? "true" : undefined}
        data-hovered={hasNodes && hoveredCode === code ? "true" : undefined}
        data-selected={hasNodes && selectedCode === code ? "true" : undefined}
        data-status={
          region
            ? region.online > 0
              ? "online"
              : region.offline > 0
                ? "offline"
                : "unknown"
            : undefined
        }
        onMouseEnter={hasNodes ? () => onHover(code) : undefined}
        onMouseLeave={hasNodes ? () => onHover(null) : undefined}
        onClick={interactive ? () => onSelect?.(code) : undefined}
      >
        {!hasNodes && <title>{label}</title>}
      </path>
    );
  });
});

function PopoverNodeRow({ uuid }: { uuid: string }) {
  const meta = useNodeMeta(uuid);
  const metrics = useNodeMetrics(uuid);
  const name = meta?.name?.trim() || uuid;
  const isOnline = metrics?.online === true;
  const isOffline = metrics?.online === false;
  const cpuText = metrics ? `${Math.round(metrics.cpuPct)}%` : "—";
  const upText = metrics ? formatCompactRate(metrics.netUp) : "0B";
  const downText = metrics ? formatCompactRate(metrics.netDown) : "0B";

  return (
    <li className={`node-map-popover-row${isOffline ? " is-offline" : ""}`}>
      <span
        className="node-map-popover-dot"
        data-status={isOnline ? "online" : isOffline ? "offline" : "unknown"}
        aria-hidden
      />
      <span className="node-map-popover-name" title={name}>
        {name}
      </span>
      {isOffline ? (
        <span className="node-map-popover-offline">离线</span>
      ) : (
        <span className="node-map-popover-metrics tabular">
          <span className="node-map-popover-cpu">CPU {cpuText}</span>
          <span className="node-map-popover-rate">
            ↑{upText} ↓{downText}
          </span>
        </span>
      )}
    </li>
  );
}

/**
 * 地区悬停毛玻璃浮卡（风格 A：纯展示 pointer-events: none，零遮挡零误触）。
 * 仅在真正 hover 某个地区时才挂载，平时零实时指标订阅开销。
 */
function RegionHoverPopover({
  bucket,
  coord,
  netUp,
  netDown,
  isSelected,
  canFilter,
}: {
  bucket: RegionBucket;
  coord: number[];
  netUp: number;
  netDown: number;
  isSelected: boolean;
  canFilter: boolean;
}) {
  const [x, y] = coord;
  const label = formatRegionLabel(bucket.code);
  const upRate = formatByteRate(netUp);
  const downRate = formatByteRate(netDown);
  const alignX = x > 660 ? "right" : x < 310 ? "left" : "center";
  const alignY = y > 245 ? "top" : "bottom";
  const shownUuids = bucket.uuids.slice(0, POPOVER_NODE_LIMIT);
  const overflowCount = Math.max(0, bucket.uuids.length - shownUuids.length);

  return (
    <div
      className="node-map-popover"
      data-align-x={alignX}
      data-align-y={alignY}
      style={
        {
          left: `${(x / 1000) * 100}%`,
          top: `${(y / 420) * 100}%`,
        } as CSSProperties
      }
      role="tooltip"
    >
      <div className="node-map-popover-head">
        <span className="node-map-popover-title">
          <Flag region={bucket.code} size={15} />
          <strong>{label}</strong>
        </span>
        <span className="node-map-popover-count tabular">
          {bucket.online}/{bucket.total} 在线
        </span>
      </div>

      <div className="node-map-popover-rates tabular">
        <span style={{ color: speedRateColor(upRate.unit) }}>
          ↑ {upRate.value} {upRate.unit}
        </span>
        <span style={{ color: speedRateColor(downRate.unit) }}>
          ↓ {downRate.value} {downRate.unit}
        </span>
      </div>

      <ul className="node-map-popover-list">
        {shownUuids.map((uuid) => (
          <PopoverNodeRow key={uuid} uuid={uuid} />
        ))}
      </ul>

      {overflowCount > 0 && (
        <div className="node-map-popover-more">还有 {overflowCount} 台节点未展开</div>
      )}

      {canFilter && (
        <div className="node-map-popover-hint">
          {isSelected ? "点击恢复显示全部地区" : `点击筛选「${label}」节点`}
        </div>
      )}
    </div>
  );
}

export function NodeMapBackground({
  nodes,
  selectedRegion,
  onToggleRegion,
}: {
  nodes: MapNodeSummary[];
  selectedRegion?: string | null;
  onToggleRegion?: (regionCode: string) => void;
}) {
  const [hoveredCode, setHoveredCode] = useState<string | null>(null);

  // 地图轮廓与圆点只依赖「地区 + 在线状态 + UUID」，避免随每秒网速重绘整张世界地图。
  const signature = nodes
    .map(({ uuid, region, online }) => `${getCountryCodeFromRegion(region) ?? ""}:${online}:${uuid}`)
    .sort()
    .join(",");

  const regions = useMemo(() => {
    const result = new Map<string, RegionBucket>();
    for (const item of signature.split(",")) {
      if (!item) continue;
      const [code, status, uuid] = item.split(":");
      if (!code || !coordinates[code]) continue;
      const bucket = result.get(code) ?? {
        code,
        total: 0,
        online: 0,
        offline: 0,
        uuids: [],
      };
      bucket.total += 1;
      if (status === "true") bucket.online += 1;
      if (status === "false") bucket.offline += 1;
      if (uuid) {
        // 在线节点排在前面，悬停列表优先看到活跃实例。
        if (status === "true") bucket.uuids.unshift(uuid);
        else bucket.uuids.push(uuid);
      }
      result.set(code, bucket);
    }
    return result;
  }, [signature]);

  // 各地区实时流量汇总：用于光流加权（通过 ref 传给 Meteors，不重建定时器）与悬停浮卡摘要。
  const regionRates = useMemo(() => {
    const rates: Record<string, { up: number; down: number; total: number }> = {};
    for (const node of nodes) {
      const code = getCountryCodeFromRegion(node.region);
      if (!code || !coordinates[code]) continue;
      const entry = rates[code] ?? { up: 0, down: 0, total: 0 };
      const up = node.netUp ?? 0;
      const down = node.netDown ?? 0;
      entry.up += up;
      entry.down += down;
      entry.total += up + down;
      rates[code] = entry;
    }
    return rates;
  }, [nodes]);

  const regionActivity = useMemo(() => {
    const map: Record<string, number> = {};
    for (const [code, rate] of Object.entries(regionRates)) {
      map[code] = rate.total;
    }
    return map;
  }, [regionRates]);

  const normalizedSelected =
    selectedRegion && coordinates[selectedRegion] ? selectedRegion : null;
  const activeRegion = hoveredCode ?? normalizedSelected;
  const hoveredBucket = hoveredCode ? (regions.get(hoveredCode) ?? null) : null;
  const hoveredCoord = hoveredCode ? coordinates[hoveredCode] : null;
  const hoveredRate = hoveredCode ? regionRates[hoveredCode] : undefined;

  return (
    <div className="home-map-background">
      <svg viewBox="0 0 1000 420" role="img" aria-label="节点地区分布地图">
        <CountryShapes
          regions={regions}
          hoveredCode={hoveredCode}
          selectedCode={normalizedSelected}
          onHover={setHoveredCode}
          onSelect={onToggleRegion}
        />
        <NodeMapMeteors
          regionCodes={Array.from(regions)
            .filter(([, region]) => region.online > 0)
            .map(([code]) => code)
            .join(",")}
          coordinates={coordinates}
          regionActivity={regionActivity}
          activeRegion={activeRegion}
        />
        {Array.from(regions, ([code, region], index) => {
          const [x, y] = coordinates[code];
          const isSelected = normalizedSelected === code;
          const isHovered = hoveredCode === code;
          const radius = region.total > 1 ? 10 : 5.5;
          const label = formatRegionLabel(code);
          return (
            <g
              key={code}
              transform={`translate(${x} ${y})`}
              className="node-map-point"
              data-status={
                region.offline > 0 ? "offline" : region.online > 0 ? "online" : "unknown"
              }
              data-selected={isSelected ? "true" : undefined}
              data-hovered={isHovered ? "true" : undefined}
              data-interactive={onToggleRegion ? "true" : undefined}
              role={onToggleRegion ? "button" : undefined}
              tabIndex={onToggleRegion ? 0 : undefined}
              aria-label={
                onToggleRegion
                  ? `${label}：${region.online}/${region.total} 在线，点击${isSelected ? "恢复全部地区" : "筛选该地区节点"}`
                  : `${label}：${region.online}/${region.total} 在线`
              }
              aria-pressed={onToggleRegion ? isSelected : undefined}
              onMouseEnter={() => setHoveredCode(code)}
              onMouseLeave={() => setHoveredCode((current) => (current === code ? null : current))}
              onFocus={() => setHoveredCode(code)}
              onBlur={() => setHoveredCode((current) => (current === code ? null : current))}
              onClick={onToggleRegion ? () => onToggleRegion(code) : undefined}
              onKeyDown={
                onToggleRegion
                  ? (event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        onToggleRegion(code);
                      }
                    }
                  : undefined
              }
            >
              {isSelected && (
                <circle
                  className="node-map-point-selected-ring"
                  r={radius + 4}
                  aria-hidden="true"
                />
              )}
              <circle
                className="node-map-point-pulse"
                r={radius}
                style={{ animationDelay: `${-index * 0.37}s` }}
                aria-hidden="true"
              />
              <circle className="node-map-point-core" r={radius} />
              {region.total > 1 && (
                <text dy="0.35em" textAnchor="middle">
                  {region.total}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      {hoveredBucket && hoveredCoord && (
        <RegionHoverPopover
          bucket={hoveredBucket}
          coord={hoveredCoord}
          netUp={hoveredRate?.up ?? 0}
          netDown={hoveredRate?.down ?? 0}
          isSelected={normalizedSelected === hoveredBucket.code}
          canFilter={Boolean(onToggleRegion)}
        />
      )}
    </div>
  );
}
