import { useEffect } from "react";
import { useThemeSettings } from "@/hooks/useThemeSettings";
import {
  applyCardSurfacePreset,
  planCardSurfacePresetSync,
} from "@/utils/surfacePresets";

/**
 * 把主题设置里的卡片表面预设同步到 `<html data-card-surface>`。
 * 挂载在 AppShell 根部：设置保存后配置刷新，这里随之更新，无需重载页面。
 */
export function useCardSurfacePreset(): void {
  const { cardSurfacePreset, isReady, isError, isPreviewDraft } = useThemeSettings();
  useEffect(() => {
    const plan = planCardSurfacePresetSync({
      cardSurfacePreset,
      isReady,
      isError,
      isPreviewDraft,
    });
    if (!plan) return;
    applyCardSurfacePreset(plan.preset, { persist: plan.persist });
  }, [cardSurfacePreset, isReady, isError, isPreviewDraft]);
}
