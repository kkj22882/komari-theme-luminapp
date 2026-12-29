/**
 * 首页 Ping 绑定误配置自检：
 * 识别绑定到首页卡片的私有地址 / 回环地址 / 链路本地地址，
 * 提示管理员避免把内网目标误当作公网线路展示。
 */
import type { AdminClient, PingTask } from "@/types/komari";
import {
  normalizeHomepagePingTaskBindings,
  type HomepagePingTaskBindings,
} from "@/utils/pingTasks";

export interface PingDiagnosticIssue {
  taskId: number;
  taskName: string;
  target: string;
  affectedClientNames: string[];
  reason: string;
}

function normalizeHostFromTarget(target: string): string {
  const trimmed = target.trim();
  if (!trimmed) return "";
  // 裸 IPv6（如 fe80::1 / ::1，不含 scheme 与方括号）直接保留完整地址
  if (!trimmed.includes("://") && !trimmed.startsWith("[") && (trimmed.match(/:/g)?.length ?? 0) >= 2) {
    return trimmed.split("%")[0].toLowerCase();
  }
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
    ? trimmed
    : `http://${trimmed}`;
  try {
    const url = new URL(withScheme);
    return url.hostname.replace(/^\[(.*)\]$/, "$1").toLowerCase();
  } catch {
    const withoutPort = trimmed.replace(/^\[(.*)\](?::\d+)?$/, "$1");
    return withoutPort.split(":")[0]?.toLowerCase() ?? "";
  }
}

function classifyRestrictedIPv4(host: string): string | null {
  const parts = host.split(".").map((part) => Number(part));
  if (
    parts.length !== 4 ||
    parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)
  ) {
    return null;
  }
  const [a, b] = parts;
  if (a === 127) return "回环地址 (127.0.0.0/8)";
  if (a === 0) return "未指定地址 (0.0.0.0/8)";
  if (a === 10) return "RFC1918 私有内网 (10.0.0.0/8)";
  if (a === 172 && b >= 16 && b <= 31) return "RFC1918 私有内网 (172.16.0.0/12)";
  if (a === 192 && b === 168) return "RFC1918 私有内网 (192.168.0.0/16)";
  if (a === 169 && b === 254) return "链路本地地址 (169.254.0.0/16)";
  if (a >= 224) return "组播或保留网段";
  return null;
}

export function classifyRestrictedPingTarget(target: string): string | null {
  const host = normalizeHostFromTarget(target);
  if (!host) return null;
  if (host === "localhost" || host.endsWith(".localhost")) {
    return "本机回环域名 (localhost)";
  }
  const ipv4Reason = classifyRestrictedIPv4(host);
  if (ipv4Reason) return ipv4Reason;

  const compact = host.replace(/^0+:/, ":");
  if (compact === "::1" || compact === "0:0:0:0:0:0:0:1") {
    return "IPv6 回环地址 (::1)";
  }
  if (/^f[cd][0-9a-f]{0,2}:/i.test(host)) {
    return "IPv6 唯一本地私有地址 (fc00::/7)";
  }
  if (/^fe[89ab][0-9a-f]:/i.test(host)) {
    return "IPv6 链路本地地址 (fe80::/10)";
  }
  return null;
}

export function isRestrictedPingTarget(target: string): boolean {
  return classifyRestrictedPingTarget(target) !== null;
}

export function diagnoseHomepagePingBindings({
  tasks,
  bindings,
  multiPingTaskIds = [],
  clients = [],
}: {
  tasks: readonly PingTask[];
  bindings: HomepagePingTaskBindings;
  multiPingTaskIds?: readonly number[];
  clients?: readonly Pick<AdminClient, "uuid" | "name">[];
}): PingDiagnosticIssue[] {
  const normalizedBindings = normalizeHomepagePingTaskBindings(bindings);
  const taskById = new Map(tasks.map((task) => [task.id, task]));
  const clientNameByUuid = new Map(clients.map((c) => [c.uuid, c.name || c.uuid]));
  const boundTaskIds = new Map<number, Set<string>>();

  for (const [taskIdStr, uuids] of Object.entries(normalizedBindings)) {
    const taskId = Number(taskIdStr);
    if (!Number.isInteger(taskId) || taskId <= 0) continue;
    const set = boundTaskIds.get(taskId) ?? new Set<string>();
    for (const uuid of uuids) set.add(uuid);
    boundTaskIds.set(taskId, set);
  }

  for (const taskId of multiPingTaskIds) {
    if (!Number.isInteger(taskId) || taskId <= 0) continue;
    if (!boundTaskIds.has(taskId)) {
      boundTaskIds.set(taskId, new Set<string>());
    }
  }

  const issues: PingDiagnosticIssue[] = [];
  for (const [taskId, uuids] of boundTaskIds.entries()) {
    const task = taskById.get(taskId);
    if (!task?.target) continue;
    const reason = classifyRestrictedPingTarget(task.target);
    if (!reason) continue;
    const affectedClientNames = [...uuids].map(
      (uuid) => clientNameByUuid.get(uuid) ?? uuid,
    );
    issues.push({
      taskId,
      taskName: task.name || `任务 #${taskId}`,
      target: task.target,
      affectedClientNames,
      reason,
    });
  }

  return issues;
}
