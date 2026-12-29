import { useSyncExternalStore } from "react";
import { AlertTriangle } from "lucide-react";
import {
  clearKomariExecBlock,
  getKomariExecBlock,
  subscribeKomariExecBlock,
  type KomariExecBlockState,
} from "@/services/komariExec";

/** 订阅“远程执行不可用”状态；SSR / 无 localStorage 环境返回 null。 */
export function useKomariExecBlock(): KomariExecBlockState | null {
  return useSyncExternalStore(
    subscribeKomariExecBlock,
    getKomariExecBlock,
    () => null,
  );
}

/**
 * 远程执行不可用提示条（节点 agent --disable-web-ssh、服务端不支持 /api/admin/task/exec，
 * 或在线节点连续整轮超时都会触发）。提醒管理员原生探测依赖远程执行，并给出降级路径。
 */
export function ExecBlockedNotice() {
  const block = useKomariExecBlock();
  if (!block) return null;
  return (
    <div
      role="status"
      className="surface-inset flex flex-col gap-2 border border-amber-500/40 px-4 py-3 text-[12px] leading-relaxed text-[var(--text-secondary)]"
    >
      <div className="flex items-center gap-2 font-medium text-[var(--text-primary)]">
        <AlertTriangle size={14} aria-hidden />
        远程执行不可用：原生解锁 / 回程 / 去程 / IP 纯净度检测已暂停自动运行
      </div>
      <p>
        节点没有响应 Komari 远程执行（常见于 agent 启动参数带
        <code className="mx-1">--disable-web-ssh</code>，或服务端未开放
        <code className="mx-1">/api/admin/task/exec</code>
        ）。节点监控、Ping 任务、历史图表不受影响。
      </p>
      <p>
        替代方案：IP 解锁改用节点标签
        <code className="mx-1">unlock:</code>
        或下方「按节点手动配置」；三网回程可安装 Transit Route Probe 插件与节点助手；去程与 IP
        纯净度暂无替代，可在「告警阈值与自动探测调度」里关闭对应自动探测。
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <span>最近一次原因：{block.reason}</span>
        <button
          type="button"
          className="theme-manage-button is-compact"
          onClick={() => clearKomariExecBlock()}
        >
          知道了，下次手动检测时重试
        </button>
      </div>
    </div>
  );
}
