import { useMemo } from "react";
import { usePublicConfig } from "@/hooks/usePublicConfig";
import { normalizeThemeSettings, type ResolvedThemeSettings } from "@/utils/themeSettings";
import { isStudioPreviewUrl, readStudioPreviewDraft } from "@/utils/studioPreview";

type RawThemeSettings = Parameters<typeof normalizeThemeSettings>[0];

let cachedRawThemeSettings: RawThemeSettings = undefined;
let cachedResolvedThemeSettings: ResolvedThemeSettings | null = null;

function getCachedResolvedThemeSettings(raw: RawThemeSettings): ResolvedThemeSettings {
  if (cachedResolvedThemeSettings && raw === cachedRawThemeSettings) {
    return cachedResolvedThemeSettings;
  }
  cachedRawThemeSettings = raw;
  cachedResolvedThemeSettings = normalizeThemeSettings(raw);
  return cachedResolvedThemeSettings;
}

type ThemeSettingsState = ResolvedThemeSettings & {
  /**
   * 服务端 config 到达后为 true。config 请求失败时它也会变 true，
   * 让应用回退到默认值，而不是一直空白。
   */
  isReady: boolean;
  isLoading: boolean;
  isError: boolean;
  /** 当前页面是否处于主题设置草稿预览模式（?preview_draft=1）。 */
  isPreviewDraft: boolean;
};

export function useThemeSettings(): ThemeSettingsState {
  const { data: config, isError, isLoading } = usePublicConfig();
  const hasConfig = config != null;
  const isReady = hasConfig || isError;
  const previewDraft = useMemo(
    () => (isStudioPreviewUrl() ? readStudioPreviewDraft() : null),
    [],
  );
  return useMemo(() => {
    const resolved = previewDraft
      ? normalizeThemeSettings({ ...(config?.theme_settings ?? {}), ...previewDraft })
      : getCachedResolvedThemeSettings(config?.theme_settings);
    return {
      ...resolved,
      isReady,
      isLoading: isLoading && !hasConfig,
      isError,
      isPreviewDraft: Boolean(previewDraft),
    };
  }, [config?.theme_settings, hasConfig, isError, isLoading, isReady, previewDraft]);
}
