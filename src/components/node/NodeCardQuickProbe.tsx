import { useEffect, useRef, useState, type MouseEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Clapperboard, Loader2, Radar, Route, ShieldCheck } from "lucide-react";
import { clsx } from "clsx";
import { useAuth } from "@/hooks/useAuth";
import { saveLatestThemeSettingsPatch, usePublicConfig } from "@/hooks/usePublicConfig";
import { useThemeSettings } from "@/hooks/useThemeSettings";
import { useRouteCity } from "@/hooks/useRouteCity";
import { mergeRouteProbeCityResults } from "@/utils/routeProbeResults";
import { mergeIpPurityResults } from "@/utils/ipPurity";
import { normalizeThemeSettings } from "@/utils/themeSettings";

type QuickProbeKind = "route" | "unlock" | "purity";

const CITY_LABELS = {
  beijing: "北京",
  shanghai: "上海",
  guangzhou: "广东",
} as const;

function NodeCardQuickProbeMenu({
  uuid,
  nodeName,
  online,
  running,
  feedback,
  onRun,
}: {
  uuid: string;
  nodeName: string;
  online: boolean | null;
  running: QuickProbeKind | null;
  feedback: { tone: "ok" | "err"; text: string } | null;
  onRun: (kind: QuickProbeKind, event: MouseEvent<HTMLButtonElement>) => void;
}) {
  const { city } = useRouteCity();

  return (
    <div
      className="node-quick-probe-menu"
      role="menu"
      aria-label={`${nodeName} 快捷检测`}
      data-node-uuid={uuid}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      <div className="node-quick-probe-title">单节点重测</div>
      <button
        type="button"
        role="menuitem"
        disabled={Boolean(running) || online === false}
        onClick={(event) => onRun("route", event)}
        className="node-quick-probe-item"
      >
        <Route size={13} />
        <span>三网回程（{CITY_LABELS[city]}）</span>
      </button>
      <button
        type="button"
        role="menuitem"
        disabled={Boolean(running) || online === false}
        onClick={(event) => onRun("unlock", event)}
        className="node-quick-probe-item"
      >
        <Clapperboard size={13} />
        <span>双栈 IP 解锁</span>
      </button>
      <button
        type="button"
        role="menuitem"
        disabled={Boolean(running) || online === false}
        onClick={(event) => onRun("purity", event)}
        className="node-quick-probe-item"
      >
        <ShieldCheck size={13} />
        <span>双栈 IP 纯净度</span>
      </button>
      {online === false && (
        <div className="node-quick-probe-note is-err">节点离线，暂无法发起探测</div>
      )}
      {feedback && (
        <div className={clsx("node-quick-probe-note", feedback.tone === "ok" ? "is-ok" : "is-err")}>
          {feedback.text}
        </div>
      )}
    </div>
  );
}

