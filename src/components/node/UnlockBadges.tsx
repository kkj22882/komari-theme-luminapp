import { useMemo, useState, type MouseEvent } from "react";
import { clsx } from "clsx";
import { useNodeUnlockBadges, useNodeUnlockState } from "@/hooks/useUnlockTest";
import {
  buildUnlockBadges,
  formatUnlockBadgeTitle,
  type UnlockBadge,
  type UnlockEntry,
  type UnlockPlatformId,
} from "@/utils/unlockBadges";
import type { UnlockServiceStatus } from "@/services/unlockTest";

function nextFamilyFilter(current: "all" | 4 | 6): "all" | 4 | 6 {
  if (current === "all") return 4;
  if (current === 4) return 6;
  return "all";
}

function familyToggleLabel(family: "all" | 4 | 6): string {
  if (family === 4) return "V4";
  if (family === 6) return "V6";
  return "4/6";
}

function familyToggleTitle(family: "all" | 4 | 6): string {
  if (family === 4) return "当前显示 IPv4 解锁（点击切换 IPv6）";
  if (family === 6) return "当前显示 IPv6 解锁（点击恢复双栈综合）";
  return "当前显示双栈综合解锁（绿色完整解锁 · 琥珀单栈/仅自制 · 红色受限；点击切换 IPv4 / IPv6）";
}

export function UnlockBadges({
  badges: providedBadges,
  services,
  platforms,
  limit,
  compact = false,
  mini = false,
  list = false,
  className,
  stackToggle,
}: {
  badges?: readonly UnlockBadge[];
  services?: readonly UnlockEntry[] | readonly UnlockServiceStatus[] | null;
  platforms?: readonly UnlockPlatformId[];
  limit?: number;
  compact?: boolean;
  mini?: boolean;
  list?: boolean;
  className?: string;
  stackToggle?: {
    activeFamily: "all" | 4 | 6;
    onCycle: () => void;
  };
}) {
  const badges = useMemo(() => {
    if (providedBadges) return providedBadges;
    return buildUnlockBadges(services, { platforms, limit });
  }, [limit, platforms, providedBadges, services]);

  if (badges.length === 0) return null;

  const summaryTitle = badges
    .map((badge) => formatUnlockBadgeTitle(badge))
    .join("\n\n");

  const handleToggleClick = (event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    stackToggle?.onCycle();
  };

  return (
    <div
      className={clsx(
        "unlock-badges",
        compact && "is-compact",
        mini && "is-mini",
        list && "is-list",
        className,
      )}
      aria-label="IP 解锁"
      title={summaryTitle}
    >
      {stackToggle && !mini && (
        <button
          type="button"
          className={clsx(
            "unlock-stack-toggle",
            stackToggle.activeFamily !== "all" && "is-filtered",
          )}
          title={familyToggleTitle(stackToggle.activeFamily)}
          aria-label={familyToggleTitle(stackToggle.activeFamily)}
          onClick={handleToggleClick}
        >
          {familyToggleLabel(stackToggle.activeFamily)}
        </button>
      )}
      {badges.map((badge) => {
        const isBlocked = badge.status === "blocked";
        const isOriginals = badge.status === "originals";
        const isPartial =
          isOriginals ||
          badge.stackStatus === "v4-only" ||
          badge.stackStatus === "v6-only";
        const stackTag =
          badge.stackStatus === "v4-only"
            ? "4"
            : badge.stackStatus === "v6-only"
              ? "6"
              : null;
        return (
          <span
            key={badge.key}
            className={clsx(
              "unlock-badge",
              isBlocked && "is-blocked",
              !isBlocked && isPartial && "is-partial",
            )}
            title={formatUnlockBadgeTitle(badge)}
          >
            <span className="unlock-badge-dot" aria-hidden />
            <span className="unlock-badge-label">
              {badge.label}
              {stackTag && (
                <sup className="unlock-badge-stack" aria-hidden>
                  {stackTag}
                </sup>
              )}
            </span>
          </span>
        );
      })}
    </div>
  );
}

