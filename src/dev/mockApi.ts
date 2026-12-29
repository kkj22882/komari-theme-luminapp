import type { NodeInfo } from "@/types/komari";

const GIB = 1024 ** 3;
const TIB = 1024 ** 4;
const MIB = 1024 ** 2;

function dateAfter(days: number) {
  return new Date(Date.now() + days * 86_400_000).toISOString();
}

const nodes: NodeInfo[] = [
  {
    uuid: "tokyo-edge-01",
    name: "Tokyo Edge",
    group: "生产",
    region: "JP",
    hidden: false,
    cpu_name: "AMD EPYC 7B13",
    cpu_cores: 4,
    arch: "x86_64",
    virtualization: "KVM",
    os: "debian",
    kernel_version: "6.1.0",
    gpu_name: "",
    mem_total: 8 * GIB,
    swap_total: 2 * GIB,
    disk_total: 160 * GIB,
    weight: 10,
    price: 48,
    billing_cycle: "month",
    auto_renewal: true,
    currency: "CNY",
    expired_at: dateAfter(24),
    tags: "边缘, 高带宽",
    public_remark: "东京入口与静态资源",
    traffic_limit: 4 * TIB,
    traffic_limit_type: "sum",
    ipv4: "203.0.113.11",
    ipv6: "2001:db8::11",
    created_at: dateAfter(-420),
    updated_at: new Date().toISOString(),
  },
  {
    uuid: "singapore-api-01",
    name: "Singapore API",
    group: "生产",
    region: "SG",
    hidden: false,
    cpu_name: "Intel Xeon Gold 6338",
    cpu_cores: 8,
    arch: "x86_64",
    virtualization: "KVM",
    os: "ubuntu",
    kernel_version: "6.8.0",
    gpu_name: "",
    mem_total: 16 * GIB,
    swap_total: 4 * GIB,
    disk_total: 240 * GIB,
    weight: 20,
    price: 18,
    billing_cycle: "month",
    auto_renewal: true,
    currency: "USD",
    expired_at: dateAfter(12),
    tags: "API, 核心",
    public_remark: "东南亚 API 集群",
    traffic_limit: 6 * TIB,
    traffic_limit_type: "sum",
    ipv4: "203.0.113.21",
    ipv6: "2001:db8::21",
    created_at: dateAfter(-310),
    updated_at: new Date().toISOString(),
  },
  {
    uuid: "frankfurt-db-01",
    name: "Frankfurt DB",
    group: "生产",
    region: "DE",
    hidden: false,
    cpu_name: "AMD EPYC 7763",
    cpu_cores: 12,
    arch: "x86_64",
    virtualization: "KVM",
    os: "alma",
    kernel_version: "5.14.0",
    gpu_name: "",
    mem_total: 32 * GIB,
    swap_total: 8 * GIB,
    disk_total: 480 * GIB,
    weight: 30,
    price: 34,
    billing_cycle: "month",
    auto_renewal: false,
    currency: "EUR",
    expired_at: dateAfter(3),
    tags: "数据库, 临期",
    public_remark: "主数据库副本",
    traffic_limit: 8 * TIB,
    traffic_limit_type: "sum",
    ipv4: "203.0.113.31",
    ipv6: "2001:db8::31",
    created_at: dateAfter(-260),
    updated_at: new Date().toISOString(),
  },
  {
    uuid: "new-york-worker-01",
    name: "New York Worker",
    group: "生产",
    region: "US",
    hidden: false,
    cpu_name: "Intel Xeon Platinum 8370C",
    cpu_cores: 8,
    arch: "x86_64",
    virtualization: "KVM",
    os: "rocky",
    kernel_version: "5.14.0",
    gpu_name: "",
    mem_total: 16 * GIB,
    swap_total: 4 * GIB,
    disk_total: 320 * GIB,
    weight: 40,
    price: 22,
    billing_cycle: "month",
    auto_renewal: true,
    currency: "USD",
    expired_at: dateAfter(46),
    tags: "任务队列",
    public_remark: "北美异步任务",
    traffic_limit: 5 * TIB,
    traffic_limit_type: "sum",
    ipv4: "203.0.113.41",
    ipv6: "2001:db8::41",
    created_at: dateAfter(-180),
    updated_at: new Date().toISOString(),
  },
  {
    uuid: "hong-kong-cache-01",
    name: "Hong Kong Cache",
    group: "边缘",
    region: "HK",
    hidden: false,
    cpu_name: "AMD EPYC 7543P",
    cpu_cores: 4,
    arch: "x86_64",
    virtualization: "KVM",
    os: "alpine",
    kernel_version: "6.6.12",
    gpu_name: "",
    mem_total: 6 * GIB,
    swap_total: 2 * GIB,
    disk_total: 120 * GIB,
    weight: 50,
    price: 68,
    billing_cycle: "quarter",
    auto_renewal: true,
    currency: "CNY",
    expired_at: dateAfter(61),
    tags: "缓存, 边缘",
    public_remark: "香港缓存层",
    traffic_limit: 3 * TIB,
    traffic_limit_type: "sum",
    ipv4: "203.0.113.51",
    ipv6: "2001:db8::51",
    created_at: dateAfter(-150),
    updated_at: new Date().toISOString(),
  },
  {
    uuid: "sydney-backup-01",
    name: "Sydney Backup",
    group: "备份",
    region: "AU",
    hidden: false,
    cpu_name: "Ampere Altra",
    cpu_cores: 4,
    arch: "aarch64",
    virtualization: "KVM",
    os: "ubuntu",
    kernel_version: "6.8.0",
    gpu_name: "",
    mem_total: 8 * GIB,
    swap_total: 2 * GIB,
    disk_total: 640 * GIB,
    weight: 60,
    price: 14,
    billing_cycle: "month",
    auto_renewal: false,
    currency: "USD",
    expired_at: dateAfter(19),
    tags: "备份",
    public_remark: "离线备份节点",
    traffic_limit: 2 * TIB,
    traffic_limit_type: "sum",
    ipv4: "203.0.113.61",
    ipv6: "2001:db8::61",
    created_at: dateAfter(-120),
    updated_at: new Date().toISOString(),
  },
  {
    uuid: "shanghai-bgp-01",
    name: "Shanghai BGP",
    group: "国内",
    region: "CN",
    hidden: false,
    cpu_name: "Intel(R) Xeon(R) Gold 6338 CPU @ 2.00GHz",
    cpu_cores: 4,
    arch: "x86_64",
    virtualization: "KVM",
    os: "debian",
    kernel_version: "6.1.0-21-amd64",
    gpu_name: "",
    mem_total: 8 * GIB,
    swap_total: 2 * GIB,
    disk_total: 200 * GIB,
    weight: 70,
    price: 55,
    billing_cycle: "month",
    auto_renewal: true,
    currency: "CNY",
    expired_at: dateAfter(95),
    tags: "BGP, 国内",
    public_remark: "华东直连入口",
    traffic_limit: 5 * TIB,
    traffic_limit_type: "sum",
    ipv4: "198.51.100.88",
    ipv6: "",
    created_at: dateAfter(-180),
    updated_at: new Date().toISOString(),
  },
];

