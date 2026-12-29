import { useEffect, useMemo, useState } from "react";
import { BellRing, RefreshCw, Trash2 } from "lucide-react";
import {
  DEFAULT_ALERT_THRESHOLD_CONFIG,
  normalizeAlertMaintenanceNodes,
  type AlertThresholdConfig,
  type AlertThresholdOverride,
  type AlertThresholdOverrides,
  type ProbeAutoIntervals,
  type ProbeAutoKind,
  type ProbeAutoMissingOnly,
  type ProbeAutoToggles,
} from "@/utils/alertSettings";

export interface AlertAutomationDraft {
  routeProbeAutoEnabled: boolean;
  alertThresholds: AlertThresholdConfig;
  alertThresholdOverrides: AlertThresholdOverrides;
  alertMaintenanceNodes: string[];
  probeAutoEnabled: ProbeAutoToggles;
  probeAutoIntervalHours: ProbeAutoIntervals;
  probeAutoMissingOnly: ProbeAutoMissingOnly;
  probeAutoCooldownMinutes: number;
}

interface AutomatedNode {
  uuid: string;
  name?: string;
  group?: string | null;
}

const THRESHOLD_FIELDS: Array<{
  key: keyof AlertThresholdConfig;
  label: string;
  unit: string;
  min: number;
  max: number;
}> = [
  { key: "cpuPct", label: "CPU 使用率", unit: "%", min: 1, max: 100 },
  { key: "memoryPct", label: "内存使用率", unit: "%", min: 1, max: 100 },
  { key: "diskPct", label: "磁盘使用率", unit: "%", min: 1, max: 100 },
  { key: "trafficRemainPct", label: "剩余流量", unit: "%", min: 0, max: 99 },
  { key: "expireDays", label: "到期提前", unit: "天", min: 0, max: 365 },
  { key: "hysteresisPct", label: "滞回宽度", unit: "%", min: 0, max: 50 },
  { key: "staleMinutes", label: "上报停滞", unit: "分钟", min: 1, max: 1440 },
];

const PROBE_AUTO_ROWS: Array<{
  kind: ProbeAutoKind;
  label: string;
  desc: string;
}> = [
  {
    kind: "route",
    label: "回程路由（三网）",
    desc: "沿用现有回程自动探测：在线、非中国大陆、非 Windows 节点按下方间隔补测过期或缺失的结果；开启「仅补缺失结果」时只测从未探测的节点。",
  },
  {
    kind: "outbound",
    label: "去程路由",
    desc: "仅对已配置的去程探测源运行，需源与目标均在线且目标有公网 IPv4；未配置源时自动跳过。",
  },
  {
    kind: "unlock",
    label: "流媒体解锁",
    desc: "对在线节点运行，平台取自「解锁徽标平台」设置；不携带 2FA 验证码，需要时静默跳过。",
  },
  {
    kind: "ipPurity",
    label: "IP 纯净度",
    desc: "对在线节点运行（不带第三方 API Key）；需要 2FA 时静默跳过。",
  },
];

function numberValue(value: string): number {
  if (value.trim() === "") return 0;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
}

/**
 * 告警阈值（全局 + 节点/分组覆盖 + 维护名单）与自动探测调度设置。
 * 纯受控组件：所有改动通过 onPatch 写回 ThemeManage 的表单草稿，随“保存”一起提交。
 */
