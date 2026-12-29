import { useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Download, RotateCcw, Save, Trash2, Upload } from "lucide-react";
import { InstancePanel } from "@/components/instance/InstancePanel";
import { usePublicConfig } from "@/hooks/usePublicConfig";
import { enqueueThemeSettingsWrite } from "@/services/themeSettingsWriter";
import {
  buildModuleResetPatch,
  buildThemeBackup,
  deleteThemePreset,
  diffThemeSettings,
  getThemeSettingModule,
  parseThemeBackup,
  readThemePresets,
  saveThemePreset,
  THEME_SETTING_MODULES,
  type ParsedThemeBackup,
  type ThemeBackupDiff,
  type ThemePreset,
} from "@/utils/themeBackup";

interface PendingImport {
  fileName: string;
  parsed: ParsedThemeBackup;
}

function describeError(error: unknown) {
  if (error instanceof Error && error.message.trim()) return error.message;
  return "操作失败，请稍后重试";
}

function formatPresetTime(timestamp: number) {
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(timestamp);
}

function formatDiff(diff: ThemeBackupDiff, hasReplace: boolean): string {
  const parts: string[] = [];
  if (diff.changed.length > 0) parts.push(`修改 ${diff.changed.length} 项`);
  if (diff.added.length > 0) parts.push(`新增 ${diff.added.length} 项`);
  if (hasReplace && diff.removed.length > 0) {
    parts.push(`删除 ${diff.removed.length} 项`);
  }
  return parts.join("、") || "没有会改变的设置";
}

/**
 * 配置备份、导入预览、浏览器预设与按模块恢复默认。
 * 写入操作复用主题设置串行队列；表单有未保存草稿时禁止导入/应用预设/重置模块。
 */
