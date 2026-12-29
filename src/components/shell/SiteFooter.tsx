import { NavLink } from "react-router-dom";

const NAV_ITEMS = [
  { to: "/", label: "节点总览", end: true },
  { to: "/traffic", label: "今日流量", end: false },
  { to: "/assets", label: "资产统计", end: false },
] as const;

// 页脚同时承担两件事：Komari 主题规范要求的署名行，以及常驻的页面导航
// （今日流量 / 资产统计原先只挂在首页概览卡上，关掉概览后就无入口）。
export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <nav className="site-footer-nav" aria-label="页面导航">
          {NAV_ITEMS.map(({ to, label, end }) => (
            <NavLink key={to} to={to} end={end}>
              {label}
            </NavLink>
          ))}
        </nav>
        <p className="site-footer-meta">
          <span className="site-footer-theme">Komari-Theme-LuminaPP</span>
          <span aria-hidden>·</span>
          <span>
            Powered by{" "}
            <a
              href="https://github.com/komari-monitor/komari"
              target="_blank"
              rel="noopener noreferrer"
            >
              Komari Monitor
            </a>
            .
          </span>
        </p>
      </div>
    </footer>
  );
}