export function AlertAutomationSettings({
  draft,
  nodes,
  onPatch,
}: {
  draft: AlertAutomationDraft;
  nodes: ReadonlyArray<AutomatedNode>;
  onPatch: <K extends keyof AlertAutomationDraft>(
    key: K,
    value: AlertAutomationDraft[K],
  ) => void;
}) {
  const [maintenanceText, setMaintenanceText] = useState(() =>
    draft.alertMaintenanceNodes.join("\n"),
  );
  useEffect(() => {
    const fromProp = draft.alertMaintenanceNodes.join("\n");
    setMaintenanceText((current) => {
      const normalizedCurrent = normalizeAlertMaintenanceNodes(current);
      const same =
        normalizedCurrent.length === draft.alertMaintenanceNodes.length &&
        normalizedCurrent.every(
          (item, index) => item === draft.alertMaintenanceNodes[index],
        );
      return same ? current : fromProp;
    });
  }, [draft.alertMaintenanceNodes]);

  const groups = useMemo(
    () =>
      Array.from(
        new Set(
          nodes
            .map((node) => (node.group ?? "").trim())
            .filter((group): group is string => group.length > 0),
        ),
      ).sort((left, right) => left.localeCompare(right, "zh-CN")),
    [nodes],
  );
  const sortedNodes = useMemo(
    () =>
      [...nodes].sort((left, right) =>
        (left.name || left.uuid).localeCompare(right.name || right.uuid, "zh-CN"),
      ),
    [nodes],
  );
  const overrideEntries = useMemo(
    () => Object.entries(draft.alertThresholdOverrides),
    [draft.alertThresholdOverrides],
  );

  const patchOverride = (
    target: string,
    patch: AlertThresholdOverride | null,
  ) => {
    const next: AlertThresholdOverrides = { ...draft.alertThresholdOverrides };
    if (patch === null) {
      delete next[target];
    } else {
      next[target] = patch;
    }
    onPatch("alertThresholdOverrides", next);
  };

  const addOverride = () => {
    const candidates = [
      ...groups.map((group) => `group:${group}`),
      ...sortedNodes.map((node) => node.uuid),
    ];
    const target = candidates.find(
      (candidate) => !(candidate in draft.alertThresholdOverrides),
    );
    if (!target) return;
    onPatch("alertThresholdOverrides", {
      ...draft.alertThresholdOverrides,
      [target]: {},
    });
  };

  const renameOverride = (from: string, to: string) => {
    if (!to || to === from || to in draft.alertThresholdOverrides) return;
    const next: AlertThresholdOverrides = {};
    for (const [key, value] of Object.entries(draft.alertThresholdOverrides)) {
      next[key === from ? to : key] = value;
    }
    onPatch("alertThresholdOverrides", next);
  };

  const setOverrideField = (
    target: string,
    field: keyof AlertThresholdConfig,
    raw: string,
  ) => {
    const current: AlertThresholdOverride = {
      ...(draft.alertThresholdOverrides[target] ?? {}),
    };
    if (raw.trim() === "") {
      delete current[field];
    } else {
      const numeric = Number(raw);
      if (!Number.isFinite(numeric)) return;
      current[field] = numeric;
    }
    patchOverride(target, current);
  };

  const probeEnabled = (kind: ProbeAutoKind): boolean =>
    kind === "route" ? draft.routeProbeAutoEnabled : draft.probeAutoEnabled[kind];

  const setProbeEnabled = (kind: ProbeAutoKind, enabled: boolean) => {
    if (kind === "route") onPatch("routeProbeAutoEnabled", enabled);
    else onPatch("probeAutoEnabled", { ...draft.probeAutoEnabled, [kind]: enabled });
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-start gap-2 text-[11px] leading-relaxed text-[var(--text-tertiary)]">
        <BellRing size={14} className="mt-0.5 shrink-0" />
        <p>
          告警阈值保存后立即对之后采集的实时指标生效；已有活动事件不会重写消息，但命中条件变化后会自然恢复或重新触发。
          存在即可触发、恢复才解除的滞回宽度越大越不容易抖动；设为 0 表示到达阈值即刻解除。
        </p>
      </div>

      <div>
        <h4 className="mb-2 text-[12px] font-medium text-[var(--text-secondary)]">
          全局告警阈值
        </h4>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {THRESHOLD_FIELDS.map((field) => (
            <label key={field.key} className="flex flex-col gap-1">
              <span className="text-[11px] text-[var(--text-tertiary)]">
                {field.label}
                <span className="ml-1 text-[10px] opacity-70">({field.unit})</span>
              </span>
              <input
                type="number"
                min={field.min}
                max={field.max}
                step={1}
                value={draft.alertThresholds[field.key]}
                onChange={(event) =>
                  onPatch("alertThresholds", {
                    ...draft.alertThresholds,
                    [field.key]: numberValue(event.target.value),
                  })
                }
                className="surface-inset px-2 py-1.5 text-[12px] tabular outline-none"
              />
            </label>
          ))}
        </div>
        <p className="mt-2 text-[11px] text-[var(--text-tertiary)]">
          CPU / 内存 / 磁盘为“使用率达到即告警”，流量为“剩余低于即告警”。
          默认值：{DEFAULT_ALERT_THRESHOLD_CONFIG.cpuPct}% / {DEFAULT_ALERT_THRESHOLD_CONFIG.memoryPct}% /{" "}
          {DEFAULT_ALERT_THRESHOLD_CONFIG.diskPct}% / 剩余{" "}
          {DEFAULT_ALERT_THRESHOLD_CONFIG.trafficRemainPct}% / 提前{" "}
          {DEFAULT_ALERT_THRESHOLD_CONFIG.expireDays} 天 / 滞回{" "}
          {DEFAULT_ALERT_THRESHOLD_CONFIG.hysteresisPct}% / 停滞{" "}
          {DEFAULT_ALERT_THRESHOLD_CONFIG.staleMinutes} 分钟。
        </p>
      </div>

      <div>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-[12px] font-medium text-[var(--text-secondary)]">
            节点 / 分组阈值覆盖
            <span className="ml-2 text-[11px] font-normal text-[var(--text-tertiary)]">
              留空 = 继承全局；节点级覆盖优先于分组级
            </span>
          </h4>
          <button
            type="button"
            onClick={addOverride}
            className="home-search-pill"
          >
            添加覆盖规则
          </button>
        </div>
        {overrideEntries.length === 0 ? (
          <div className="surface-inset px-3 py-2.5 text-[12px] text-[var(--text-tertiary)]">
            还没有覆盖规则，所有节点使用全局阈值。
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {overrideEntries.map(([target, override]) => (
              <div
                key={target}
                className="surface-inset flex flex-col gap-2 px-3 py-2.5"
              >
                <div className="flex items-center gap-2">
                  <select
                    aria-label="覆盖目标"
                    value={target}
                    onChange={(event) => renameOverride(target, event.target.value)}
                    className="surface-inset min-w-0 flex-1 px-2 py-1.5 text-[12px] outline-none"
                  >
                    {!target.startsWith("group:") &&
                      !nodes.some((node) => node.uuid === target) && (
                        <option value={target}>{target}</option>
                      )}
                    {target.startsWith("group:") && (
                      <option value={target}>{target.slice(6)}（分组）</option>
                    )}
                    <optgroup label="分组">
                      {groups.map((group) => {
                        const value = `group:${group}`;
                        return (
                          <option
                            key={value}
                            value={value}
                            disabled={value !== target && value in draft.alertThresholdOverrides}
                          >
                            {group}（分组）
                          </option>
                        );
                      })}
                    </optgroup>
                    <optgroup label="节点">
                      {sortedNodes.map((node) => (
                        <option
                          key={node.uuid}
                          value={node.uuid}
                          disabled={
                            node.uuid !== target && node.uuid in draft.alertThresholdOverrides
                          }
                        >
                          {node.name || node.uuid}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                  <button
                    type="button"
                    onClick={() => patchOverride(target, null)}
                    className="control-button grid h-7 w-7 shrink-0 place-items-center"
                    aria-label={`删除 ${target} 的覆盖规则`}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
                  {THRESHOLD_FIELDS.map((field) => (
                    <label key={field.key} className="flex flex-col gap-1">
                      <span className="text-[10px] text-[var(--text-tertiary)]">
                        {field.label}
                      </span>
                      <input
                        type="number"
                        min={field.min}
                        max={field.max}
                        step={1}
                        placeholder="继承"
                        aria-label={`${field.label}覆盖值（${field.unit}）`}
                        value={override[field.key] ?? ""}
                        onChange={(event) =>
                          setOverrideField(target, field.key, event.target.value)
                        }
                        className="surface-inset px-2 py-1 text-[11px] tabular outline-none"
                      />
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div>
        <h4 className="mb-2 text-[12px] font-medium text-[var(--text-secondary)]">
          维护节点（不参与告警）
        </h4>
        <textarea
          value={maintenanceText}
          onChange={(event) => {
            setMaintenanceText(event.target.value);
            onPatch("alertMaintenanceNodes", normalizeAlertMaintenanceNodes(event.target.value));
          }}
          placeholder="每行一个节点名称或 UUID，也可以用逗号分隔"
          className="surface-inset min-h-[72px] w-full resize-y px-3 py-2 text-[12px] outline-none"
        />
        <p className="mt-1 text-[11px] text-[var(--text-tertiary)]">
          维护中的节点会跳过实时判定；原先活动的告警条件会随之恢复。清除后重新开始监控。
        </p>
      </div>

      <div className="border-t border-[var(--border-subtle)] pt-4">
        <div className="mb-2 flex items-center gap-2">
          <RefreshCw size={14} className="text-[var(--text-tertiary)]" />
          <h4 className="text-[12px] font-medium text-[var(--text-secondary)]">
            自动探测调度
          </h4>
        </div>
        <div className="mb-2 flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-[11px] text-[var(--text-tertiary)]">
              冷却时间（分钟）
            </span>
            <input
              type="number"
              min={1}
              max={1440}
              value={draft.probeAutoCooldownMinutes}
              onChange={(event) =>
                onPatch("probeAutoCooldownMinutes", numberValue(event.target.value))
              }
              className="surface-inset w-28 px-2 py-1.5 text-[12px] tabular outline-none"
            />
          </label>
          <p className="min-w-0 flex-1 text-[11px] leading-relaxed text-[var(--text-tertiary)]">
            仅在登录管理员、页面可见且节点数据已就绪时自动运行；失败会指数退避（10 分钟起，最长 2 小时），
            需要 2FA 验证时静默跳过并在下一步重试。探测历史与下次运行时间见下方“探针运营中心”。
          </p>
        </div>
        <div className="flex flex-col gap-2">
          {PROBE_AUTO_ROWS.map((row) => (
            <div
              key={row.kind}
              className="surface-inset flex flex-col gap-2 px-3 py-2.5"
            >
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <label className="flex min-w-[200px] flex-1 items-start gap-2">
                  <input
                    type="checkbox"
                    checked={probeEnabled(row.kind)}
                    onChange={(event) =>
                      setProbeEnabled(row.kind, event.target.checked)
                    }
                    className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent-500)]"
                  />
                  <span className="min-w-0">
                    <span className="block text-[12px] font-medium text-[var(--text-primary)]">
                      {row.label}
                    </span>
                    <span className="mt-0.5 block text-[11px] leading-relaxed text-[var(--text-tertiary)]">
                      {row.desc}
                    </span>
                  </span>
                </label>
                <label className="flex items-center gap-1.5 text-[11px] text-[var(--text-tertiary)]">
                  间隔
                  <input
                    type="number"
                    min={1}
                    max={168}
                    value={draft.probeAutoIntervalHours[row.kind]}
                    onChange={(event) =>
                      onPatch("probeAutoIntervalHours", {
                        ...draft.probeAutoIntervalHours,
                        [row.kind]: numberValue(event.target.value),
                      })
                    }
                    className="surface-inset w-16 px-2 py-1 text-[12px] tabular outline-none"
                  />
                  小时
                </label>
                <label className="flex items-center gap-1.5 text-[11px] text-[var(--text-tertiary)]">
                  <input
                    type="checkbox"
                    checked={draft.probeAutoMissingOnly[row.kind]}
                    onChange={(event) =>
                      onPatch("probeAutoMissingOnly", {
                        ...draft.probeAutoMissingOnly,
                        [row.kind]: event.target.checked,
                      })
                    }
                    className="h-3.5 w-3.5 accent-[var(--accent-500)]"
                  />
                  仅补缺失结果
                </label>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
