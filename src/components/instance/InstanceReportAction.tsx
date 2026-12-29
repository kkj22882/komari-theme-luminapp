import { useEffect, useRef, useState } from "react";
import { Download, FileText, Printer } from "lucide-react";
import { usePublicConfig } from "@/hooks/usePublicConfig";
import { useAllNodeMeta, useNodeCardSnapshots } from "@/hooks/useNode";
import { useThemeSettings } from "@/hooks/useThemeSettings";
import { useNodeUnlockState } from "@/hooks/useUnlockTest";
import { useNodeIpPurity } from "@/hooks/useIpPurity";
import { usePingRecords } from "@/hooks/useRecords";
import { resolveNodeOutboundRoutes } from "@/utils/outboundRoute";
import {
  buildInstanceReportHtml,
  downloadInstanceReportHtml,
  printInstanceReportHtml,
  sanitizeReportFilename,
} from "@/utils/instanceReport";

export function InstanceReportAction({
  uuid,
  pingHours,
}: {
  uuid: string;
  pingHours: number;
}) {
  const { data: config } = usePublicConfig();
  const allMeta = useAllNodeMeta();
  const { meta, metrics } = useNodeCardSnapshots(uuid);
  const themeSettings = useThemeSettings();
  const unlockState = useNodeUnlockState(uuid, meta?.tags);
  const ipPurity = useNodeIpPurity(uuid);
  const { data: pingData } = usePingRecords(uuid, pingHours, Boolean(meta));
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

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

  if (!meta) return null;

  const generateHtml = () => {
    const sourceNameByUuid = new Map(allMeta.map((item) => [item.uuid, item.name || item.uuid]));
    const outboundRoutes = resolveNodeOutboundRoutes(
      uuid,
      themeSettings.outboundRouteSources,
      themeSettings.outboundRouteResults,
      sourceNameByUuid,
    );
    return buildInstanceReportHtml({
      siteName: config?.sitename || "Komari Monitor",
      node: meta,
      metrics,
      routeResults: themeSettings.routeProbeResults[uuid],
      outboundRoutes,
      unlockState,
      ipPurity,
      pingTasks: pingData?.tasks ?? [],
      pingRecords: pingData?.records ?? [],
      pingHours,
      timeZone: themeSettings.displayTimeZone,
    });
  };

  const handleDownload = () => {
    const html = generateHtml();
    downloadInstanceReportHtml(sanitizeReportFilename(meta.name || uuid), html);
    setOpen(false);
  };

  const handlePrint = () => {
    const html = generateHtml();
    printInstanceReportHtml(sanitizeReportFilename(meta.name || uuid), html);
    setOpen(false);
  };

  return (
    <div ref={rootRef} className="instance-report-wrap">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="instance-page-action"
        title="导出当前节点的脱敏测评报告（HTML / PDF）"
      >
        <FileText size={14} />
        <span>导出报告</span>
      </button>
      {open && (
        <div className="instance-report-menu" role="menu" aria-label="导出测评报告">
          <button
            type="button"
            role="menuitem"
            onClick={handleDownload}
            className="instance-report-item"
          >
            <Download size={13} />
            <span>下载离线 HTML 报告</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={handlePrint}
            className="instance-report-item"
          >
            <Printer size={13} />
            <span>打印 / 另存为 PDF</span>
          </button>
        </div>
      )}
    </div>
  );
}
