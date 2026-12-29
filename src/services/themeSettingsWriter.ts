import type { QueryClient } from "@tanstack/react-query";
import { saveThemeSettings } from "@/services/api";
import type { PublicConfig } from "@/types/komari";

type SettingsRecord = Record<string, unknown>;
type SettingsPatchBuilder = (
  current: SettingsRecord,
) => SettingsRecord | Promise<SettingsRecord>;

interface ThemeSettingsWriteOptions {
  /** 拒绝把旧页面的修改写入刚刚切换的新主题。 */
  expectedTheme?: string;
}

// 同一 QueryClient 上的设置写入必须串行：接口接收整份 theme_settings，
// 并发「读缓存 → await POST → 写缓存」会用旧快照覆盖掉前一笔修改。
const writeTails = new WeakMap<QueryClient, Promise<void>>();

/**
 * 在最新缓存上合并一笔主题设置并串行提交。
 * - 先乐观更新 query cache，保证排队中的下一笔修改能读到上一笔结果；
 * - 保存失败时仅当缓存仍是本次乐观值才回滚，避免覆盖同期伺服器回流；
 * - 成功并刷新完成后才释放队列，下一笔写入不会与本次 refetch 竞态。
 *
 * 删除字段可在 patch 中把值设为 undefined。
 */
export async function enqueueThemeSettingsWrite(
  queryClient: QueryClient,
  fallbackConfig: PublicConfig | undefined,
  buildPatch: SettingsPatchBuilder,
  options: ThemeSettingsWriteOptions = {},
): Promise<SettingsRecord | null> {
  const previous = writeTails.get(queryClient) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  writeTails.set(queryClient, previous.then(() => gate));

  await previous.catch(() => undefined);
  try {
    const latest =
      queryClient.getQueryData<PublicConfig>(["public"]) ?? fallbackConfig;
    const theme = latest?.theme?.trim() ?? "";
    if (!theme) return null;
    if (options.expectedTheme && theme !== options.expectedTheme) {
      throw new Error("站点主题已切换，请刷新页面后重试。");
    }

    const current: SettingsRecord = { ...(latest?.theme_settings ?? {}) };
    const patch = await buildPatch(current);
    const nextSettings: SettingsRecord = { ...current, ...patch };
    for (const key of Object.keys(patch)) {
      if (patch[key] === undefined) delete nextSettings[key];
    }

    queryClient.setQueryData<PublicConfig>(["public"], (cached) => {
      const base = cached ?? fallbackConfig;
      return base ? { ...base, theme_settings: nextSettings } : cached;
    });

    let saved = false;
    try {
      await saveThemeSettings(theme, nextSettings);
      saved = true;
    } finally {
      if (!saved) {
        queryClient.setQueryData<PublicConfig>(["public"], (cached) => {
          if (!cached) return cached;
          // React Query 的 structural sharing 可能复制乐观对象，不能只比较引用。
          // 只有缓存仍是本次乐观值时才回滚，避免覆盖期间服务端回流的新设置。
          const cacheStillMatches =
            cached.theme_settings === nextSettings ||
            JSON.stringify(cached.theme_settings) === JSON.stringify(nextSettings);
          if (!cacheStillMatches) return cached;
          return { ...cached, theme_settings: current };
        });
      }
    }

    // 成功后再回读服务端归一化后的结果；队列在 refetch 完成前保持占用。
    try {
      await queryClient.invalidateQueries({ queryKey: ["public"] });
    } catch {
      // 保存已经成功；回读失败时继续使用乐观缓存。
    }
    return nextSettings;
  } finally {
    release();
  }
}

export async function saveLatestThemeSettingsPatch(
  queryClient: QueryClient,
  fallbackConfig: PublicConfig | undefined,
  buildPatch: SettingsPatchBuilder,
): Promise<boolean> {
  return (await enqueueThemeSettingsWrite(queryClient, fallbackConfig, buildPatch)) !== null;
}