const statusProfiles = [
  [18, 2.1, 0.7, 34, 11, 18_000_000, 72_000_000, 820 * GIB, 1.1 * TIB, true],
  [46, 9.2, 2.6, 57, 38, 32_000_000, 98_000_000, 1.8 * TIB, 2.2 * TIB, true],
  [91, 27.4, 8.8, 83, 161, 8_000_000, 24_000_000, 3.6 * TIB, 2.9 * TIB, true],
  [63, 11.8, 3.4, 66, 78, 21_000_000, 54_000_000, 1.4 * TIB, 1.7 * TIB, true],
  [31, 3.4, 1.2, 42, 24, 28_000_000, 86_000_000, 740 * GIB, 1.3 * TIB, true],
  [0, 0, 0, 38, 232, 0, 0, 1.1 * TIB, 880 * GIB, false],
  [24, 1.4, 0.5, 41, 14, 15_000_000, 42_000_000, 620 * GIB, 910 * GIB, true],
] as const;

function latestStatus() {
  const now = Date.now();
  return Object.fromEntries(
    nodes.map((node, index) => {
      const [cpu, load, swapPct, diskPct, , up, down, totalUp, totalDown, online] =
        statusProfiles[index];
      if (!online) return [node.uuid, { online: false }];
      const memoryPct = index === 2 ? 88 : 36 + index * 7;
      return [
        node.uuid,
        {
          online: true,
          cpu,
          ram: (node.mem_total * memoryPct) / 100,
          ram_total: node.mem_total,
          swap: (node.swap_total * swapPct) / 100,
          swap_total: node.swap_total,
          load,
          load5: load * 0.86,
          load15: load * 0.72,
          disk: (node.disk_total * diskPct) / 100,
          disk_total: node.disk_total,
          net_out: up,
          net_in: down,
          net_total_up: totalUp,
          net_total_down: totalDown,
          uptime: (index + 3) * 864_000,
          process: 96 + index * 21,
          connections: 180 + index * 44,
          connections_udp: 12 + index * 3,
          updated_at: now,
        },
      ];
    }),
  );
}

function loadRecords(uuid: string) {
  const node = nodes.find((item) => item.uuid === uuid) ?? nodes[0];
  const index = nodes.indexOf(node);
  const profile = statusProfiles[Math.max(0, index)];
  const now = Date.now();
  return Array.from({ length: 72 }, (_, sample) => {
    const phase = sample / 7 + index;
    const cpu = Math.max(2, Math.min(98, profile[0] + Math.sin(phase) * 10));
    const ram = node.mem_total * Math.min(0.94, 0.35 + index * 0.08 + Math.cos(phase) * 0.04);
    return {
      cpu,
      gpu: 0,
      ram,
      ram_total: node.mem_total,
      swap: node.swap_total * 0.08,
      swap_total: node.swap_total,
      load: profile[1] + Math.sin(phase) * 0.8,
      temp: 48 + index * 4 + Math.sin(phase) * 3,
      disk: node.disk_total * (profile[3] / 100),
      disk_total: node.disk_total,
      net_in: Math.max(0, profile[6] * (0.7 + Math.sin(phase) * 0.24)),
      net_out: Math.max(0, profile[5] * (0.7 + Math.cos(phase) * 0.24)),
      net_total_up: Math.max(0, profile[7] - (71 - sample) * (12 + index * 3) * MIB),
      net_total_down: Math.max(0, profile[8] - (71 - sample) * (28 + index * 5) * MIB),
      process: 100 + index * 20,
      connections: 180 + index * 40,
      connections_udp: 16,
      time: now - (71 - sample) * 300_000,
      client: node.uuid,
    };
  });
}

function trafficMetricPayload(params: {
  metric_keys?: string[];
  entity_ids?: string[];
  start?: string;
  end?: string;
}) {
  const start = Number.isFinite(Date.parse(params.start ?? ""))
    ? Date.parse(params.start ?? "")
    : new Date().setHours(0, 0, 0, 0);
  const end = Number.isFinite(Date.parse(params.end ?? ""))
    ? Date.parse(params.end ?? "")
    : Date.now();
  const entityIds = params.entity_ids?.length ? params.entity_ids : nodes.map((node) => node.uuid);
  const metricKeys = params.metric_keys ?? [];
  const intervalMs = 5 * 60 * 1000;
  const pointCount = Math.max(1, Math.ceil((end - start) / intervalMs));
  const series = entityIds.flatMap((uuid) => {
    const index = nodes.findIndex((node) => node.uuid === uuid);
    if (index < 0 || index === nodes.length - 1) return [];
    return metricKeys.map((metricKey) => ({
      metric_key: metricKey,
      entity_id: uuid,
      interval_seconds: intervalMs / 1000,
      points: Array.from({ length: pointCount }, (_, pointIndex) => {
        const phase = pointIndex / 9 + index * 0.8;
        const time = new Date(start + pointIndex * intervalMs).toISOString();
        const value =
          metricKey === "traffic.up"
            ? (12 + index * 3) * MIB * (0.72 + Math.sin(phase) * 0.24)
            : metricKey === "traffic.down"
              ? (28 + index * 5) * MIB * (0.74 + Math.cos(phase) * 0.22)
              : metricKey === "net.out.rate"
                ? statusProfiles[index][5] * (0.62 + Math.sin(phase) * 0.34)
                : statusProfiles[index][6] * (0.66 + Math.cos(phase) * 0.3);
        return { time, value: Math.max(0, value), count: 1 };
      }),
    }));
  });
  return {
    start: new Date(start).toISOString(),
    end: new Date(end).toISOString(),
    series,
    count: series.length,
  };
}

