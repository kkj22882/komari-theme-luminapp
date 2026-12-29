/**
 * 节点规格与环境摘要胶囊提炼工具。
 *
 * 用于替代缺失回程/解锁数据的卡片槽位（典型如中国大陆 VPS）：
 * - 槽位 1（对应回程行）：硬件规格（核数、内存、磁盘、虚拟化）
 * - 槽位 2（对应解锁行）：定位与运行环境（中国大陆标识、精简 CPU 型号、架构、内核）
 * 保证国内外节点混排时卡片视觉饱满、高度严丝合缝，不再出现透明空洞。
 */
import { getCountryCodeFromRegion } from "@/utils/geo";

export interface NodeSpecSource {
  region?: string | null;
  cpu_cores?: number | null;
  cpu_name?: string | null;
  mem_total?: number | null;
  disk_total?: number | null;
  virtualization?: string | null;
  arch?: string | null;
  kernel_version?: string | null;
  gpu_name?: string | null;
}

export interface NodeSpecBadge {
  key: string;
  /** 可选短前缀字（如「核 / 存 / 盘」），用于硬件胶囊行与回程行保持视觉同构。 */
  prefix?: string;
  label: string;
  title: string;
  tone: "cpu" | "mem" | "disk" | "virt" | "cn" | "neutral";
}

export type SpecBadgeDensity = "large" | "compact" | "mini";

const MIB = 1024 ** 2;
const GIB = 1024 ** 3;
const TIB = 1024 ** 4;

/** 紧凑容量格式化（8G / 512M / 1.5T），专为单行窄胶囊设计。 */
export function formatCompactCapacity(bytes: number | null | undefined): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes >= TIB) {
    const tb = bytes / TIB;
    return `${tb >= 10 || Number.isInteger(tb) ? Math.round(tb) : Number(tb.toFixed(1))}T`;
  }
  if (bytes >= GIB) {
    const gb = bytes / GIB;
    return `${gb >= 10 || Number.isInteger(gb) ? Math.round(gb) : Number(gb.toFixed(1))}G`;
  }
  const mb = Math.max(1, Math.round(bytes / MIB));
  return `${mb}M`;
}