/** 卡片 / 列表侧入口：三源融合（主题存储 > 节点标签 > 插件快照），支持双栈切换；无数据或开关关闭时不渲染。 */
export function NodeUnlockBadges({
  uuid,
  tags,
  compact = false,
  mini = false,
  list = false,
  limit,
  className,
}: {
  uuid: string;
  tags?: string | null;
  compact?: boolean;
  mini?: boolean;
  list?: boolean;
  limit?: number;
  className?: string;
}) {
  const [activeFamily, setActiveFamily] = useState<"all" | 4 | 6>("all");
  const state = useNodeUnlockState(uuid, tags);
  const hasDualStack = Boolean(state?.v4 && state?.v6);
  const effectiveFamily = hasDualStack ? activeFamily : "all";
  const badges = useNodeUnlockBadges(uuid, tags, limit, effectiveFamily);

  return (
    <UnlockBadges
      badges={badges}
      compact={compact}
      mini={mini}
      list={list}
      className={className}
      stackToggle={
        hasDualStack
          ? {
              activeFamily: effectiveFamily,
              onCycle: () => setActiveFamily((prev) => nextFamilyFilter(prev)),
            }
          : undefined
      }
    />
  );
}

function UnlockDetailRow({
  familyLabel,
  entries,
  measuredAt,
}: {
  familyLabel?: "IPv4" | "IPv6";
  entries: readonly UnlockEntry[];
  measuredAt: number | null;
}) {
  const visibleEntries = entries.filter((entry) => entry.status !== "unknown");
  if (visibleEntries.length === 0) return null;

  return (
    <div className="unlock-detail-row">
      {familyLabel && (
        <span className={clsx("unlock-detail-family", familyLabel === "IPv6" && "is-v6")}>
          {familyLabel}
        </span>
      )}
      <div className="unlock-badges is-detail" aria-label={familyLabel ? `${familyLabel} 解锁明细` : "IP 解锁明细"}>
        {visibleEntries.map((entry) => {
          const status =
            entry.status === "unlocked"
              ? "unlocked"
              : entry.status === "originals"
                ? "originals"
                : "blocked";
          const regionText = entry.region ? ` ${entry.region}` : "";
          const title = formatUnlockBadgeTitle({
            key: entry.id,
            id: entry.id,
            label: entry.label,
            name: entry.name,
            status,
            region: entry.region,
            ...(familyLabel === "IPv4"
              ? { v4: { status, region: entry.region } }
              : familyLabel === "IPv6"
                ? { v6: { status, region: entry.region } }
                : {}),
            measuredAt,
          });
          return (
            <span
              key={entry.id}
              className={clsx(
                "unlock-badge",
                status === "blocked" && "is-blocked",
                status === "originals" && "is-partial",
              )}
              title={title}
            >
              <span className="unlock-badge-dot" aria-hidden />
              <span className="unlock-badge-label">
                {entry.label}
                {regionText ? (
                  <span className="unlock-badge-region">{regionText}</span>
                ) : null}
              </span>
            </span>
          );
        })}
      </div>
    </div>
  );
}

/** 实例详情页专用：双栈节点分 IPv4 / IPv6 两行展示完整平台、状态与地区码；单栈则展示对应行。 */
export function NodeUnlockDetailList({
  uuid,
  tags,
}: {
  uuid: string;
  tags?: string | null;
}) {
  const state = useNodeUnlockState(uuid, tags);
  if (!state || state.entries.length === 0) return null;

  if (state.v4 || state.v6) {
    return (
      <div className="unlock-detail-stacks" aria-label="IPv4 / IPv6 解锁明细">
        {state.v4 && (
          <UnlockDetailRow
            familyLabel="IPv4"
            entries={state.v4}
            measuredAt={state.measuredAt}
          />
        )}
        {state.v6 && (
          <UnlockDetailRow
            familyLabel="IPv6"
            entries={state.v6}
            measuredAt={state.measuredAt}
          />
        )}
      </div>
    );
  }

  return (
    <UnlockDetailRow entries={state.entries} measuredAt={state.measuredAt} />
  );
}
