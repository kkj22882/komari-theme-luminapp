/**
 * 单台 VPS 独立测评报告生成器（HTML / 打印 PDF）：
 * - 隐私脱敏：绝不输出原始 IPv4 / IPv6 地址，仅展示地区、硬件、ASN、回程、解锁与纯净度证据。
 * - 零外部依赖：生成的 HTML 内联完整样式，支持离线直接打开及浏览器「打印 → 另存为 PDF」。
 */
import type { NodeInfo, NodeMetrics, PingRecord, PingTask } from "@/types/komari";
import type { IpPurityEntry, NodeIpPurityRecord } from "@/utils/ipPurity";
import {
  IP_PURITY_DATABASE_LABELS,
  ipPurityLevelLabel,
  ipPurityNativeLabel,
  ipPurityUsageLabel,
} from "@/utils/ipPurity";
import type { RouteProbeCityResults } from "@/utils/themeSettings";
import { parseTransitRoute, type TransitCarrier } from "@/utils/transitRoute";
import {
  OUTBOUND_CARRIER_ROLE_LABELS,
  type OutboundRouteEntry,
} from "@/utils/outboundRoute";
import {
  resolveNodeUnlockState,
  type UnlockEntry,
} from "@/utils/unlockBadges";
import { summarizePingRecords } from "@/components/instance/PingChart";
import { detectPingAnomalyEvents } from "@/utils/pingEvents";
import { formatBytes, formatByteRate, formatUptimeDays } from "@/utils/format";
import {
  describeDisplayTimeZone,
  formatDisplayDateTime,
  type DisplayTimeZone,
} from "@/utils/timeDisplay";

export type ResolvedUnlockSnapshot = ReturnType<typeof resolveNodeUnlockState>;

export interface InstanceReportPayload {
  siteName?: string;
  node: NodeInfo;
  metrics?: NodeMetrics | null;
  routeResults?: RouteProbeCityResults;
  outboundRoutes?: readonly OutboundRouteEntry[];
  unlockState?: ResolvedUnlockSnapshot;
  ipPurity?: NodeIpPurityRecord | null;
  pingTasks?: readonly PingTask[];
  pingRecords?: readonly PingRecord[];
  pingHours?: number;
  timeZone?: DisplayTimeZone;
  generatedAt?: number;
}

