import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Eye, X } from "lucide-react";
import { NodeGrid } from "@/components/node/NodeGrid";
import { FloatingControls } from "@/components/shell/FloatingControls";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { useNodeStoreStatus } from "@/hooks/useNode";
import { useThemeSettings } from "@/hooks/useThemeSettings";
import { ThemeManageRoute } from "@/pages/ThemeManageRoute";
import { MOBILE_VIEWPORT_QUERY } from "@/utils/mediaQuery";
import { clearStudioPreviewDraft } from "@/utils/studioPreview";

let homeHeaderHiddenForDocument = false;

function HomeDashboard() {
  const navigate = useNavigate();
  const [controlsExpanded, setControlsExpanded] = useState(false);
  const [headerHiddenForDocument, setHeaderHiddenForDocument] = useState(
    () => homeHeaderHiddenForDocument,
  );
  const themeSettings = useThemeSettings();
  const { hydrated: storeHydrated } = useNodeStoreStatus();
  // 地图背景只在桌面端渲染；站点名随之下移的逻辑要和 NodeGrid 的判断保持一致。
  const isMobileViewport = useMediaQuery(MOBILE_VIEWPORT_QUERY, true);
  const mapBackgroundEnabled = themeSettings.enableMapBackground && !isMobileViewport;
  const homeReady = themeSettings.isReady && storeHydrated;
  const homeHeaderHidden =
    themeSettings.enableHomeHeaderAutoHide && headerHiddenForDocument;

  useEffect(() => {
    if (
      !homeReady ||
      !themeSettings.enableHomeHeaderAutoHide ||
      headerHiddenForDocument
    ) return;
    const timeoutId = window.setTimeout(() => {
      homeHeaderHiddenForDocument = true;
      setHeaderHiddenForDocument(true);
    }, themeSettings.homeHeaderVisibleSeconds * 1000);
    return () => window.clearTimeout(timeoutId);
  }, [
    headerHiddenForDocument,
    homeReady,
    themeSettings.enableHomeHeaderAutoHide,
    themeSettings.homeHeaderVisibleSeconds,
  ]);

  const handleExitPreview = () => {
    clearStudioPreviewDraft();
    navigate("/", { replace: true });
    window.location.reload();
  };

  return (
    <div
      className={`home-dashboard relative pb-2${controlsExpanded ? " is-controls-expanded" : ""}${homeHeaderHidden ? " is-home-header-hidden" : ""}${mapBackgroundEnabled ? " is-map-background" : ""}`}
    >
      {themeSettings.isPreviewDraft && (
        <div className="studio-preview-banner" role="status">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <Eye size={14} />
            当前为设置草稿预览模式，仅对你本人可见，不影响线上访客
          </span>
          <div className="inline-flex items-center gap-2">
            <Link to="/settings" className="studio-preview-banner-link">
              返回设置
            </Link>
            <button
              type="button"
              onClick={handleExitPreview}
              className="studio-preview-banner-btn"
            >
              <X size={13} />
              退出预览
            </button>
          </div>
        </div>
      )}
      {homeReady && <FloatingControls onExpandedChange={setControlsExpanded} />}
      <NodeGrid />
    </div>
  );
}

export function Home() {
  const [searchParams] = useSearchParams();
  // 兼容旧链接 /?view=theme-manage；主题设置现在也有独立路由 /settings，
  // 供 Komari 后台的「主题设置」入口（manifest configuration.redirect）直接跳转。
  if (searchParams.get("view") === "theme-manage") {
    return <ThemeManageRoute />;
  }
  return <HomeDashboard />;
}