/** 提炼精简可读的 CPU 型号简称（如 `AMD EPYC 7B13 64-Core Processor` → `EPYC 7B13`）。 */
export function shortenCpuName(raw: string | null | undefined): string {
  if (!raw) return "";
  const cleaned = raw
    .replace(/\(R\)|\(TM\)|®|™/gi, "")
    .replace(/@\s*[\d.]+\s*[GM]Hz/gi, "")
    .replace(/\b\d+-Core\b/gi, "")
    .replace(/\b(?:Processor|CPU|with\s+Radeon.*|Gen|th)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "";

  const epyc = cleaned.match(/EPYC\s+([A-Z0-9-]+)/i);
  if (epyc) return `EPYC ${epyc[1]}`;

  const xeon = cleaned.match(/Xeon(?:\s+(?:Platinum|Gold|Silver|Bronze|W|E\d|E))?\s+([A-Z]?\d[A-Z0-9-]*)/i);
  if (xeon) return `Xeon ${xeon[1]}`;

  const ryzen = cleaned.match(/Ryzen\s+\d\s+([A-Z0-9-]+)/i);
  if (ryzen) return `Ryzen ${ryzen[1]}`;

  const core = cleaned.match(/Core\s+(i[3579]-[A-Z0-9]+|Ultra\s+\d+\s+[A-Z0-9]+)/i);
  if (core) return core[1];

  const apple = cleaned.match(/Apple\s+(M\d+(?:\s+(?:Pro|Max|Ultra))?)/i);
  if (apple) return apple[1];

  const words = cleaned
    .replace(/^(Intel|AMD)\s+/i, "")
    .split(" ")
    .filter(Boolean);
  return words.slice(0, 2).join(" ").slice(0, 16);
}

/** 提炼精简 GPU 型号简称（如 `NVIDIA GeForce RTX 4090` → `RTX 4090`）。 */
export function shortenGpuName(raw: string | null | undefined): string {
  if (!raw) return "";
  const cleaned = raw
    .replace(/\(R\)|\(TM\)|®|™/gi, "")
    .replace(/\b(?:NVIDIA|AMD|Intel|Corporation|GeForce|Tesla|Radeon)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "";
  return cleaned.split(" ").slice(0, 2).join(" ").slice(0, 14);
}

/** 提炼精简内核版本（如 `6.1.0-21-amd64` → `Kernel 6.1`）。 */
export function shortenKernelVersion(raw: string | null | undefined): string {
  if (!raw) return "";
  const match = raw.trim().match(/^(\d+\.\d+)/);
  if (!match) return "";
  return `Linux ${match[1]}`;
}

function formatArch(raw: string | null | undefined, mini: boolean): string {
  if (!raw) return "";
  const lower = raw.trim().toLowerCase();
  if (!lower) return "";
  if (lower === "x86_64" || lower === "amd64") return mini ? "x64" : "x86_64";
  if (lower === "aarch64" || lower === "arm64") return "ARM64";
  return raw.trim().slice(0, 10);
}

function formatVirtualization(raw: string | null | undefined): string {
  if (!raw) return "";
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === "unknown" || trimmed.toLowerCase() === "none") {
    return "";
  }
  return trimmed.slice(0, 10);
}

/** 判断节点是否位于中国大陆。 */
export function isMainlandChinaNode(region: string | null | undefined): boolean {
  return getCountryCodeFromRegion(region) === "CN";
}

/**
 * 槽位 1 替代（无回程数据时）：生成硬件规格胶囊（核数 / 内存 / 磁盘 / 虚拟化）。
 */
export function buildNodeHardwareBadges(
  node: NodeSpecSource,
  density: SpecBadgeDensity = "large",
): NodeSpecBadge[] {
  const badges: NodeSpecBadge[] = [];

  if (node.cpu_cores && node.cpu_cores > 0) {
    const cpuDetail = node.cpu_name?.trim()
      ? `${node.cpu_cores} 核 · ${node.cpu_name.trim()}`
      : `${node.cpu_cores} 核`;
    badges.push({
      key: "cpu",
      prefix: "核",
      label: `${node.cpu_cores}C`,
      title: `CPU：${cpuDetail}`,
      tone: "cpu",
    });
  }

  const mem = formatCompactCapacity(node.mem_total);
  if (mem) {
    badges.push({
      key: "mem",
      prefix: "存",
      label: mem,
      title: `内存总量：${mem}`,
      tone: "mem",
    });
  }

  const disk = formatCompactCapacity(node.disk_total);
  if (disk) {
    badges.push({
      key: "disk",
      prefix: "盘",
      label: disk,
      title: `磁盘总量：${disk}`,
      tone: "disk",
    });
  }

  const virt = formatVirtualization(node.virtualization);
  if (virt) {
    badges.push({
      key: "virt",
      label: virt,
      title: `虚拟化：${virt}`,
      tone: "virt",
    });
  }

  const maxCount = density === "mini" ? 3 : 4;
  return badges.slice(0, maxCount);
}

/**
 * 槽位 2 替代（无解锁数据时）：生成定位与运行环境胶囊（中国大陆标识 + CPU + 架构 + 内核）。
 */
export function buildNodeRuntimeBadges(
  node: NodeSpecSource,
  density: SpecBadgeDensity = "large",
): NodeSpecBadge[] {
  const badges: NodeSpecBadge[] = [];
  const mini = density === "mini";

  if (isMainlandChinaNode(node.region)) {
    badges.push({
      key: "cn",
      label: mini ? "国内" : "中国大陆",
      title: "中国大陆节点（无需探测国际三网回程与流媒体解锁）",
      tone: "cn",
    });
  }

  const cpu = shortenCpuName(node.cpu_name);
  if (cpu) {
    badges.push({
      key: "cpu-model",
      label: cpu,
      title: `处理器：${node.cpu_name?.trim() || cpu}`,
      tone: "neutral",
    });
  }

  const arch = formatArch(node.arch, mini);
  if (arch) {
    badges.push({
      key: "arch",
      label: arch,
      title: `系统架构：${node.arch?.trim() || arch}`,
      tone: "neutral",
    });
  }

  const kernel = shortenKernelVersion(node.kernel_version);
  if (kernel && !mini) {
    badges.push({
      key: "kernel",
      label: kernel,
      title: `内核版本：${node.kernel_version?.trim() || kernel}`,
      tone: "neutral",
    });
  }

  const maxCount = density === "mini" ? 2 : density === "compact" ? 3 : 4;
  return badges.slice(0, maxCount);
}