function NodeCardQuickProbeControl({
  uuid,
  nodeName,
  online,
  className,
}: {
  uuid: string;
  nodeName: string;
  online: boolean | null;
  className?: string;
}) {
  const queryClient = useQueryClient();
  const { data: publicConfig } = usePublicConfig();
  const themeSettings = useThemeSettings();
  const { city } = useRouteCity();
  const [open, setOpen] = useState(false);
  const [running, setRunning] = useState<QuickProbeKind | null>(null);
  const [feedback, setFeedback] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("pointerdown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  const handleToggle = (event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setOpen((prev) => !prev);
  };

  const runProbe = async (kind: QuickProbeKind, event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (running) return;
    setRunning(kind);
    setFeedback(null);
    try {
      if (kind === "route") {
        // 按需懒加载远程探测脚本，彻底避免首页首屏打包探测引擎代码
        const { collectRouteProbeResults, runNativeRouteProbeBatch } = await import(
          "@/services/routeProbe"
        );
        const batch = await runNativeRouteProbeBatch([uuid], city);
        const collected = collectRouteProbeResults(batch);
        if (!collected[uuid]) {
          throw new Error("未返回有效回程结果");
        }
        await saveLatestThemeSettingsPatch(queryClient, publicConfig, (current) => {
          const normalized = normalizeThemeSettings(current);
          return {
            routeProbeResults: mergeRouteProbeCityResults(
              normalized.routeProbeResults,
              city,
              collected,
            ),
            routeProbeLastRunAt: Date.now(),
          };
        });
        if (mountedRef.current) {
          setFeedback({ tone: "ok", text: `${CITY_LABELS[city]}回程已更新` });
        }
      } else if (kind === "unlock") {
        const { runNativeUnlockProbe } = await import("@/services/unlockTest");
        const report = await runNativeUnlockProbe([uuid], {
          platforms: themeSettings.unlockBadgePlatforms,
        });
        const tag = report.updatedResults[uuid];
        if (!tag) {
          const outcome = report.outcomes[0];
          throw new Error(outcome?.error || "解锁检测未返回有效结果");
        }
        await saveLatestThemeSettingsPatch(queryClient, publicConfig, (current) => {
          const normalized = normalizeThemeSettings(current);
          return {
            unlockResults: { ...normalized.unlockResults, [uuid]: tag },
            unlockProbeLastRunAt: report.measuredAt,
          };
        });
        if (mountedRef.current) {
          setFeedback({ tone: "ok", text: "双栈解锁已更新" });
        }
      } else {
        const { runNativeIpPurityProbe } = await import("@/services/ipPurityProbe");
        const report = await runNativeIpPurityProbe({ clients: [uuid] });
        const record = report.updatedResults[uuid];
        if (!record) {
          const outcome = report.outcomes[0];
          throw new Error(outcome?.error || "纯净度检测未返回有效结果");
        }
        await saveLatestThemeSettingsPatch(queryClient, publicConfig, (current) => {
          const normalized = normalizeThemeSettings(current);
          return {
            ipPurityResults: mergeIpPurityResults(normalized.ipPurityResults, {
              [uuid]: record,
            }),
            ipPurityProbeLastRunAt: report.measuredAt,
          };
        });
        if (mountedRef.current) {
          setFeedback({ tone: "ok", text: "双栈纯净度已更新" });
        }
      }
    } catch (cause) {
      if (!mountedRef.current) return;
      if (cause instanceof Error && cause.name === "KomariExecTwoFactorError") {
        setFeedback({ tone: "err", text: "需 2FA 验证，请前往主题设置页操作" });
      } else {
        const message =
          cause instanceof Error && cause.message.trim()
            ? cause.message.trim()
            : "检测失败";
        setFeedback({ tone: "err", text: message });
      }
    } finally {
      if (mountedRef.current) setRunning(null);
    }
  };

  return (
    <div ref={rootRef} className="node-quick-probe-wrap">
      <button
        type="button"
        onClick={handleToggle}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={`快捷检测 ${nodeName}`}
        title={running ? "正在检测本节点…" : "管理员快捷单点检测（回程 / 解锁 / 纯净度）"}
        className={clsx(
          "node-quick-probe-trigger",
          running && "is-running",
          open && "is-open",
          className,
        )}
      >
        {running ? <Loader2 size={14} className="animate-spin" /> : <Radar size={14} />}
      </button>

      {open && (
        <NodeCardQuickProbeMenu
          uuid={uuid}
          nodeName={nodeName}
          online={online}
          running={running}
          feedback={feedback}
          onRun={(kind, event) => void runProbe(kind, event)}
        />
      )}
    </div>
  );
}

/** 极薄外壳：未登录访客立即短路 return null，零多余 Hook 与状态开销。 */
export function NodeCardQuickProbe(props: {
  uuid: string;
  nodeName: string;
  online: boolean | null;
  className?: string;
}) {
  const { data: me } = useAuth();
  if (!me?.logged_in) return null;
  return <NodeCardQuickProbeControl {...props} />;
}