export function ThemeBackupPanel({
  hasUnsavedChanges,
}: {
  hasUnsavedChanges: boolean;
}) {
  const { data: config } = usePublicConfig();
  const queryClient = useQueryClient();
  const rawSettings = useMemo(
    () => (config?.theme_settings ?? {}) as Record<string, unknown>,
    [config?.theme_settings],
  );
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingImport, setPendingImport] = useState<PendingImport | null>(null);
  const [replaceMode, setReplaceMode] = useState(false);
  const [presets, setPresets] = useState<ThemePreset[]>(() => readThemePresets());
  const [presetName, setPresetName] = useState("");
  const [pendingPresetId, setPendingPresetId] = useState<string | null>(null);
  const [pendingResetModuleId, setPendingResetModuleId] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  const pendingDiff = useMemo(
    () =>
      pendingImport
        ? diffThemeSettings(rawSettings, pendingImport.parsed.settings)
        : null,
    [pendingImport, rawSettings],
  );
  const pendingResetModule = pendingResetModuleId
    ? getThemeSettingModule(pendingResetModuleId)
    : null;
  const pendingPreset = pendingPresetId
    ? presets.find((preset) => preset.id === pendingPresetId)
    : null;

  const mutationBlocked = hasUnsavedChanges || busy;
  const blockedMessage = hasUnsavedChanges
    ? "当前表单有未保存修改，请先保存或点击顶部“重置”后再导入、应用预设或恢复模块默认值。"
    : null;

  const handleExport = () => {
    setError(null);
    setNotice(null);
    try {
      const blob = new Blob([buildThemeBackup(rawSettings)], {
        type: "application/json;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "");
      anchor.href = url;
      anchor.download = `luminapp-settings-${stamp}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice("已导出当前已保存的主题设置。");
    } catch (cause) {
      setError(describeError(cause));
    }
  };

  const handleImportFile = async (file: File) => {
    setError(null);
    setNotice(null);
    if (file.size > 2 * 1024 * 1024) {
      setError("备份文件过大（最大 2 MB）");
      return;
    }
    try {
      const parsed = parseThemeBackup(await file.text());
      setPendingImport({ fileName: file.name, parsed });
      setReplaceMode(false);
      setPendingPresetId(null);
    } catch (cause) {
      setPendingImport(null);
      setError(describeError(cause));
    }
  };

  const applyImport = async () => {
    if (!pendingImport || mutationBlocked) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const imported = pendingImport.parsed.settings;
      const saved = await enqueueThemeSettingsWrite(queryClient, config, (current) => {
        if (!replaceMode) return imported;
        const patch: Record<string, unknown> = { ...imported };
        for (const key of Object.keys(current)) {
          if (!(key in imported)) patch[key] = undefined;
        }
        return patch;
      });
      if (!saved) throw new Error("当前主题配置不可用");
      setNotice(
        `已导入 ${pendingImport.fileName}（${replaceMode ? "完整替换" : "合并导入"}）。`,
      );
      setPendingImport(null);
      setReplaceMode(false);
    } catch (cause) {
      setError(describeError(cause));
    } finally {
      setBusy(false);
    }
  };

  const handleSavePreset = () => {
    setError(null);
    setNotice(null);
    try {
      setPresets(saveThemePreset(presetName, rawSettings));
      setPresetName("");
      setNotice("已把当前已保存的主题设置存为浏览器本地预设。");
    } catch (cause) {
      setError(describeError(cause));
    }
  };

  const applyPreset = async () => {
    if (!pendingPreset || mutationBlocked) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await enqueueThemeSettingsWrite(
        queryClient,
        config,
        () => pendingPreset.settings,
      );
      if (!saved) throw new Error("当前主题配置不可用");
      setNotice(`已应用预设「${pendingPreset.name}」。`);
      setPendingPresetId(null);
    } catch (cause) {
      setError(describeError(cause));
    } finally {
      setBusy(false);
    }
  };

  const handleDeletePreset = (presetId: string) => {
    try {
      setPresets(deleteThemePreset(presetId));
      if (pendingPresetId === presetId) setPendingPresetId(null);
    } catch (cause) {
      setError(describeError(cause));
    }
  };

  const applyModuleReset = async () => {
    if (!pendingResetModule || mutationBlocked) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const patch = buildModuleResetPatch(pendingResetModule.id);
      const saved = await enqueueThemeSettingsWrite(queryClient, config, () => patch);
      if (!saved) throw new Error("当前主题配置不可用");
      setNotice(`已将「${pendingResetModule.label}」恢复为默认值。`);
      setPendingResetModuleId(null);
    } catch (cause) {
      setError(describeError(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <InstancePanel
      title="配置备份、预设与模块重置"
      description="导出或导入主题设置 JSON，保存浏览器本地预设，或只把某一类设置恢复默认值。导入和预设应用都经过串行写入队列，不会与正在进行的探针结果写入互相覆盖。"
      aside={<Download size={16} />}
    >
      <div className="flex flex-col gap-3">
        {blockedMessage && (
          <div className="rounded-lg border border-[color-mix(in_srgb,var(--status-warning)_30%,transparent)] px-3 py-2 text-[12px] text-[var(--status-warning)]">
            {blockedMessage}
          </div>
        )}
        {notice && (
          <div role="status" className="text-[12px] text-[var(--status-success)]">
            {notice}
          </div>
        )}
        {error && (
          <div role="alert" className="text-[12px] text-[var(--status-error)]">
            {error}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExport}
            disabled={busy}
            className="theme-manage-button is-compact"
          >
            <Download size={14} />
            导出设置 JSON
          </button>
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            disabled={busy}
            className="theme-manage-button is-compact"
          >
            <Upload size={14} />
            导入设置…
          </button>
          <input
            ref={importInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void handleImportFile(file);
            }}
          />
          <span className="text-[11px] text-[var(--text-tertiary)]">
            备份包含当前已保存的全部 theme_settings（含探针结果与配色键）。
          </span>
        </div>

        {pendingImport && pendingDiff && (
          <section
            className="surface-inset flex flex-col gap-2 px-3 py-3"
            aria-label="导入预览"
          >
            <div className="flex flex-wrap items-center gap-2 text-[12px]">
              <strong className="text-[var(--text-primary)]">导入预览</strong>
              <span className="text-[var(--text-secondary)]">
                {pendingImport.fileName}
              </span>
              <span className="text-[var(--text-tertiary)]">
                {formatDiff(pendingDiff, replaceMode)}
              </span>
            </div>
            {pendingImport.parsed.warnings.map((warning) => (
              <div key={warning} className="text-[11px] text-[var(--status-warning)]">
                {warning}
              </div>
            ))}
            {pendingDiff.changed.length + pendingDiff.added.length > 0 && (
              <div className="break-words text-[11px] leading-relaxed text-[var(--text-secondary)]">
                将更新：
                {[...pendingDiff.changed, ...pendingDiff.added].slice(0, 16).join("、")}
                {pendingDiff.changed.length + pendingDiff.added.length > 16
                  ? ` 等 ${pendingDiff.changed.length + pendingDiff.added.length} 项`
                  : ""}
              </div>
            )}
            <label className="flex cursor-pointer items-start gap-2 text-[11px] text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={replaceMode}
                disabled={mutationBlocked}
                onChange={(event) => setReplaceMode(event.target.checked)}
                className="mt-0.5 h-3.5 w-3.5 accent-[var(--accent-500)]"
              />
              <span>
                完整替换：删除备份中不存在的当前设置
                {pendingDiff.removed.length > 0 && !replaceMode
                  ? `（保留 ${pendingDiff.removed.length} 项当前独有设置）`
                  : ""}
              </span>
            </label>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void applyImport()}
                disabled={mutationBlocked}
                className="theme-manage-button is-primary is-compact"
              >
                <Save size={14} />
                {busy ? "导入中…" : "确认导入"}
              </button>
              <button
                type="button"
                onClick={() => setPendingImport(null)}
                disabled={busy}
                className="theme-manage-button is-compact"
              >
                取消
              </button>
            </div>
          </section>
        )}

        <section className="surface-inset flex flex-col gap-2 px-3 py-3">
          <div className="text-[12px] font-medium text-[var(--text-primary)]">
            浏览器本地预设
          </div>
          <p className="text-[11px] leading-relaxed text-[var(--text-tertiary)]">
            预设保存在当前浏览器的 localStorage 中，不会上传到服务器；换浏览器或清理站点数据后不保留。
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              maxLength={40}
              value={presetName}
              onChange={(event) => setPresetName(event.target.value)}
              placeholder="给当前设置起个预设名称"
              aria-label="预设名称"
              className="surface-inset min-w-[200px] flex-1 px-2.5 py-1.5 text-[12px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-tertiary)]"
            />
            <button
              type="button"
              onClick={handleSavePreset}
              disabled={busy || hasUnsavedChanges || !presetName.trim()}
              className="theme-manage-button is-compact disabled:opacity-45"
            >
              <Save size={14} />
              存为预设
            </button>
          </div>
          {presets.length > 0 ? (
            <ul className="flex flex-col gap-1.5">
              {presets.map((preset) => (
                <li
                  key={preset.id}
                  className="flex flex-wrap items-center gap-2 rounded-md border border-[var(--border-subtle)] px-2.5 py-2 text-[12px]"
                >
                  <strong className="text-[var(--text-primary)]">{preset.name}</strong>
                  <span className="text-[10px] tabular text-[var(--text-tertiary)]">
                    {formatPresetTime(preset.createdAt)}
                  </span>
                  <span className="ml-auto flex flex-wrap gap-2">
                    {pendingPresetId === preset.id ? (
                      <>
                        <button
                          type="button"
                          onClick={() => void applyPreset()}
                          disabled={mutationBlocked}
                          className="home-search-pill disabled:opacity-40"
                        >
                          {busy ? "应用中…" : "确认应用"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingPresetId(null)}
                          disabled={busy}
                          className="home-search-pill"
                        >
                          取消
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setPendingPresetId(preset.id)}
                        disabled={mutationBlocked}
                        className="home-search-pill disabled:opacity-40"
                      >
                        应用
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDeletePreset(preset.id)}
                      disabled={busy}
                      aria-label={`删除预设 ${preset.name}`}
                      className="home-search-pill"
                    >
                      <Trash2 size={12} />
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[11px] text-[var(--text-tertiary)]">
              还没有本地预设。先导出 JSON 做长期备份，再用预设快速切换常用配置。
            </p>
          )}
        </section>

        <section className="surface-inset flex flex-col gap-2 px-3 py-3">
          <div className="text-[12px] font-medium text-[var(--text-primary)]">
            按模块恢复默认
          </div>
          <p className="text-[11px] leading-relaxed text-[var(--text-tertiary)]">
            只覆盖所选模块的设置项，不影响其他模块；探测结果模块会清空全部已保存的探测结果，请先备份。
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            {THEME_SETTING_MODULES.map((module) => (
              <div
                key={module.id}
                className="rounded-md border border-[var(--border-subtle)] px-2.5 py-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <strong className="text-[12px] text-[var(--text-primary)]">
                    {module.label}
                  </strong>
                  <button
                    type="button"
                    onClick={() => setPendingResetModuleId(module.id)}
                    disabled={mutationBlocked}
                    className="home-search-pill disabled:opacity-40"
                  >
                    <RotateCcw size={12} />
                    恢复默认
                  </button>
                </div>
                <p className="mt-1 text-[10px] leading-relaxed text-[var(--text-tertiary)]">
                  {module.description}
                </p>
              </div>
            ))}
          </div>
          {pendingResetModule && (
            <div
              className="flex flex-wrap items-center gap-2 rounded-md border border-[color-mix(in_srgb,var(--status-warning)_30%,transparent)] px-2.5 py-2 text-[11px] text-[var(--status-warning)]"
              role="alertdialog"
              aria-label="确认恢复模块默认值"
            >
              <span>
                确认把「{pendingResetModule.label}」恢复为默认值？此操作会立即保存。
              </span>
              <button
                type="button"
                onClick={() => void applyModuleReset()}
                disabled={mutationBlocked}
                className="home-search-pill disabled:opacity-40"
              >
                {busy ? "恢复中…" : "确认恢复"}
              </button>
              <button
                type="button"
                onClick={() => setPendingResetModuleId(null)}
                disabled={busy}
                className="home-search-pill"
              >
                取消
              </button>
            </div>
          )}
        </section>
      </div>
    </InstancePanel>
  );
}
