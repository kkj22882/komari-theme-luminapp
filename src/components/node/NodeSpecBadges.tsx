import { useMemo } from "react";
import { clsx } from "clsx";
import { useNodeUnlockBadges } from "@/hooks/useUnlockTest";
import { useThemeSettings } from "@/hooks/useThemeSettings";
import { getNodeMetaSnapshot } from "@/services/wsStore";
import {
  buildNodeHardwareBadges,
  buildNodeRuntimeBadges,
  isMainlandChinaNode,
  type NodeSpecBadge,
  type NodeSpecSource,
  type SpecBadgeDensity,
} from "@/utils/nodeSpecBadges";
import { resolveNodeOutboundRoutes } from "@/utils/outboundRoute";
import { pickTransitRoute } from "@/utils/transitRoute";
import type { RouteProbeCityResults, RouteProbeCitySetting } from "@/utils/themeSettings";
import { RouteBadges, getAvailableRouteCities, resolveCardRouteCity } from "./RouteBadges";
import { UnlockBadges } from "./UnlockBadges";

/** 硬件规格胶囊行（替代无回程数据的槽位 1，与回程行同高、同构、单行不折行）。 */
export function NodeHardwareBadges({
  node,
  density = "large",
  className,
}: {
  node: NodeSpecSource;
  density?: SpecBadgeDensity;
  className?: string;
}) {
  const badges = useMemo(() => buildNodeHardwareBadges(node, density), [node, density]);
  const compact = density !== "large";

  if (badges.length === 0) {
    return (
      <div
        className={clsx("route-badges", "is-empty", compact && "is-compact", className)}
        aria-hidden
      />
    );
  }

  return (
    <div
      className={clsx(
        "node-spec-badges",
        compact && "is-compact",
        density === "mini" && "is-mini",
        className,
      )}
      aria-label="节点硬件规格"
    >
      {badges.map((badge: NodeSpecBadge) => (
        <span
          key={badge.key}
          className="node-spec-badge"
          data-tone={badge.tone}
          title={badge.title}
        >
          {badge.prefix && (
            <span className="node-spec-badge-prefix" aria-hidden>
              {badge.prefix}
            </span>
          )}
          <span className="node-spec-badge-label">{badge.label}</span>
        </span>
      ))}
    </div>
  );
}

/** 定位与运行环境胶囊行（替代无解锁数据的槽位 2，与解锁圆点胶囊同高同圆角）。 */
export function NodeRuntimeBadges({
  node,
  density = "large",
  className,
}: {
  node: NodeSpecSource;
  density?: SpecBadgeDensity;
  className?: string;
}) {
  const badges = useMemo(() => buildNodeRuntimeBadges(node, density), [node, density]);
  const compact = density === "compact";
  const mini = density === "mini";

  if (badges.length === 0) {
    return (
      <div
        className={clsx("unlock-badges", "is-empty", compact && "is-compact", mini && "is-mini", className)}
        aria-hidden
      />
    );
  }

  return (
    <div
      className={clsx(
        "unlock-badges",
        "is-runtime",
        compact && "is-compact",
        mini && "is-mini",
        className,
      )}
      aria-label="节点运行环境"
    >
      {badges.map((badge: NodeSpecBadge) => (
        <span
          key={badge.key}
          className={clsx("unlock-badge", "is-runtime-item", badge.tone === "cn" && "is-cn")}
          title={badge.title}
        >
          <span className="unlock-badge-dot" aria-hidden />
          <span className="unlock-badge-label">{badge.label}</span>
        </span>
      ))}
    </div>
  );
}

/**
 * 节点卡片双扩展槽位（方案一：槽位替换）：
 * - 槽位 1：有回程数据时展示三网回程；无回程时（如大陆 VPS）自动替换为等高硬件规格胶囊。
 * - 槽位 2：有解锁数据时展示 IP 解锁胶囊（已解锁淡绿 / 未解锁淡红）；
 *   无解锁但同页存在解锁卡片或节点位于中国大陆时，自动展示等高环境属性胶囊（● 中国大陆 / CPU / 架构 / 内核），
 *   确保混排与纯大陆分组下卡片视觉保持一致、零跳变。
 */
export function NodeExtensionSlots({
  uuid,
  node,
  tags,
  cityResults,
  defaultCity,
  density = "large",
  reserveRouteSlot = false,
  reserveUnlockSlot = false,
}: {
  uuid: string;
  node: NodeSpecSource;
  tags?: string | null;
  cityResults?: RouteProbeCityResults;
  defaultCity: RouteProbeCitySetting;
  density?: SpecBadgeDensity;
  reserveRouteSlot?: boolean;
  reserveUnlockSlot?: boolean;
}) {
  const compact = density !== "large";
  const mini = density === "mini";
  const themeSettings = useThemeSettings();
  const outboundRaw = themeSettings.outboundRouteResults[uuid];

  const outboundEntries = useMemo(() => {
    if (!outboundRaw) return [];
    // 仅查该节点实际引用到的少量探测源名称，零全量订阅、零 O(N²) 建 Map。
    const nameMap = new Map<string, string>();
    for (const sourceUuid of Object.keys(outboundRaw)) {
      const sourceName = getNodeMetaSnapshot(sourceUuid)?.name?.trim();
      if (sourceName) nameMap.set(sourceUuid, sourceName);
    }
    return resolveNodeOutboundRoutes(
      uuid,
      themeSettings.outboundRouteSources,
      themeSettings.outboundRouteResults,
      nameMap,
    );
  }, [outboundRaw, themeSettings.outboundRouteResults, themeSettings.outboundRouteSources, uuid]);

  const hasRoute = useMemo(() => {
    if (outboundEntries.length > 0) return true;
    const available = getAvailableRouteCities(cityResults);
    const activeCity = resolveCardRouteCity(available, defaultCity, null);
    return Boolean(pickTransitRoute(tags, cityResults?.[activeCity]));
  }, [cityResults, defaultCity, outboundEntries.length, tags]);

  const unlockBadges = useNodeUnlockBadges(uuid, tags);
  const hasUnlock = unlockBadges.length > 0;
  const isMainland = isMainlandChinaNode(node.region);

  const showHardwareFallback = !hasRoute && (reserveRouteSlot || isMainland);
  const showRuntimeFallback = !hasUnlock && (reserveUnlockSlot || isMainland);

  return (
    <>
      {hasRoute ? (
        <RouteBadges
          tags={tags}
          cityResults={cityResults}
          outboundEntries={outboundEntries}
          defaultCity={defaultCity}
          compact={compact}
        />
      ) : showHardwareFallback ? (
        <NodeHardwareBadges node={node} density={density} />
      ) : null}

      {hasUnlock ? (
        <UnlockBadges badges={unlockBadges} compact={density === "compact"} mini={mini} />
      ) : showRuntimeFallback ? (
        <NodeRuntimeBadges node={node} density={density} />
      ) : null}
    </>
  );
}
