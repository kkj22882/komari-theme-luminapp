import { useEffect, useRef } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { Lock } from "lucide-react";
import { BackgroundLayer } from "./BackgroundLayer";
import { AmbientEffectLayer } from "./AmbientEffectLayer";
import { SiteFooter } from "./SiteFooter";
import { Spinner } from "@/components/ui/Spinner";
import { useAppearance } from "@/hooks/useAppearance";
import { useAuth } from "@/hooks/useAuth";
import { usePublicConfig } from "@/hooks/usePublicConfig";
import { useSiteMetadata } from "@/hooks/useSiteMetadata";
import { useMetricColorsSync } from "@/hooks/useMetricColors";
import { useCardSurfacePreset } from "@/hooks/useCardSurfacePreset";
import { useNodeStoreStatus } from "@/hooks/useNode";
import { refreshNodeStoreAfterAuthChange } from "@/services/wsStore";
import { useAlertEventRecorder } from "@/hooks/useAlertEventRecorder";
import {
  useAutoProbeScheduler,
  useProbeChangeRecorder,
} from "@/hooks/useAutoProbeScheduler";
import { PwaPullToRefresh } from "./PwaPullToRefresh";

export function AppShell() {
  useAppearance();
  useSiteMetadata();
  useMetricColorsSync();
  useCardSurfacePreset();
  // 告警记录跟随整个应用（跨路由、跨页面停留），不再只在首页运行。
  useAlertEventRecorder();
  // 自动探测调度与探测结果变化记录也跟随整个应用（均只在管理员登录且标签页可见时运行）。
  useAutoProbeScheduler();
  useProbeChangeRecorder();
  const { pathname, search } = useLocation();
  const publicConfig = usePublicConfig();
  const auth = useAuth();
  const lastLoggedInRef = useRef<boolean | null>(null);
  useEffect(() => {
    if (auth.isPending) return;
    const loggedIn = auth.data?.logged_in === true;
    const previous = lastLoggedInRef.current;
    lastLoggedInRef.current = loggedIn;
    // 首次读取由各数据页的 store bootstrap 使用当前 cookie 拉取；只处理真正的登录态切换。
    if (previous !== null && previous !== loggedIn) {
      refreshNodeStoreAfterAuthChange(loggedIn);
    }
  }, [auth.data?.logged_in, auth.isPending]);
  const normalizedPath = (pathname.replace(/\/+$/, "") || "/").toLowerCase();
  const isDataRoute =
    normalizedPath === "/" ||
    normalizedPath === "/assets" ||
    normalizedPath === "/traffic" ||
    normalizedPath === "/observatory" ||
    normalizedPath === "/settings" ||
    normalizedPath.startsWith("/instance/");
  const isCheckingAccess =
    isDataRoute &&
    (publicConfig.isPending ||
      (publicConfig.data?.private_site === true && auth.isPending));
  const accessError = isDataRoute && publicConfig.isError && !publicConfig.data;
  const isPrivateVisitor =
    isDataRoute &&
    publicConfig.data?.private_site === true &&
    !auth.isPending &&
    auth.data?.logged_in !== true;
  const isHomeDashboard =
    normalizedPath === "/" && new URLSearchParams(search).get("view") !== "theme-manage";
  const pullRefreshActive =
    isDataRoute &&
    normalizedPath !== "/settings" &&
    (normalizedPath !== "/" || isHomeDashboard);
  const canHydrateHome =
    isHomeDashboard && !isCheckingAccess && !accessError && !isPrivateVisitor;
  // 私有站点未登录访客不建立节点连接；其余情况下整个会话保持节点 store 存活，
  // 这样从首页切到实例页/资产页时告警记录不会中断。
  const homeStoreStatus = useNodeStoreStatus(!isPrivateVisitor);
  const isCheckingHomeData =
    canHydrateHome && !homeStoreStatus.hydrated && !homeStoreStatus.nodeInfoError;
  const isCheckingShell = isCheckingAccess || isCheckingHomeData;
  return (
    <div className="relative flex min-h-screen flex-col">
      <PwaPullToRefresh active={pullRefreshActive} />
      <BackgroundLayer />
      <AmbientEffectLayer />
      <main className="app-main flex-1 px-3 pb-8 sm:px-5 md:px-6 lg:px-8">
        <div className="mx-auto w-full max-w-[1720px]">
          {isCheckingShell ? (
            <div className="flex min-h-[60vh] items-center justify-center">
              <Spinner size={24} />
            </div>
          ) : accessError ? (
            <AccessError onRetry={() => void publicConfig.refetch()} />
          ) : isPrivateVisitor ? (
            <PrivateSiteGate />
          ) : (
            <Outlet />
          )}
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}

function AccessError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 text-center">
      <div className="space-y-2">
        <div className="text-[15px] font-semibold text-[var(--text-primary)]">
          无法读取站点配置
        </div>
        <p className="text-[13px] text-[var(--text-secondary)]">请检查网络后重试。</p>
      </div>
      <button type="button" onClick={onRetry} className="control-button px-4 py-2 text-[13px] font-medium">
        重试
      </button>
    </div>
  );
}

function PrivateSiteGate() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 text-center">
      <div className="grid h-12 w-12 place-items-center rounded-full bg-[var(--surface-elev)] text-[var(--text-tertiary)]">
        <Lock size={22} strokeWidth={2} />
      </div>
      <div className="space-y-2">
        <div className="text-[15px] font-semibold text-[var(--text-primary)]">站点已设为私有</div>
        <p className="max-w-[32rem] text-[13px] text-[var(--text-secondary)]">
          登录后即可查看节点数据。
        </p>
      </div>
      <a
        href="/admin"
        target="_blank"
        rel="noopener noreferrer"
        className="control-button px-4 py-2 text-[13px] font-medium"
      >
        前往登录
      </a>
    </div>
  );
}