// queryMetrics 的 ping 路径:latency/loss 双序列,tags 携带 task_id;丢包桶 latency 为
// null、loss 为 1,与真实后端聚合语义一致(mergePingMetricSeries 会还原成 -1 记录)。
function pingMetricPayload(params: {
  metric_keys?: string[];
  entity_ids?: string[];
  hours?: number;
  tags?: { task_id?: string };
}) {
  const end = Date.now();
  const hours = typeof params.hours === "number" && params.hours > 0 ? params.hours : 6;
  const intervalMs = 60_000;
  const pointCount = Math.min(360, Math.max(12, Math.round((hours * 3_600_000) / intervalMs)));
  const start = end - pointCount * intervalMs;
  const entityIds = params.entity_ids?.length ? params.entity_ids : nodes.map((node) => node.uuid);
  const requestedTask = Number(params.tags?.task_id);
  const tasks =
    Number.isFinite(requestedTask) && requestedTask > 0
      ? pingTasks.filter((task) => task.id === requestedTask)
      : pingTasks;
  const metricKeys = (params.metric_keys ?? []).filter((key) => key.startsWith("ping."));
  const series = entityIds.flatMap((uuid) => {
    const index = nodes.findIndex((node) => node.uuid === uuid);
    if (index < 0) return [];
    return tasks.filter((task) => task.clients.includes(uuid)).flatMap((task) =>
      metricKeys.map((metricKey) => ({
        metric_key: metricKey,
        entity_id: uuid,
        tags: { task_id: String(task.id) },
        interval_seconds: intervalMs / 1000,
        points: Array.from({ length: pointCount }, (_, pointIndex) => {
          const time = new Date(start + (pointIndex + 1) * intervalMs).toISOString();
          const lost = index === 2 && pointIndex % 17 === 0;
          if (metricKey === "ping.loss") {
            return { time, value: lost ? 1 : 0, count: 1 };
          }
          const baseline = statusProfiles[index][4] + (task.id - 1) * 18;
          return {
            time,
            value: lost
              ? null
              : Math.max(1, baseline + Math.round(Math.sin(pointIndex / 5 + index) * 9)),
            count: 1,
          };
        }),
      })),
    );
  });
  return {
    start: new Date(start).toISOString(),
    end: new Date(end).toISOString(),
    series,
    count: series.length,
  };
}

// queryMetrics 的负载路径:直接把 loadRecords 的字段转成对应 metric 序列。
const LOAD_METRIC_RECORD_FIELD = {
  "cpu.usage": "cpu",
  "memory.used": "ram",
  "swap.used": "swap",
  "load.average": "load",
  "disk.used": "disk",
  "net.in.rate": "net_in",
  "net.out.rate": "net_out",
  "net.total.up": "net_total_up",
  "net.total.down": "net_total_down",
  "process.count": "process",
  "connections.tcp": "connections",
  "connections.udp": "connections_udp",
} as const;

function loadMetricPayload(params: { metric_keys?: string[]; entity_ids?: string[] }) {
  const entityIds = params.entity_ids?.length ? params.entity_ids : [nodes[0].uuid];
  const metricKeys = (params.metric_keys ?? []).filter(
    (key): key is keyof typeof LOAD_METRIC_RECORD_FIELD => key in LOAD_METRIC_RECORD_FIELD,
  );
  const series = entityIds.flatMap((uuid) => {
    const records = loadRecords(uuid);
    return metricKeys.map((metricKey) => ({
      metric_key: metricKey,
      entity_id: uuid,
      interval_seconds: 300,
      points: records.map((record) => ({
        time: new Date(record.time).toISOString(),
        value: record[LOAD_METRIC_RECORD_FIELD[metricKey]],
        count: 1,
      })),
    }));
  });
  const now = Date.now();
  return {
    start: new Date(now - 72 * 300_000).toISOString(),
    end: new Date(now).toISOString(),
    series,
    count: series.length,
  };
}

function pingRecords(uuid?: string, taskId = 1) {
  const taskClients = pingTasks.find((task) => task.id === taskId)?.clients ?? [];
  const clients = uuid ? (taskClients.includes(uuid) ? [uuid] : []) : taskClients;
  const now = Date.now();
  return clients.flatMap((client) => {
    const index = nodes.findIndex((node) => node.uuid === client);
    const baseline = statusProfiles[Math.max(0, index)][4] + (taskId - 1) * 18;
    return Array.from({ length: 60 }, (_, sample) => ({
      task_id: taskId,
      time: now - (59 - sample) * 60_000,
      value:
        index === 2 && sample % 17 === 0
          ? -1
          : Math.max(1, baseline + Math.round(Math.sin(sample / 5 + index) * 9)),
      client,
    }));
  });
}

const pingTasks = [
  { id: 1, name: "中国电信", target: "电信探针" },
  { id: 2, name: "中国联通", target: "联通探针" },
  { id: 3, name: "中国移动", target: "移动探针" },
  {
    id: 4,
    name: "KFC-JP",
    target: "日本探针",
    clients: nodes[0] ? [nodes[0].uuid] : [],
  },
].map((task, index) => ({
  ...task,
  interval: 60,
  loss: 0,
  clients: task.clients ?? nodes.map((node) => node.uuid),
  type: "icmp",
  weight: index + 1,
}));

function json(data: unknown, init?: ResponseInit) {
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: { "Content-Type": "application/json" },
    ...init,
  });
}

// 解锁快照的假数据：按节点顺序错开，方便同时看到「有徽标 / 没徽标」两种卡片。
const UNLOCK_TEST_SERVICES = [
  ["youtube", "YouTube Premium"],
  ["netflix", "Netflix"],
  ["disney", "Disney+"],
  ["chatgpt", "ChatGPT"],
  ["tiktok", "TikTok"],
  ["primevideo", "Prime Video"],
  ["claude", "Claude"],
  ["gemini", "Gemini"],
  ["spotify", "Spotify"],
  ["reddit", "Reddit"],
] as const;

