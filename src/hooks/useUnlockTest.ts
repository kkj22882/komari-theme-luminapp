import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { getUnlockTestSnapshot } from "@/services/unlockSnapshot";
import { useThemeSettings } from "@/hooks/useThemeSettings";
import {
  buildUnlockBadges,
  resolveNodeUnlockState,
  type ResolvedNodeUnlock,
  type UnlockBadge,
} from "@/utils/unlockBadges";

export const UNLOCK_TEST_SNAPSHOT_KEY = ["unlock-test", "snapshot"] as const;

/**
 * 可选外置 UnlockTest 插件快照（所有卡片共享同一 query，一页最多发一次请求）。
 * 插件未安装（404 或 SPA HTML 回落）时返回 null，不弹错误、不重试。
 */
export function useUnlockTestSnapshot(enabled = true) {
  return useQuery({
    queryKey: UNLOCK_TEST_SNAPSHOT_KEY,
    queryFn: ({ signal }) => getUnlockTestSnapshot(signal),
    enabled,
    staleTime: 60_000,
    gcTime: 10 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  });
}

/**
 * 统一解析某台节点的完整 IP 解锁状态（三源融合）：
 *   1. 主题设置中保存的结果（Komari 原生远程检测 / 管理员手动勾选）
 *   2. 节点 `tags` 中的 `unlock:...` 声明
 *   3. 外置 `UnlockTest` 插件快照（可选兜底）
 */
export function useNodeUnlockState(
  uuid: string,
  nodeTags?: string | null,
): ResolvedNodeUnlock | null {
  const settings = useThemeSettings();
  const storedTag = settings.isReady ? settings.unlockResults[uuid] : undefined;
  const needsPluginFallback =
    settings.isReady && settings.enableUnlockBadges && !storedTag;
  const { data: pluginSnapshot } = useUnlockTestSnapshot(needsPluginFallback);
  const pluginNode = pluginSnapshot?.nodes[uuid];

  return useMemo(() => {
    if (!settings.isReady || !settings.enableUnlockBadges) return null;
    return resolveNodeUnlockState({
      storedTag,
      nodeTags,
      pluginServices: pluginNode?.services,
      pluginUpdatedAt: pluginNode?.updatedAt ?? pluginSnapshot?.updatedAt,
    });
  }, [
    nodeTags,
    pluginNode?.services,
    pluginNode?.updatedAt,
    pluginSnapshot?.updatedAt,
    settings.enableUnlockBadges,
    settings.isReady,
    storedTag,
  ]);
}

/** 卡片侧消费入口：返回按管理员配置筛选后的待渲染解锁胶囊徽标（支持双栈筛选）。 */
export function useNodeUnlockBadges(
  uuid: string,
  nodeTags?: string | null,
  limit?: number,
  activeFamily: "all" | 4 | 6 = "all",
): UnlockBadge[] {
  const settings = useThemeSettings();
  const state = useNodeUnlockState(uuid, tagsOrUndefined(nodeTags));

  return useMemo(() => {
    if (!state) return [];
    return buildUnlockBadges(state.entries, {
      platforms: settings.unlockBadgePlatforms,
      limit: limit ?? settings.unlockBadgePlatforms.length,
      measuredAt: state.measuredAt,
      v4: state.v4,
      v6: state.v6,
      activeFamily,
    });
  }, [activeFamily, limit, settings.unlockBadgePlatforms, state]);
}

function tagsOrUndefined(tags: string | null | undefined): string | null | undefined {
  return tags;
}
