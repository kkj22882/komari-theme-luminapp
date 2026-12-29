import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AlertEventCenter } from "@/components/shell/AlertEventCenter";
import { ProbeOperationsPanel } from "@/components/theme/ProbeOperationsPanel";
import { ThemeBackupPanel } from "@/components/theme/ThemeBackupPanel";
import { PublicConfigSchema } from "@/types/komari";

function makeQueryClient(themeSettings: Record<string, unknown>) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(
    ["public"],
    PublicConfigSchema.parse({
      sitename: "Demo",
      theme: "LuminaPP",
      theme_settings: themeSettings,
    }),
  );
  return queryClient;
}

describe("operations feature panels", () => {
  it("renders the alert center shell with its empty state", () => {
    const html = renderToStaticMarkup(<AlertEventCenter />);
    expect(html).toContain("事件与告警中心");
    expect(html).toContain("当前没有需要处理的活动事件");
    expect(html).toContain("开启浏览器通知");
  });

  it("renders the probe operations center with coverage summaries", () => {
    const queryClient = makeQueryClient({
      routeProbeResults: {
        a: "transit-route:ct=4809.4809@1764050000",
      },
      routeProbeLastRunAt: 1_764_050_000_000,
    });
    const html = renderToStaticMarkup(
      <QueryClientProvider client={queryClient}>
        <ProbeOperationsPanel nodeUuids={["a", "b"]} />
      </QueryClientProvider>,
    );
    expect(html).toContain("探针运营中心");
    expect(html).toContain("三网回程");
    expect(html).toContain("1 / 2 台（50%）");
    expect(html).toContain("前往检测");
  });

  it("renders the backup panel with export, import and preset controls", () => {
    const queryClient = makeQueryClient({ defaultAppearance: "dark" });
    const html = renderToStaticMarkup(
      <QueryClientProvider client={queryClient}>
        <ThemeBackupPanel hasUnsavedChanges={false} />
      </QueryClientProvider>,
    );
    expect(html).toContain("配置备份、预设与模块重置");
    expect(html).toContain("导出设置 JSON");
    expect(html).toContain("导入设置");
    expect(html).toContain("按模块恢复默认");
    expect(html).toContain("外观与背景");
  });
});