function unlockTestSnapshot() {
  const now = new Date().toISOString();
  return {
    schemaVersion: 1,
    updatedAt: now,
    activeTask: null,
    nodes: Object.fromEntries(
      nodes
        .filter((node) => node.region !== "CN")
        .map((node, nodeIndex) => [
        node.uuid,
        {
          uuid: node.uuid,
          name: node.name,
          hidden: false,
          updatedAt: now,
          error: null,
          services: UNLOCK_TEST_SERVICES.map(([id, name], serviceIndex) => ({
            id,
            name,
            displayName: name,
            regionId: serviceIndex >= 6 ? "11" : "0",
            region: node.region || "US",
            unlocked: (nodeIndex + serviceIndex) % 5 !== 0,
          })),
        },
      ]),
    ),
  };
}

export function installDevMockApi() {
  const nativeFetch = window.fetch.bind(window);
  // ?mock=1&admin=1 模拟已登录管理员,连带放开 /api/admin/*,ThemeManage 才可在 dev 调试。
  const adminMode = new URLSearchParams(window.location.search).get("admin") === "1";
  // 保存后的主题设置驻留内存,让「保存 → /api/public refetch」链路在 dev 里闭环。
  const defaultTheme = "komari-theme-luminapp";
  const savedThemeSettings: Record<string, Record<string, unknown>> = {};
  const mockExecTasks = new Map<string, { clients: string[]; command: string }>();

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const url = new URL(request.url, window.location.origin);

    if (url.hostname === "api.frankfurter.dev") {
      return json([
        { base: "USD", quote: "CNY", rate: 7.18 },
        { base: "USD", quote: "EUR", rate: 0.86 },
        { base: "USD", quote: "JPY", rate: 146.4 },
      ]);
    }

    if (url.origin !== window.location.origin || !url.pathname.startsWith("/api/")) {
      return nativeFetch(input, init);
    }

    if (url.pathname === "/api/me") {
      return json(
        adminMode
          ? { logged_in: true, username: "mock-admin", uuid: "mock-admin-uuid" }
          : { logged_in: false, username: "", uuid: "" },
      );
    }

    if (url.pathname === "/api/admin/client/list") {
      if (!adminMode) return json({ message: "unauthorized" }, { status: 401 });
      return json(
        nodes.map(({ uuid, name, group, region, weight, expired_at }) => ({
          expired_at,
          uuid,
          name,
          group,
          region,
          weight,
        })),
      );
    }

    if (url.pathname === "/api/admin/ping") {
      if (!adminMode) return json({ message: "unauthorized" }, { status: 401 });
      return json(pingTasks);
    }

    if (url.pathname === "/api/admin/theme/settings") {
      if (!adminMode) return json({ message: "unauthorized" }, { status: 401 });
      const theme = url.searchParams.get("theme") ?? defaultTheme;
      savedThemeSettings[theme] = (await request.json()) as Record<string, unknown>;
      return json({ status: "success" });
    }

    if (url.pathname === "/api/public") {
      const theme = url.searchParams.get("theme") ?? defaultTheme;
      return json({
        sitename: "Lumina Ops",
        description: "全球节点运行状态",
        theme: "komari-theme-luminapp",
        allow_cors: false,
        disable_password_login: false,
        oauth_enable: false,
        private_site: false,
        record_enabled: true,
        record_preserve_time: 30,
        ping_record_preserve_time: 30,
        metric_retention_days: 90,
        custom_head: "",
        custom_body: "",
        theme_settings: savedThemeSettings[theme] ?? {
          desktopNodeViewMode: "compact",
          mobileNodeViewMode: "compact",
          showHomeOverview: true,
          showGroupTabs: true,
          showRegionBar: true,
          showCardGroup: true,
          enableHomeSort: true,
          showCostSummary: true,
          showCostSummaryFloatingButton: true,
          showCostsToGuests: true,
          showOverviewRatings: true,
          showTrafficRating: true,
          showBandwidthRating: true,
          showAssetRating: true,
          showPingChart: true,
          // 单任务刻意和线路首项不同，便于回归验证列表没有误读全局多线路数据。
          homepagePingBindings: { "2": nodes.map((node) => node.uuid) },
          enableHomepageMultiPing:
            new URLSearchParams(window.location.search).get("multiPing") === "1",
          homepageMultiPingLines: [
            { taskId: 1, enabled: true },
            { taskId: 2, enabled: true },
            { taskId: 3, enabled: true },
            { taskId: 4, enabled: false },
          ],
          homepageMultiPingNodeTaskIds: {
            ...(nodes[0] ? { [nodes[0].uuid]: [3, 2, 1] } : {}),
            ...(nodes[1] ? { [nodes[1].uuid]: [1, 4, 3] } : {}),
          },
          // 三网回程：按北上广分别存一份，用来预览首页的城市切换。
          routeProbeResults: {
            "tokyo-edge-01": {
              beijing: `transit-route:ct=4809.4809,cu=4809.4809,cm=4809.4809@${Math.floor(Date.now() / 1000)}`,
              shanghai: `transit-route:ct=9929.9929,cu=9929.9929,cm=9929.9929@${Math.floor(Date.now() / 1000)}`,
              guangzhou: `transit-route:ct=4837.4837,cu=4837.4837,cm=4837.4837@${Math.floor(Date.now() / 1000)}`,
            },
            "singapore-api-01": {
              beijing: `transit-route:ct=58807,cu=58807,cm=58807@${Math.floor(Date.now() / 1000)}`,
              shanghai: `transit-route:ct=58453,cu=58453,cm=58453@${Math.floor(Date.now() / 1000)}`,
              guangzhou: `transit-route:ct=58807,cu=58807,cm=58807@${Math.floor(Date.now() / 1000)}`,
            },
            "frankfurt-db-01": {
              beijing: `transit-route:ct=9929.9929,cu=9929.9929,cm=9929.9929@${Math.floor(Date.now() / 1000)}`,
              shanghai: `transit-route:ct=9929.9929,cu=9929.9929,cm=9929.9929@${Math.floor(Date.now() / 1000)}`,
              guangzhou: `transit-route:ct=9929.9929,cu=9929.9929,cm=9929.9929@${Math.floor(Date.now() / 1000)}`,
            },
            "new-york-worker-01": {
              beijing: `transit-route:ct=4837.4837,cu=4837.4837,cm=4837.4837@${Math.floor(Date.now() / 1000)}`,
              shanghai: `transit-route:ct=4837.4837,cu=4837.4837,cm=4837.4837@${Math.floor(Date.now() / 1000)}`,
              guangzhou: `transit-route:ct=4837.4837,cu=4837.4837,cm=4837.4837@${Math.floor(Date.now() / 1000)}`,
            },
            "hong-kong-cache-01": {
              beijing: `transit-route:ct=10099.4837,cu=10099.4837,cm=10099.4837@${Math.floor(Date.now() / 1000)}`,
              shanghai: `transit-route:ct=9929.9929,cu=9929.9929,cm=9929.9929@${Math.floor(Date.now() / 1000)}`,
              guangzhou: `transit-route:ct=58807,cu=58807,cm=58807@${Math.floor(Date.now() / 1000)}`,
            },
          },
          // IP 解锁：使用新方案主题持久化结果，默认展示 YT / NF / D+ / GPT / TT / PV。
          unlockResults: {
            "tokyo-edge-01": `unlock:yt=JP,nf=JP,dp=JP,gpt=JP,tt=JP,pv=JP@${Math.floor(Date.now() / 1000)}`,
            "singapore-api-01": `unlock:yt=SG,nf=SG,dp=SG,gpt=SG,tt=SG,pv=SG@${Math.floor(Date.now() / 1000)}`,
            "frankfurt-db-01": `unlock:yt=DE,nf=DE,dp=DE,!gpt,tt=DE,pv=DE@${Math.floor(Date.now() / 1000)}`,
            "new-york-worker-01": `unlock:yt=US,nf=US,dp=US,gpt=US,tt=US,pv=US@${Math.floor(Date.now() / 1000)}`,
            "hong-kong-cache-01": `unlock:yt=HK,nf=HK,dp=HK,!gpt,!tt,pv=HK@${Math.floor(Date.now() / 1000)}`,
          },
          // IP 纯净度：双栈多库评分示例（不存储真实 IP，仅存纯净度评分与多库 IP 类型）。
          ipPurityResults: {
            "tokyo-edge-01": {
              v4: {
                family: 4,
                score: 100,
                level: "excellent",
                usageType: "business",
                companyType: "isp",
                nativeType: "native",
                asn: "AS2516",
                org: "KDDI Corporation",
                countryCode: "JP",
                registeredCountryCode: "JP",
                city: "Tokyo",
                abuserScore: 0.0012,
                abuserLevel: "Low",
                abuseIpdbScore: 0,
                abuseIpdbReports: 0,
                proxyCheckRisk: 4,
                signals: { datacenter: false, proxy: false, vpn: false, tor: false, abuser: false, crawler: false },
                deductions: [],
                databases: [
                  { id: "ipinfo", usageType: "business", companyType: "isp", riskLabel: "正常", countryCode: "JP" },
                  { id: "ipregistry", usageType: "business", companyType: "isp", riskLabel: "正常", countryCode: "JP" },
                  { id: "ipapi", usageType: "business", companyType: "isp", riskScore: 0, riskLabel: "Low", countryCode: "JP" },
                  { id: "ip2location", usageType: "isp", riskLabel: "正常", countryCode: "JP" },
                  { id: "abuseipdb", usageType: "business", riskScore: 0, riskLabel: "0% (0举报)", countryCode: "JP" },
                  { id: "proxycheck", usageType: "business", riskScore: 4, riskLabel: "风险 4", countryCode: "JP" },
                ],
                sources: ["IPinfo", "ipregistry", "ipapi", "IP2Location", "AbuseIPDB", "ProxyCheck"],
                measuredAt: Date.now() - 1800_000,
              },
              v6: {
                family: 6,
                score: 100,
                level: "excellent",
                usageType: "isp",
                companyType: "isp",
                nativeType: "native",
                asn: "AS2516",
                org: "KDDI Corporation",
                countryCode: "JP",
                registeredCountryCode: "JP",
                city: "Tokyo",
                abuserScore: 0,
                abuserLevel: "Low",
                abuseIpdbScore: 0,
                abuseIpdbReports: 0,
                proxyCheckRisk: 0,
                signals: { datacenter: false, proxy: false, vpn: false, tor: false, abuser: false, crawler: false },
                deductions: [],
                databases: [
                  { id: "ipinfo", usageType: "isp", riskLabel: "正常", countryCode: "JP" },
                  { id: "ipapi", usageType: "isp", companyType: "isp", riskScore: 0, riskLabel: "Low", countryCode: "JP" },
                  { id: "ip2location", usageType: "isp", riskLabel: "正常", countryCode: "JP" },
                  { id: "proxycheck", usageType: "isp", riskScore: 0, riskLabel: "风险 0", countryCode: "JP" },
                ],
                sources: ["IPinfo", "ipapi", "IP2Location", "ProxyCheck"],
                measuredAt: Date.now() - 1800_000,
              },
            },
            "singapore-api-01": {
              v4: {
                family: 4,
                score: 100,
                level: "excellent",
                usageType: "hosting",
                companyType: "hosting",
                nativeType: "native",
                asn: "AS45102",
                org: "Alibaba Cloud",
                countryCode: "SG",
                registeredCountryCode: "SG",
                city: "Singapore",
                abuserScore: 0.0031,
                abuserLevel: "Low",
                proxyCheckRisk: 12,
                signals: { datacenter: true, proxy: false, vpn: false, tor: false, abuser: false, crawler: false },
                deductions: [],
                databases: [
                  { id: "ipinfo", usageType: "hosting", riskLabel: "正常", countryCode: "SG" },
                  { id: "ipapi", usageType: "hosting", companyType: "hosting", riskScore: 0, riskLabel: "Low", countryCode: "SG" },
                  { id: "ip2location", usageType: "hosting", riskLabel: "正常", countryCode: "SG" },
                  { id: "proxycheck", usageType: "hosting", riskScore: 12, riskLabel: "风险 12", countryCode: "SG" },
                ],
                sources: ["IPinfo", "ipapi", "IP2Location", "ProxyCheck"],
                measuredAt: Date.now() - 1800_000,
              },
              v6: {
                family: 6,
                score: 94,
                level: "excellent",
                usageType: "hosting",
                companyType: "hosting",
                nativeType: "broadcast",
                asn: "AS45102",
                org: "Alibaba Cloud",
                countryCode: "SG",
                registeredCountryCode: "US",
                city: "Singapore",
                abuserScore: 0.014,
                abuserLevel: "Elevated",
                proxyCheckRisk: 14,
                signals: { datacenter: true, proxy: false, vpn: false, tor: false, abuser: false, crawler: false },
                deductions: [{ label: "网段滥用率偏高", points: 6 }],
                databases: [
                  { id: "ipinfo", usageType: "hosting", riskLabel: "正常", countryCode: "SG" },
                  { id: "ipapi", usageType: "hosting", companyType: "hosting", riskScore: 1, riskLabel: "Elevated", countryCode: "SG" },
                  { id: "ip2location", usageType: "hosting", riskLabel: "正常", countryCode: "SG" },
                  { id: "proxycheck", usageType: "hosting", riskScore: 14, riskLabel: "风险 14", countryCode: "SG" },
                ],
                sources: ["IPinfo", "ipapi", "IP2Location", "ProxyCheck"],
                measuredAt: Date.now() - 1800_000,
              },
            },
            "frankfurt-db-01": {
              v4: {
                family: 4,
                score: 65,
                level: "fair",
                usageType: "hosting",
                companyType: "hosting",
                nativeType: "native",
                asn: "AS24940",
                org: "Hetzner Online GmbH",
                countryCode: "DE",
                registeredCountryCode: "DE",
                city: "Falkenstein",
                abuserScore: 0.018,
                abuserLevel: "Elevated",
                abuseIpdbScore: 16,
                abuseIpdbReports: 4,
                proxyCheckRisk: 42,
                signals: { datacenter: true, proxy: false, vpn: true, tor: false, abuser: false, crawler: false },
                deductions: [
                  { label: "AbuseIPDB 滥用分 16%", points: 9 },
                  { label: "命中 VPN 出口", points: 20 },
                  { label: "网段滥用率偏高", points: 6 },
                ],
                databases: [
                  { id: "ipinfo", usageType: "hosting", riskLabel: "正常", countryCode: "DE" },
                  { id: "ipapi", usageType: "hosting", companyType: "hosting", riskScore: 2, riskLabel: "VPN", countryCode: "DE" },
                  { id: "ip2location", usageType: "hosting", riskLabel: "VPN", countryCode: "DE" },
                  { id: "abuseipdb", usageType: "hosting", riskScore: 16, riskLabel: "16% (4举报)", countryCode: "DE" },
                  { id: "proxycheck", usageType: "hosting", riskScore: 42, riskLabel: "VPN (42)", countryCode: "DE" },
                ],
                sources: ["IPinfo", "ipapi", "IP2Location", "AbuseIPDB", "ProxyCheck"],
                measuredAt: Date.now() - 1800_000,
              },
            },
          },
        },
      });
    }

    if (url.pathname === "/api/nodes") {
      return json(nodes);
    }

    // UnlockTest 伴生插件的只读快照（dev 预览解锁徽标用）。
    if (url.pathname === "/api/plugin/unlock-test/snapshot") {
      return json({ status: "success", data: unlockTestSnapshot() });
    }

    if (url.pathname === "/api/plugin/unlock-test/probe" && request.method === "POST") {
      return json({ status: "success", message: "mock probe queued", data: { triggered: true } });
    }

    // Komari 原生远程执行 mock（供 ?mock=1&admin=1 调试原生 IP 解锁与三网回程探测）。
    if (url.pathname === "/api/admin/task/exec" && request.method === "POST") {
      if (!adminMode) return json({ status: "error", message: "unauthorized" }, { status: 401 });
      const body = (await request.json().catch(() => null)) as {
        clients?: string[];
        command?: string;
      } | null;
      const taskId = `mock-exec-${Date.now()}`;
      mockExecTasks.set(taskId, {
        clients: Array.isArray(body?.clients) ? body.clients : [],
        command: typeof body?.command === "string" ? body.command : "",
      });
      return json({ status: "success", message: "", data: { task_id: taskId } });
    }

    const taskResultMatch = url.pathname.match(/^\/api\/admin\/task\/([^/]+)\/result$/);
    if (taskResultMatch && request.method === "GET") {
      if (!adminMode) return json({ status: "error", message: "unauthorized" }, { status: 401 });
      const taskId = decodeURIComponent(taskResultMatch[1]);
      const task = mockExecTasks.get(taskId);
      const clients = task?.clients ?? [];
      const command = task?.command ?? "";
      const finishedAt = new Date().toISOString();
      const isRouteProbe = command.includes("LUMINA_ROUTE_V1:");
      const isOutboundProbe = command.includes("LUMINA_OUTBOUND_V1:");
      const isIpPurityProbe = command.includes("LUMINA_IP_PURITY_V1:");
      const cityMatch = command.match(/city=(beijing|shanghai|guangzhou)/);
      const city = cityMatch?.[1] ?? "beijing";
      return json({
        status: "success",
        message: "",
        data: clients.map((client) => {
          const region = nodes.find((node) => node.uuid === client)?.region || "US";
          return {
            client,
            exit_code: 0,
            finished_at: finishedAt,
            result: isRouteProbe
              ? `LUMINA_ROUTE_V1:city=${city};tool=traceroute;ct=4809.4809;cu=9929.9929;cm=58807.58807\n`
              : isOutboundProbe
                ? [
                    "LUMINA_OUTBOUND_V1:TOOL=traceroute",
                    ...nodes
                      .filter((n) => n.uuid !== client)
                      .map((n) => `LUMINA_OUTBOUND_V1:ITEM:${n.uuid}=4809,4809|36.5`),
                    "LUMINA_OUTBOUND_V1:DONE",
                  ].join("\n")
                : isIpPurityProbe
                ? [
                    `LUMINA_IP_PURITY_V1:V4_SCAM:{"score":12,"risk":"low","blacklisted":false,"vpn":false,"tor":false,"proxy":false,"bot":false,"datacenter":true,"lists":""}`,
                    `LUMINA_IP_PURITY_V1:V4_IPQUERY:{"ip":"203.0.113.10","isp":{"asn":"AS45102","org":"Example Cloud"},"location":{"country_code":"${region}","city":"Metro"},"risk":{"is_mobile":false,"is_vpn":false,"is_tor":false,"is_proxy":false,"is_datacenter":true,"risk_score":0}}`,
                    `LUMINA_IP_PURITY_V1:V4_IPGUIDE:{"ip":"203.0.113.10","network":{"autonomous_system":{"asn":45102,"organization":"Example Cloud","country":"${region}"}}}`,
                    `LUMINA_IP_PURITY_V1:V4_IPAPI:{"ip":"203.0.113.10","is_datacenter":true,"is_proxy":false,"is_vpn":false,"is_tor":false,"is_abuser":false,"is_crawler":false,"company":{"name":"Example Cloud","type":"hosting","abuser_score":"0.0021 (Low)"},"asn":{"asn":45102,"org":"Example Cloud","country":"${region}","type":"hosting","abuser_score":"0.0021 (Low)"},"location":{"country_code":"${region}","city":"Metro"}}`,
                    `LUMINA_IP_PURITY_V1:V4_IPINFO:{"ip":"203.0.113.10","country":"${region}","city":"Metro","org":"AS45102 Example Cloud"}`,
                    `LUMINA_IP_PURITY_V1:V4_IP2LOC:{"ip":"203.0.113.10","country_code":"${region}","asn":"45102","as":"Example Cloud","is_proxy":false,"usage_type":"DCH"}`,
                    `LUMINA_IP_PURITY_V1:V4_PROXYCHECK:{"status":"ok","203.0.113.10":{"asn":"AS45102","provider":"Example Cloud","isocode":"${region}","proxy":"no","type":"Hosting","risk":8}}`,
                    `LUMINA_IP_PURITY_V1:V4_DNSBL:{"checked":12,"hits":""}`,
                    `LUMINA_IP_PURITY_V1:V6_SCAM:{"score":0,"risk":"low","blacklisted":false,"vpn":false,"tor":false,"proxy":false,"bot":false,"datacenter":false,"lists":""}`,
                    `LUMINA_IP_PURITY_V1:V6_IPAPI:{"ip":"2001:db8::10","is_datacenter":false,"is_proxy":false,"is_vpn":false,"is_tor":false,"is_abuser":false,"is_crawler":false,"company":{"name":"Example ISP","type":"isp","abuser_score":"0.0000 (Low)"},"asn":{"asn":45102,"org":"Example ISP","country":"${region}","type":"isp","abuser_score":"0.0000 (Low)"},"location":{"country_code":"${region}","city":"Metro"}}`,
                    `LUMINA_IP_PURITY_V1:V6_IPINFO:{"ip":"2001:db8::10","country":"${region}","city":"Metro","org":"AS45102 Example ISP"}`,
                    `LUMINA_IP_PURITY_V1:V6_IP2LOC:{"ip":"2001:db8::10","country_code":"${region}","asn":"45102","as":"Example ISP","is_proxy":false,"usage_type":"ISP"}`,
                    `LUMINA_IP_PURITY_V1:V6_PROXYCHECK:{"status":"ok","2001:db8::10":{"asn":"AS45102","provider":"Example ISP","isocode":"${region}","proxy":"no","type":"Residential","risk":0}}`,
                    `LUMINA_IP_PURITY_V1:V6_DNSBL:{"checked":5,"hits":""}`,
                    "LUMINA_IP_PURITY_V1:DONE",
                  ].join("\n")
                : [
                    `LUMINA_UNLOCK_V1:V4:yt=ok:${region};nf=orig:${region};dp=ok:${region};gpt=ok:${region};tt=ok:${region};pv=ok:${region}`,
                    `LUMINA_UNLOCK_V1:V6:yt=ok:${region};nf=orig:${region};dp=no:;gpt=ok:${region};tt=ok:${region};pv=ok:${region}`,
                    "LUMINA_UNLOCK_V1:DONE",
                  ].join("\n"),
          };
        }),
      });
    }

    if (url.pathname === "/api/admin/ip-info/v1/refresh" && request.method === "POST") {
      if (!adminMode) return json({ message: "unauthorized" }, { status: 401 });
      const { uuid, ip } = await request.json() as { uuid: string; ip: string };
      const query = new URLSearchParams({ uuid, ip });
      const base = await (await window.fetch(new URL(`/api/public/ip-info/v1/lookup?${query}`, url))).json();
      const latency = await (await window.fetch(new URL(`/api/public/ip-info/v1/latency?${query}`, url))).json();
      return json({ ...base, related: { latency } });
    }

    if (url.pathname === "/api/public/ip-info/v1/status") {
      return json({
        ok: true,
        data: {
          available: true,
          version: "0.0.1",
          schema_version: 5,
          mainland_china_excluded: true,
          capabilities: {
            geo: true,
            network: true,
            reputation: false,
            native_classification: true,
            global_latency: true,
            media_unlock: false,
            ai_unlock: false,
          },
        },
      });
    }

    if (url.pathname === "/api/public/ip-info/v1/lookup") {
      const ip = url.searchParams.get("ip") ?? "";
      const uuid = url.searchParams.get("uuid") ?? "";
      const family = ip.includes(":") ? 6 : 4;
      const isTokyo = uuid === "tokyo-edge-01";
      const updatedAt = new Date(Date.now() - 14 * 60_000).toISOString();
      return json({
        ok: true,
        data: {
          uuid,
          schema_version: 5,
          excluded: false,
          excluded_reason: null,
          address: { value: ip, family },
          location: {
            continent: "Asia",
            continent_code: "AS",
            country: isTokyo ? "Japan" : "Singapore",
            country_code: isTokyo ? "JP" : "SG",
            registered_country: isTokyo ? "Japan" : "Singapore",
            registered_country_code: isTokyo ? "JP" : "SG",
            region: isTokyo ? "Tokyo" : "Singapore",
            region_code: null,
            city: isTokyo ? "Tokyo" : "Singapore",
            postal_code: null,
            timezone: isTokyo ? "Asia/Tokyo" : "Asia/Singapore",
            latitude: isTokyo ? 35.6762 : 1.3521,
            longitude: isTokyo ? 139.6503 : 103.8198,
            accuracy_radius: 20,
          },
          network: {
            asn: "AS13335",
            asn_number: 13335,
            organization: "Cloudflare, Inc.",
            operator: "Cloudflare, Inc.",
            network_type: "hosting",
            company_type: "hosting",
            route: family === 6 ? "2001:db8::/32" : "203.0.113.0/24",
            rir: "APNIC",
            domain: "cloudflare.com",
            datacenter: null,
          },
          classification: {
            type: family === 4 ? "broadcast" : "native",
            label: family === 4 ? "广播 IP (DE)" : "原生 IP",
            geolocated_country_code: family === 4 ? "SG" : "JP",
            registered_country_code: family === 4 ? "DE" : "JP",
            confidence: 96,
            source: "provider_verdict",
          },
          reputation: {
            available: false,
            purity_score: null,
            risk_score: null,
            pollution_score: null,
            risk_level: null,
            pollution_level: null,
            positive_signal_count: 0,
            valid_signal_count: 0,
            signals: {
              proxy: false,
              tor: false,
              vpn: false,
              datacenter: null,
              abuser: false,
              crawler: false,
            },
            database_scores: {},
            database_signals: {},
            available_sources: [],
            failed_sources: [],
            method: { id: "not-exposed", status: "unavailable" },
          },
          capabilities: { media_unlock: false, ai_unlock: false },
          provider: {
            id: "net-coffee",
            name: "Net.Coffee",
            homepage: "https://ip.net.coffee",
            base_source: "net-coffee",
            quality_sources: [],
            security_data_available: false,
          },
        },
        meta: {
          cache: "hit",
          stale: false,
          updated_at: updatedAt,
          expires_at: new Date(Date.now() + 23 * 60 * 60_000).toISOString(),
          stale_until: new Date(Date.now() + 7 * 86_400_000).toISOString(),
          warning: null,
        },
      });
    }

    if (url.pathname === "/api/public/ip-info/v1/latency") {
      const ip = url.searchParams.get("ip") ?? "";
      const uuid = url.searchParams.get("uuid") ?? "";
      const family = ip.includes(":") ? 6 : 4;
      const updatedAt = new Date(Date.now() - 3 * 60_000).toISOString();
      return json({
        ok: true,
        data: {
          uuid,
          schema_version: 5,
          address: { value: ip, family },
          classification: {
            type: family === 4 ? "broadcast" : "native",
            label: family === 4 ? "广播 IP (DE)" : "原生 IP",
            geolocated_country_code: family === 4 ? "SG" : "JP",
            registered_country_code: family === 4 ? "DE" : "JP",
            confidence: 96,
            source: "provider_verdict",
          },
          latency: {
            nodes: [
              { id: "n02", name: "香港", city: "香港", country_code: "HK", latency_ms: 19, status: "ok" },
              { id: "n03", name: "日本", city: "东京", country_code: "JP", latency_ms: 30, status: "ok" },
              { id: "n04", name: "新加坡", city: "新加坡", country_code: "SG", latency_ms: 51, status: "ok" },
              { id: "n09", name: "美西", city: "洛杉矶", country_code: "US", latency_ms: 129, status: "ok" },
              { id: "n11", name: "加拿大", city: "温哥华", country_code: "CA", latency_ms: 140, status: "ok" },
              { id: "n13", name: "德国", city: "法兰克福", country_code: "DE", latency_ms: 237, status: "ok" },
            ],
            available_count: 6,
            timeout_count: 0,
            provider_cached: false,
          },
          provider: {
            id: "net-coffee",
            name: "Net.Coffee",
            homepage: "https://ip.net.coffee",
            classification_available: true,
            latency_available: true,
          },
        },
        meta: {
          cache: "hit",
          stale: false,
          updated_at: updatedAt,
          expires_at: new Date(Date.now() + 57 * 60_000).toISOString(),
          stale_until: new Date(Date.now() + 24 * 60 * 60_000).toISOString(),
          warning: null,
        },
      });
    }

    if (url.pathname === "/api/rpc2") {
      const payload = (await request.json()) as {
        id?: number | string;
        method?: string;
        params?: {
          uuid?: string;
          type?: string;
          task_id?: number;
          hours?: number;
          metric_keys?: string[];
          entity_ids?: string[];
          tags?: { task_id?: string };
          start?: string;
          end?: string;
        };
      };
      const reply = (result: unknown) => json({ jsonrpc: "2.0", id: payload.id, result });
      const methodNotFound = () =>
        json({
          jsonrpc: "2.0",
          id: payload.id,
          error: { code: -32601, message: `Method not found: ${payload.method}` },
        });

      switch (payload.method) {
        case "public:queryMetrics": {
          // 各类 metric key 都要有响应:任何一类返回 Method not found 都会置位全局
          // 降级标志,把其余 metrics 路径一并拖下水(dev 与真实后端行为背离)。
          const metricKeys = payload.params?.metric_keys ?? [];
          if (metricKeys.some((key) => key.startsWith("ping."))) {
            return reply(pingMetricPayload(payload.params ?? {}));
          }
          if (metricKeys.some((key) => key === "traffic.up" || key === "traffic.down")) {
            return reply(trafficMetricPayload(payload.params ?? {}));
          }
          return reply(loadMetricPayload(payload.params ?? {}));
        }
        case "public:getPingMetricStats":
          // 统计接口不实现:api.ts 对它单独 catch 后会用 records 本地计算,足够 dev 用。
          return methodNotFound();
        case "public:getPublicPingTasks":
          return reply(pingTasks);
        case "common:getNodes":
          return reply(Object.fromEntries(nodes.map((node) => [node.uuid, node])));
        case "common:getNodesLatestStatus":
          return reply(latestStatus());
        case "common:getRecords": {
          const isPing = payload.params?.type === "ping";
          const records = isPing
            ? pingRecords(payload.params?.uuid, payload.params?.task_id)
            : loadRecords(payload.params?.uuid ?? nodes[0].uuid);
          return reply({ count: records.length, records, tasks: isPing ? pingTasks : [] });
        }
        default:
          // 未实现的方法返回标准错误,与真实后端一致——空对象伪装成功会让 dev 测不出接口缺失。
          return methodNotFound();
      }
    }

    return json({ message: `No mock for ${url.pathname}` }, { status: 404 });
  };
}
