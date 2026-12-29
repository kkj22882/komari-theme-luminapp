import { clsx } from "clsx";
import { useRouteCity } from "@/hooks/useRouteCity";
import { ROUTE_PROBE_CITY_LABELS } from "@/utils/routeProbeResults";

/**
 * 首页全局的回程城市切换：只切换展示哪一城的结果，不触发探测、也不写回设置。
 * 少于两个城市有数据时整块不渲染。
 */
export function HomeRouteCityControl({ className }: { className?: string }) {
  const { city, setCity, available } = useRouteCity();
  if (available.length < 2) return null;

  return (
    <div
      className={clsx("home-route-city", className)}
      role="group"
      aria-label="回程探测城市"
    >
      <span className="home-route-city-label">回程</span>
      {available.map((value) => (
        <button
          key={value}
          type="button"
          data-active={city === value ? "true" : "false"}
          aria-pressed={city === value}
          title={`查看${ROUTE_PROBE_CITY_LABELS[value].full}探测的回程线路`}
          onClick={() => setCity(value)}
        >
          {ROUTE_PROBE_CITY_LABELS[value].short}
        </button>
      ))}
    </div>
  );
}