const CITY_LABELS: Record<"beijing" | "shanghai" | "guangzhou", string> = {
  beijing: "北京",
  shanghai: "上海",
  guangzhou: "广东",
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderUnlockRow(label: string, entries: readonly UnlockEntry[]): string {
  const visible = entries.filter((entry) => entry.status !== "unknown");
  if (visible.length === 0) return "";
  const chips = visible
    .map((entry) => {
      const cls =
        entry.status === "unlocked"
          ? "ok"
          : entry.status === "originals"
            ? "warn"
            : "bad";
      const statusText =
        entry.status === "unlocked"
          ? entry.region || "解锁"
          : entry.status === "originals"
            ? `仅自制${entry.region ? ` ${entry.region}` : ""}`
            : entry.id === "yt" && entry.region === "CN"
              ? "送中 CN"
              : entry.region
                ? `受限 ${entry.region}`
                : "受限";
      return `<span class="chip ${cls}"><b>${escapeHtml(entry.label)}</b> ${escapeHtml(statusText)}</span>`;
    })
    .join("");
  return `<div class="stack-row"><span class="stack-tag">${escapeHtml(label)}</span><div class="chips">${chips}</div></div>`;
}

function renderPurityCard(title: string, entry: IpPurityEntry): string {
  const levelLabel = ipPurityLevelLabel(entry.level);
  const usage = ipPurityUsageLabel(entry.usageType);
  const nativeLabel = ipPurityNativeLabel(entry.nativeType);
  const asnText = [entry.asn, entry.org].filter(Boolean).join(" · ") || "—";
  const geoText = [entry.countryCode, entry.city].filter(Boolean).join(" · ") || "—";
  const dnsblText =
    typeof entry.dnsblChecked === "number" && entry.dnsblChecked > 0
      ? entry.dnsblHits && entry.dnsblHits.length > 0
        ? `命中 ${entry.dnsblHits.length}/${entry.dnsblChecked}（${entry.dnsblHits.join(", ")}）`
        : `0/${entry.dnsblChecked} 纯净`
      : "未检测";
  const deductions =
    entry.deductions.length > 0
      ? entry.deductions
          .map((d) => `<span class="chip warn">${escapeHtml(d.label)} -${d.points}</span>`)
          .join("")
      : `<span class="chip ok">无风控扣分项</span>`;
  const dbRows = entry.databases
    .map(
      (db) =>
        `<tr><td>${escapeHtml(IP_PURITY_DATABASE_LABELS[db.id])}</td><td>${escapeHtml(
          db.usageType ? ipPurityUsageLabel(db.usageType) : "—",
        )}</td><td>${escapeHtml(db.riskLabel || "正常")}</td><td>${escapeHtml(
          db.countryCode || "—",
        )}</td></tr>`,
    )
    .join("");

  return `
    <div class="purity-card">
      <div class="purity-head">
        <div>
          <div class="purity-title">${escapeHtml(title)} · ${escapeHtml(levelLabel)}</div>
          <div class="muted">${escapeHtml(nativeLabel)} · ${escapeHtml(usage)} · ${escapeHtml(geoText)}</div>
        </div>
        <div class="purity-score ${entry.score >= 80 ? "ok" : entry.score >= 60 ? "warn" : "bad"}">${entry.score}<small>/100</small></div>
      </div>
      <div class="kv-grid">
        <div><span>ASN / 机构</span><strong>${escapeHtml(asnText)}</strong></div>
        <div><span>DNSBL 黑名单</span><strong>${escapeHtml(dnsblText)}</strong></div>
      </div>
      <div class="chips" style="margin-top:10px">${deductions}</div>
      ${
        dbRows
          ? `<table class="mini-table"><thead><tr><th>数据库</th><th>类型</th><th>风控状态</th><th>地区</th></tr></thead><tbody>${dbRows}</tbody></table>`
          : ""
      }
    </div>
  `;
}

export function buildInstanceReportHtml(payload: InstanceReportPayload): string {
  const {
    siteName = "Komari Monitor",
    node,
    metrics,
    routeResults,
    outboundRoutes = [],
    unlockState,
    ipPurity,
    pingTasks = [],
    pingRecords = [],
    pingHours = 4,
    timeZone = "system",
    generatedAt = Date.now(),
  } = payload;

  const generatedLabel = formatDisplayDateTime(generatedAt, timeZone, {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });

  const upRate = metrics ? formatByteRate(metrics.netUp) : null;
  const downRate = metrics ? formatByteRate(metrics.netDown) : null;
  const uptimeDisplay = metrics?.online ? formatUptimeDays(metrics.uptime) : null;
  const uptimeText = uptimeDisplay
    ? `${uptimeDisplay.value}${uptimeDisplay.unit ? ` ${uptimeDisplay.unit}` : ""}`
    : "";

  // 三网回程汇总
  const pickCarrierLabel = (
    parsed: NonNullable<ReturnType<typeof parseTransitRoute>>,
    carrier: TransitCarrier,
  ) => {
    const item = parsed.entries.find((entry) => entry.carrier === carrier);
    return item ? item.mainLine || item.routeText || "—" : "—";
  };

  const routeRows: string[] = [];
  for (const city of ["beijing", "shanghai", "guangzhou"] as const) {
    const raw = routeResults?.[city];
    const parsed = raw ? parseTransitRoute(raw) : null;
    if (!parsed) continue;
    routeRows.push(
      `<tr><td>${CITY_LABELS[city]}</td><td>${escapeHtml(pickCarrierLabel(parsed, "CT"))}</td><td>${escapeHtml(
        pickCarrierLabel(parsed, "CU"),
      )}</td><td>${escapeHtml(pickCarrierLabel(parsed, "CM"))}</td></tr>`,
    );
  }
  if (routeRows.length === 0 && node.tags) {
    const parsedTag = parseTransitRoute(node.tags);
    if (parsedTag) {
      routeRows.push(
        `<tr><td>节点标签</td><td>${escapeHtml(pickCarrierLabel(parsedTag, "CT"))}</td><td>${escapeHtml(
          pickCarrierLabel(parsedTag, "CU"),
        )}</td><td>${escapeHtml(pickCarrierLabel(parsedTag, "CM"))}</td></tr>`,
      );
    }
  }

  // 解锁区块
  const unlockRowsHtml = unlockState
    ? unlockState.v4 || unlockState.v6
      ? [
          unlockState.v4 ? renderUnlockRow("IPv4", unlockState.v4) : "",
          unlockState.v6 ? renderUnlockRow("IPv6", unlockState.v6) : "",
        ].join("")
      : renderUnlockRow("综合", unlockState.entries)
    : "";

  // Ping 线路汇总与异常时段
  const taskLabelMap = new Map(
    pingTasks.map((task) => [task.id, task.name || `线路 #${task.id}`] as const),
  );
  const pingSummaryRows = pingTasks
    .map((task) => {
      const taskRecords = pingRecords.filter((r) => r.task_id === task.id);
      if (taskRecords.length === 0) return "";
      const summary = summarizePingRecords(taskRecords);
      return `<tr>
        <td>${escapeHtml(taskLabelMap.get(task.id) ?? `线路 #${task.id}`)}</td>
        <td>${summary.avg != null ? `${summary.avg.toFixed(1)} ms` : "—"}</td>
        <td>${summary.p99 != null ? `${summary.p99.toFixed(0)} ms` : "—"}</td>
        <td>${summary.min != null && summary.max != null ? `${summary.min.toFixed(0)} / ${summary.max.toFixed(0)} ms` : "—"}</td>
        <td>${summary.loss.toFixed(1)}%</td>
        <td>${summary.total}</td>
      </tr>`;
    })
    .filter(Boolean)
    .join("");

  const anomalyEvents = detectPingAnomalyEvents(pingRecords, taskLabelMap);
  const anomalyHtml =
    anomalyEvents.length > 0
      ? `<ul class="anomaly-list">${anomalyEvents
          .slice(0, 8)
          .map((ev) => {
            const start = formatDisplayDateTime(ev.startSec * 1000, timeZone);
            const end = formatDisplayDateTime(ev.endSec * 1000, timeZone, {
              hour: "2-digit",
              minute: "2-digit",
              hourCycle: "h23",
            });
            return `<li><b>${escapeHtml(start)} – ${escapeHtml(end)}</b> · 丢包 ${ev.lossPct.toFixed(
              1,
            )}%${ev.peakMs != null ? ` · 峰值 ${ev.peakMs.toFixed(0)} ms` : ""}${
              ev.affectedTaskNames.length > 0
                ? ` · ${escapeHtml(ev.affectedTaskNames.join("、"))}`
                : ""
            }</li>`;
          })
          .join("")}</ul>`
      : pingRecords.length > 0
        ? `<p class="muted">最近 ${pingHours} 小时内未检测到明显丢包或延迟突增异常。</p>`
        : "";

  const purityHtml =
    ipPurity?.v4 || ipPurity?.v6
      ? `<div class="purity-grid">
          ${ipPurity.v4 ? renderPurityCard("IPv4 纯净度", ipPurity.v4) : ""}
          ${ipPurity.v6 ? renderPurityCard("IPv6 纯净度", ipPurity.v6) : ""}
        </div>`
      : "";

  const safeTitle = `${node.name || node.uuid} · 节点测评报告`;

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(safeTitle)}</title>
<style>
  :root {
    --bg: #0c0e13;
    --card: #151922;
    --border: rgba(255,255,255,0.09);
    --text: #eef1f6;
    --muted: #9aa3b2;
    --ok: #34d399;
    --warn: #fbbf24;
    --bad: #f87171;
  }
  @media (prefers-color-scheme: light), print {
    :root {
      --bg: #f6f7fa;
      --card: #ffffff;
      --border: rgba(15,23,42,0.12);
      --text: #111827;
      --muted: #64748b;
      --ok: #059669;
      --warn: #d97706;
      --bad: #dc2626;
    }
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 28px 20px 44px;
    background: var(--bg);
    color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
    font-size: 13px;
    line-height: 1.55;
  }
  .wrap { max-width: 920px; margin: 0 auto; display: flex; flex-direction: column; gap: 16px; }
  .hero, .section {
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: 14px;
    padding: 18px 20px;
    break-inside: avoid;
  }
  .hero { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; }
  h1 { margin: 0 0 4px; font-size: 20px; letter-spacing: -0.01em; }
  h2 { margin: 0 0 12px; font-size: 14px; font-weight: 600; }
  .muted { color: var(--muted); font-size: 12px; }
  .kv-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px 14px; margin-top: 8px; }
  .kv-grid div { display: flex; flex-direction: column; gap: 2px; }
  .kv-grid span { font-size: 11px; color: var(--muted); }
  .kv-grid strong { font-size: 13px; font-weight: 600; word-break: break-word; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { text-align: left; padding: 7px 10px; border-bottom: 1px solid var(--border); }
  th { color: var(--muted); font-weight: 500; }
  .mini-table { margin-top: 10px; }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .chip { display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: 999px; font-size: 11px; border: 1px solid var(--border); }
  .chip.ok { color: var(--ok); border-color: color-mix(in srgb, var(--ok) 35%, transparent); }
  .chip.warn { color: var(--warn); border-color: color-mix(in srgb, var(--warn) 35%, transparent); }
  .chip.bad { color: var(--bad); border-color: color-mix(in srgb, var(--bad) 35%, transparent); }
  .stack-row { display: flex; align-items: flex-start; gap: 10px; margin-bottom: 8px; }
  .stack-tag { min-width: 42px; font-size: 11px; font-weight: 600; color: var(--muted); padding-top: 3px; }
  .purity-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 12px; }
  .purity-card { border: 1px solid var(--border); border-radius: 10px; padding: 12px 14px; }
  .purity-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
  .purity-title { font-weight: 600; font-size: 13px; }
  .purity-score { font-size: 22px; font-weight: 700; font-variant-numeric: tabular-nums; }
  .purity-score small { font-size: 11px; font-weight: 500; color: var(--muted); }
  .purity-score.ok { color: var(--ok); }
  .purity-score.warn { color: var(--warn); }
  .purity-score.bad { color: var(--bad); }
  .anomaly-list { margin: 10px 0 0; padding-left: 18px; font-size: 12px; color: var(--muted); }
  .anomaly-list li { margin-bottom: 4px; }
  .footer { text-align: center; color: var(--muted); font-size: 11px; margin-top: 4px; }
</style>
</head>
<body>
<main class="wrap">
  <header class="hero">
    <div>
      <h1>${escapeHtml(node.name || node.uuid)}</h1>
      <div class="muted">${escapeHtml(siteName)} · 隐私脱敏节点测评报告（已自动隐藏原始 IP）</div>
    </div>
    <div class="muted" style="text-align:right">
      <div>生成时间：${escapeHtml(generatedLabel)}</div>
      <div>时区口径：${escapeHtml(describeDisplayTimeZone(timeZone))}</div>
    </div>
  </header>

  <section class="section">
    <h2>一、基础硬件与实时状态</h2>
    <div class="kv-grid">
      <div><span>地区 / 分组</span><strong>${escapeHtml([node.region, node.group].filter(Boolean).join(" · ") || "—")}</strong></div>
      <div><span>运行状态</span><strong>${metrics ? (metrics.online ? "在线" : "离线") : "—"} ${uptimeText ? `· ${escapeHtml(uptimeText)}` : ""}</strong></div>
      <div><span>CPU</span><strong>${escapeHtml(node.cpu_name || "—")} (${node.cpu_cores || 0} 核)</strong></div>
      <div><span>内存 / 磁盘</span><strong>${escapeHtml(formatBytes(node.mem_total))} / ${escapeHtml(formatBytes(node.disk_total))}</strong></div>
      <div><span>系统 / 架构</span><strong>${escapeHtml([node.os, node.arch, node.virtualization].filter(Boolean).join(" · ") || "—")}</strong></div>
      <div><span>实时负载 / 速率</span><strong>${
        metrics
          ? `CPU ${metrics.cpuPct.toFixed(1)}% · 内存 ${metrics.ramPct.toFixed(1)}%${
              upRate && downRate ? ` · ↑${upRate.value}${upRate.unit} ↓${downRate.value}${downRate.unit}` : ""
            }`
          : "—"
      }</strong></div>
      <div><span>累计流量</span><strong>${
        metrics ? `↑ ${escapeHtml(formatBytes(metrics.trafficUp))} · ↓ ${escapeHtml(formatBytes(metrics.trafficDown))}` : "—"
      }</strong></div>
      <div><span>网络协议栈</span><strong>${escapeHtml(
        [node.ipv4 ? "IPv4" : "", node.ipv6 ? "IPv6" : ""].filter(Boolean).join(" + ") || "未知",
      )}</strong></div>
    </div>
  </section>

  ${
    routeRows.length > 0
      ? `<section class="section">
          <h2>二、三网回程路由</h2>
          <table>
            <thead><tr><th>探测节点</th><th>电信</th><th>联通</th><th>移动</th></tr></thead>
            <tbody>${routeRows.join("")}</tbody>
          </table>
        </section>`
      : ""
  }

  ${
    outboundRoutes.length > 0
      ? `<section class="section">
          <h2>去程路由（自定义大陆源 → 本节点）</h2>
          <table>
            <thead><tr><th>探测源</th><th>角色</th><th>去程线路</th><th>延迟</th><th>骨干 ASN</th></tr></thead>
            <tbody>${outboundRoutes
              .map(
                (entry) =>
                  `<tr><td>${escapeHtml(entry.sourceLabel)}</td><td>${escapeHtml(
                    OUTBOUND_CARRIER_ROLE_LABELS[entry.carrier],
                  )}</td><td>${escapeHtml(entry.gradeLabel || entry.mainLine)}</td><td>${
                    entry.rttMs != null ? `${entry.rttMs.toFixed(1)} ms` : "—"
                  }</td><td>${escapeHtml(entry.asnLabels.join(" → ") || "—")}</td></tr>`,
              )
              .join("")}</tbody>
          </table>
        </section>`
      : ""
  }

  ${
    unlockRowsHtml
      ? `<section class="section">
          <h2>三、流媒体与 AI 解锁（双栈）</h2>
          ${unlockRowsHtml}
        </section>`
      : ""
  }

  ${
    purityHtml
      ? `<section class="section">
          <h2>四、IP 纯净度与实时黑名单（DNSBL）</h2>
          ${purityHtml}
        </section>`
      : ""
  }

  ${
    pingSummaryRows
      ? `<section class="section">
          <h2>五、Ping 延迟与异常时段（最近 ${pingHours} 小时）</h2>
          <table>
            <thead><tr><th>线路</th><th>平均延迟</th><th>P99</th><th>最小 / 最大</th><th>丢包率</th><th>样本数</th></tr></thead>
            <tbody>${pingSummaryRows}</tbody>
          </table>
          ${anomalyHtml}
        </section>`
      : ""
  }

  <footer class="footer">Generated by Komari-Theme-LuminaPP v1.1.5</footer>
</main>
</body>
</html>`;
}

export function sanitizeReportFilename(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, "-")
    .slice(0, 60);
  return `${cleaned || "vps"}-report.html`;
}

export function downloadInstanceReportHtml(filename: string, html: string): void {
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function printInstanceReportHtml(filename: string, html: string): void {
  // 需要保留窗口引用才能写入报告并触发打印；不能传 noopener，否则规范规定返回 null。
  // 打开后立即切断 opener，避免新窗口获得反向操作原页面的能力。
  const win = window.open("", "_blank");
  if (!win) {
    // 浏览器拦截弹窗时优雅降级为直接下载 HTML
    downloadInstanceReportHtml(filename, html);
    return;
  }
  try {
    win.opener = null;
  } catch {
    // 部分内嵌 WebView 不允许改写 opener；报告本身已做全量转义并立即写入。
  }
  win.document.open();
  win.document.write(html);
  win.document.close();
  win.focus();
  window.setTimeout(() => {
    try {
      win.print();
    } catch {
      // 静默忽略部分嵌入式容器不支持 print()
    }
  }, 180);
}
