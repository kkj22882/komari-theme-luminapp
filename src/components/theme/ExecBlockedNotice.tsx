import { AlertTriangle } from "lucide-react";
import { useKomariExecAvailability } from "@/hooks/useKomariExecAvailability";
import { clearExecDisabledClients } from "@/services/komariExec";

/**
 * 远程执行不可用提示条：
 * - 服务端不支持 /api/admin/task/exec（404/405）时为整站级提示；
 * - 节点 agent 返回 “Remote control is disabled.” 时按节点记录并在此汇总。
 * 说明监控/Ping/历史不受影响，并给出各探测的降级路径。
 */
export function ExecBlockedNotice() {
  const availability = useKomariExecAvailability();
  const disabledCount = Object.keys(availability.disabledClients).length;
  const serverBlocked = availability.serverUnsupported !== null;
  if (!serverBlocked && disabledCount === 0) return null;

  return (
    <div
      role="status"
      className="surface-inset flex flex-col gap-2 border border-amber-500/40 px-4 py-3 text-[12px] leading-relaxed text-[var(--text-secondary)]"
    >
      <div className="flex items-center gap-2 font-medium text-[var(--text-primary)]">
        <AlertTriangle size={14} aria-hidden />
        {serverBlocked
          ? "服务端不支持远程执行接口：原生解锁 / 回程 / 去程 / IP 纯净度检测已暂停自动运行"
          : `${disabledCount} 台节点已禁用远程执行（--disable-web-ssh）：这些节点的原生解锁 / 回程 / 去程 / IP 纯净度检测已暂停自动运行`}
      </div>
      <p>
        节点监控、Ping 任务、历史图表不受影响。
        {serverBlocked
          ? "服务端返回了不支持 /api/admin/task/exec 的响应，需升级后端或换用插件方案。"
          : "未被禁用的节点仍会照常自动探测，无需关闭整体自动探测。"}
      </p>
      <p>
        替代方案：IP 解锁改用节点标签
        <code className="mx-1">unlock:</code>
        或下方「按节点手动配置」；三网回程可安装 Transit Route Probe 插件与节点助手；去程与 IP
        纯净度暂无替代，可对这些节点忽略其结果。
      </p>
      <div className="flex flex-wrap items-center gap-3">
        {serverBlocked && <span>最近一次原因：{availability.serverUnsupported?.reason}</span>}
        {!serverBlocked && (
          <button
            type="button"
            className="theme-manage-button is-compact"
            onClick={() => clearExecDisabledClients()}
          >
            我知道了，清除节点标记（手动检测时重新验证）
          </button>
        )}
      </div>
    </div>
  );
}
