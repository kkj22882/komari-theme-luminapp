import { AlertTriangle } from "lucide-react";
import { useKomariExecAvailability } from "@/hooks/useKomariExecAvailability";
import {
  clearExecDisabledClient,
  clearExecDisabledClients,
} from "@/services/komariExec";

/**
 * 远程执行不可用提示条：
 * - 服务端不支持 /api/admin/task/exec（404/405）时为整站级提示；
 * - 节点 agent 返回 “Remote control is disabled.” 时按节点记录并在此汇总。
 * 说明监控/Ping/历史不受影响，并给出各探测的降级路径。
 */
export interface ExecBlockedNoticeProps {
  /** 节点元数据，用于把被禁用节点 uuid 显示为节点名。 */
  nodes?: readonly { uuid: string; name?: string | null }[];
}

export function ExecBlockedNotice({ nodes }: ExecBlockedNoticeProps = {}) {
  const availability = useKomariExecAvailability();
  const disabledUuids = Object.keys(availability.disabledClients);
  const disabledCount = disabledUuids.length;
  const nodeName = (uuid: string) =>
    nodes?.find((node) => node.uuid === uuid)?.name?.trim() || uuid;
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
      {!serverBlocked && (
        <div className="flex flex-wrap items-center gap-2">
          <span>已标记节点（恢复远程控制后可点节点名重新纳入探测）：</span>
          {disabledUuids.map((uuid) => (
            <button
              key={uuid}
              type="button"
              className="theme-manage-button is-compact"
              title="清除该节点标记，重新纳入自动探测"
              onClick={() => clearExecDisabledClient(uuid)}
            >
              {nodeName(uuid)} ✕
            </button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        {serverBlocked && <span>最近一次原因：{availability.serverUnsupported?.reason}</span>}
        {!serverBlocked && disabledCount > 1 && (
          <button
            type="button"
            className="theme-manage-button is-compact"
            onClick={() => clearExecDisabledClients()}
          >
            清除全部节点标记
          </button>
        )}
      </div>
    </div>
  );
}
