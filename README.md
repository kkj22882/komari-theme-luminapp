# Komari-Theme-LuminaPP

使用 **React 19 + TypeScript + Vite 8 + Tailwind CSS 4** 构建的 [Komari](https://github.com/komari-monitor/komari) 服务器监控主题。项目谱系：**Lumina（原版 [stqfdyr/komari-theme-Lumina](https://github.com/stqfdyr/komari-theme-Lumina)）→ [kaomu/komari-theme-luminapp](https://github.com/kaomu/komari-theme-luminapp)（上游）→ 本仓库（增强分支）**。

[![Release](https://img.shields.io/github/v/release/kkj22882/komari-theme-luminapp)](https://github.com/kkj22882/komari-theme-luminapp/releases)
[![Build](https://github.com/kkj22882/komari-theme-luminapp/actions/workflows/build-package.yml/badge.svg)](https://github.com/kkj22882/komari-theme-luminapp/actions/workflows/build-package.yml)

<p align="center">
  <img src="docs/images/theme-preview.png" alt="Komari-Theme-LuminaPP 综合预览" width="90%">
</p>

> **关于二次开发**：每个站点的审美、习惯和需求都不同，喜欢的才是最好的；作者精力有限，版本也存在滞后性。无论功能建议、交互优化、设计思路还是 Bug，都欢迎提交 Issue。本项目是 [kaomu/komari-theme-luminapp](https://github.com/kaomu/komari-theme-luminapp) 的增强分支，感谢上游作者的持续维护。

## 目录

- [核心特性](#核心特性)
- [远程执行依赖与降级](#远程执行依赖与降级)
- [手动标签速查](#手动标签速查)
- [安装与使用](#安装与使用)
- [可选伴生插件联动](#可选伴生插件联动)
- [常见问题](#常见问题)
- [界面预览](#界面预览)
- [自定义视频背景](#自定义视频背景)
- [本地开发与构建](#本地开发与构建)
- [发版流程](#发版流程)
- [更新日志](#更新日志)
- [致谢与参考](#致谢与参考)

---

## 核心特性

### 远程探测与「禁用远程控制」兼容

- **自动识别**：节点 agent 以 `--disable-web-ssh` 启动（安装时勾选「取消远程控制」）时，主题会识别其返回的 `Remote control is disabled.`，按节点记录并持久化（6 小时自动过期，正常返回即清除）。
- **精准降级**：被判定禁用的节点自动从「解锁 / IP 纯净度 / 去程 / 原生回程」的自动探测目标与面板候选列表中排除，**其余节点照常探测**，无需关闭自动探测总开关；服务端不支持 `/api/admin/task/exec`（404/405）时整轮跳过，手动检测仍可触发。
- **不误判**：节点离线回包 `Client offline!` 不会被当作「已禁用」，也不会清除已有标记；全部目标因禁用而失败的一轮记为「已跳过」，不产生失败告警。
- **提示条与清理**：设置页「探针运营中心」上方显示受影响节点（按节点名列出，可单独清除标记）与替代方案；新增「清理失效节点数据」按钮，清理已删除节点遗留的探测结果（需二次确认，节点列表未加载完成时不会出现）。
- **零能力声明依赖**：不依赖 agent 上报的 capabilities（禁用后仍会声称支持 exec），只看真实执行结果；非 JSON 的 HTTP 403 会明确提示可能被反代 / WAF 拦截。

### 探针能力总览

- **IP 解锁胶囊**：`● YT` `● NF` `● D+` `● GPT` `● TT` `● PV`（及扩展 `CL / GM / SP / RD / BILI`），支持原生远程执行一键检测（含 IPv4/IPv6 双栈、2FA）、按节点手动点选、节点 `tags` 的 `unlock:` 声明，以及兼容外置 `UnlockTest` 插件快照。
- **IP 纯净度评分 & 多库 IP 类型**：IPv4 + IPv6 双栈，通过原生远程执行免 Key 查询 `ipapi`、`IPinfo`、`IP2Location`、`ProxyCheck`（可在设置页临时填免费 Key 启用 `AbuseIPDB`、`ipregistry`，Key 仅存当前页面内存、随检测下发所选节点，建议用可撤销的专用 Key）；评分与机房/广播属性解耦、不暴露真实 IP，卡片 `V4` / `V6` 徽标着色并支持悬停毛玻璃报告。
- **三网回程检测**：内置纯 POSIX `sh` 路由追踪引擎，支持 Debian / Ubuntu / CentOS / Rocky / Arch / Alpine（BusyBox `ash`）等，按 `nexttrace → traceroute → mtr → tracepath → ping` 自动降级，并结合 Cymru DNS 与骨干网段识别 ASN；也兼容外部 `Transit Route Probe` 插件（优先走插件队列）。
- **去程检测**：指定 1 台或多台大陆 VPS 作为探测源，追踪到其它节点的去程骨干与延迟；支持多源标签与结果对比。
- **探针运营中心**：汇总回程、去程、解锁与 IP 纯净度探测的覆盖率、最近运行时间、数据新鲜度与自动补测状态；支持自动探测间隔 / 冷却时间 / 仅补缺失结果，只对在线节点运行，失败指数退避；展示待测过期数量、下次运行时间，可一键重测过期项并记录探测结果变化历史。

### 首页、视图与外观

- **四档节点视图**：桌面端大卡片 / 小卡片 / 迷你卡片 / 列表，移动端前三种；管理员可分别设定默认档位。
- **外观与背景系统**：浅色 / 深色 / 跟随系统与深色深度调节；桌面 / 移动端独立背景图、桌面视频背景、节点地图背景、卡片毛玻璃与 6 种环境动效（樱花、细雨、缓雪、秋叶、彩纸、烟花）。
- **轻玻璃材质**：`classic`（默认，与旧版逐像素一致）/ `frost` / `tint` / `contrast` 四档卡片表面预设；微面板与离线降饱和仅在非经典材质生效。
- **首页巡检**：顶部节点总览与自定义文字评级、定时自动隐藏；分组 / 地区筛选栏支持长按拖拽或 `Alt + ←/→` 排序；多字段排序与节点隐藏；「需要关注」顶边告警（滞回防抖）、状态微闪与四档骨架屏；支持 `/` 搜索快捷键。
- **单 / 多线路延迟**：为首页节点绑定单线路或多线路 Ping 任务，多线路图表可选 `bars` 或 `sparkline`；未绑定节点可按需开启模拟延迟兜底。
- **节点地图**：常驻拓扑底网、实时流量加权双色光流与落点涟漪，悬停详情卡并联动地区筛选。
- **大陆 VPS 智能槽位替换**：无回程 / 无解锁的大陆节点自动在对应槽位展示等高的硬件规格与环境属性胶囊，保持卡片对齐。
- **精细信息**：自定义每月流量重置日、今日流量峰值悬浮窗、TCP/UDP 连接数、商家直达链接与图标，以及主题升级后模块加载失败的自动恢复。
- **观测站（`/observatory`）**：只读多节点 × 多任务延迟矩阵、可用性条带与最近离线事件；支持 `1h / 6h / 24h / 7d`、搜索、分组筛选、仅看异常与排序，按需查询、不新增轮询。
- **PWA 与站点规范**：遵循 Komari 标题 / 描述占位约定，完整 favicon、PWA 图标与独立页脚。

### 独立页面与实例详情

- **实例详情（`/instance/:uuid`）**：基于 uPlot 的 Ping 与负载历史（断点连线、手动刷新、多时间范围），GPU 使用率、显卡/系统温度与节点消息；关闭历史记录时有明确提示。
- **今日流量（`/traffic`）**：全站当日上 / 下行汇总、峰值时刻与各节点速率趋势；速率采样上限 48 点，峰值时刻精度约 20~30 分钟（见 v1.2.3）。
- **资产统计（`/assets`）**：服务器费用、剩余价值折算、收购溢价与多币种汇率换算（支持自定义汇率 API），可控制是否向访客展示。
- **主题管理（`/settings`）**：`komari-theme.json` 声明 `configuration`（redirect）；兼容旧入口 `/?view=theme-manage`。
- **事件与告警中心**：离线、CPU、内存、磁盘、流量、到期、上报停滞事件及探测变化 / 失败事件；活动/已恢复时间线、逐条/全部确认、提示音、免打扰与浏览器桌面通知；阈值支持全局与节点/分组级覆盖、滞回、维护名单。
- **配置备份与模块重置**：导出/导入主题设置 JSON（差异预览、合并或替换）、浏览器本地预设，并按模块恢复默认值。

---

## 远程执行依赖与降级

主题的监控展示、Ping 任务、历史图表、告警与资产统计**不依赖远程执行**；以下四项原生探测通过 Komari `POST /api/admin/task/exec` 在节点上运行脚本，受 agent 的 `--disable-web-ssh` 影响：

| 功能 | 禁用远程控制后的表现 | 替代方案 |
| --- | --- | --- |
| IP 解锁胶囊 | 自动探测排除该节点，手动检测返回中文原因 | 节点 `tags` 写 `unlock:`；主题设置页按节点手动配置 |
| 三网回程 | 原生检测不可用；插件模式按 helper 在线状态入队 | 安装 Transit Route Probe 插件 + 节点 helper（`transit-route-probe-helper.sh`，独立 systemd 进程，不走 agent exec）；或直接写 `transit-route:` 标签 |
| 去程检测 | 不可用（节点从源/目标候选中排除） | 无 |
| IP 纯净度 | 不可用（节点从候选与自动探测中排除） | 无；实例详情页的 `/api/public/ip-info/v1` 为服务端 API，仍可用 |

说明：
- 被禁用节点会在「探针运营中心」提示条中列出，6 小时后标记自动过期；恢复远程控制后点节点名清除标记，或对该节点做一次成功的 QuickProbe 即可自动恢复。
- 历史结果（含已删除节点）可在「探针运营中心 → 清理失效节点数据」一键清理，减小 `/api/public` 体积。
- 监控指标上报、`agent.ping` 多线路 Ping、流量/历史图表、资产与告警均不受 `--disable-web-ssh` 影响。

---

## 手动标签速查

节点编辑页的 `tags` 字段可声明探测结果（多条用 `;` 分隔，主题会自动剥离后展示）：

```text
unlock:yt=US,nf=JP,dp=US,gpt=US,tt=US,pv=US@1764050000
transit-route:ct=4809.4837,cu=10099.4837,cm=58453@1730000000
```

- `unlock:`：`@` 后为 Unix 秒级时间戳；也接受简写 `unlock:yt,nf,d+,gpt,tt,pv`，`!` 前缀表示受限；优先级为 **主题设置保存的结果（检测/手动）> 节点标签 > 外置插件快照**。
- `transit-route:`：`ct / cu / cm` 为电信 / 联通 / 移动，点号分隔回程经过的 ASN（不含 `AS`）；与主题保存的结果按 `measuredAt` 取较新者。

---

## 安装与使用

1. 前往 [Releases](https://github.com/kkj22882/komari-theme-luminapp/releases) 下载最新的 `Komari-Theme-LuminaPP-vX.Y.Z.zip`。
2. 登录 Komari 管理后台 → 主题管理 → 上传 ZIP 并启用 **Komari-Theme-LuminaPP**。
3. 进入后台「主题设置」（或访问 `/settings`）配置外观、卡片显示、延迟检测、资产统计与扩展探测。

> 原生探测需要节点 agent 允许远程执行：**不要**给 agent 加 `--disable-web-ssh`，也**不要**在安装页勾选「取消远程控制」。若节点侧已禁用远程控制，主题会自动按上表降级，不影响监控主体。

---

## 可选伴生插件联动

所有插件均为可选；未安装或未启用时对应模块自动隐藏，不影响核心功能：

| 插件 / 接口 | API 前缀 | 功能说明 |
| --- | --- | --- |
| **Transit Route Probe** | `/api/transit-route-probe/v1` | 可选的外置回程探测队列；主题在已安装时优先走插件（自动探测只对 helper 在线节点入队），未安装时使用内置原生检测 |
| **UnlockTest** | `/api/plugin/unlock-test` | 可选的外置解锁检测插件；仅兼容其只读快照作为兜底数据源（插件本身同样经 agent 远程执行，禁用后亦不可用） |
| **IP 信息检测** | `/api/public/ip-info/v1` | 实例详情页展示地理位置、ASN/运营商、原生/广播/任播分类、纯净度/风险评分与全球延迟，管理员可手动强制刷新 |

---

## 常见问题

**Q：解锁 / 纯净度 / 去程 / 回程检测失败或数据不更新？**
1. 到「探针运营中心」查看提示条：若显示「N 台节点已禁用远程执行」，说明这些节点 agent 带 `--disable-web-ssh`，属预期降级；其余节点应正常。
2. 若提示 `/api/admin/task/exec` 返回 **HTTP 403 且为 HTML 页面**，通常是反向代理 / WAF（如 SamWaf）把命令请求体当成命令注入拦截了，需在 WAF 给该站点加 `/api/admin/task/exec` 的 URL 白名单；主题新版会直接给出该提示。
3. 自动探测由浏览器驱动：需要**管理员已登录且标签页处于前台**（主题设置里对应开关打开），或手动点击「重测过期项 / 立即检测」。检查浏览器 `localStorage` 中是否残留旧的禁用标记（提示条可清除，6 小时也会自动过期）。
4. 查看 `POST /api/admin/task/exec` 是否要求两步验证（2FA）——面板会提示输入 6 位验证码。

**Q：后台仪表盘（尤其「24 小时流量」）加载很慢？**
- 这是 Komari 1.7.x 管理端仪表盘的单次全量 `public:queryMetrics`（9 个指标 × 全节点 × 24h，其中 `ping.latency_ms` 可能占大部分耗时）导致，属于上游查询设计问题，与主题无关。
- 数据侧可减少 `ping_tasks` 数量（尤其不再使用的任务）来按比例降低耗时；主题自身的「今日流量」查询已通过 `max_points` 上限优化（v1.2.3）。

**Q：主题升级后页面白屏 / 模块加载失败？**
- 刷新页面通常可恢复；仍失败时重新上传最新 ZIP 并清除站点缓存。主题自带模块加载失败的自动恢复逻辑。

**Q：如何确认已安装版本？**
- Komari 后台主题管理查看版本，或核对部署目录 `komari-theme.json` 的 `version`。

---

## 界面预览

### 首页总览与节点卡片

首页总览提供自定义文字评级，节点卡片同步展示流量额度、在线时长、费用与网络质量；支持常规主题与透明毛玻璃风格。

| 浅色模式 | 夜间模式 |
| :---: | :---: |
| ![首页总览与大卡片](docs/images/v1.1.9/overview-large-card-solid.png) | ![首页总览与大卡片夜间模式](docs/images/v1.1.9/overview-large-card-solid-dark.png) |
| ![首页总览与小卡片](docs/images/v1.1.9/overview-compact-card-solid.png) | ![首页总览与小卡片夜间模式](docs/images/v1.1.9/overview-compact-card-solid-dark.png) |

<details>
<summary>展开查看：透明毛玻璃背景预览（大卡片 / 小卡片）</summary>

| 浅色模式 | 夜间模式 |
| :---: | :---: |
| ![透明背景首页总览与大卡片](docs/images/v1.1.9/overview-large-card-glass.png) | ![透明背景首页总览与大卡片夜间模式](docs/images/v1.1.9/overview-large-card-glass-dark.png) |
| ![透明背景首页总览与小卡片](docs/images/v1.1.9/overview-compact-card-glass.png) | ![透明背景首页总览与小卡片夜间模式](docs/images/v1.1.9/overview-compact-card-glass-dark.png) |

</details>

### 实例详情

实例详情页优化 Ping 与负载图表展示，支持断点连线、手动刷新、GPU / 温度指标与节点消息展示。

| 浅色模式 | 夜间模式 |
| :---: | :---: |
| ![实例详情 Ping 图表](docs/images/v1.1.9/instance-ping.png) | ![实例详情 Ping 图表夜间模式](docs/images/v1.1.9/instance-ping-dark.png) |
| ![实例详情负载图表](docs/images/v1.1.9/instance-load.png) | ![实例详情负载图表夜间模式](docs/images/v1.1.9/instance-load-dark.png) |

### 移动端、资产统计与主题管理

<details>
<summary>展开查看：移动端预览（常规 / 透明背景）</summary>

| 浅色模式 | 夜间模式 |
| :---: | :---: |
| ![移动端总览与小卡片](docs/images/v1.1.9/mobile-overview-solid.png) | ![移动端总览与小卡片夜间模式](docs/images/v1.1.9/mobile-overview-solid-dark.png) |
| ![移动端透明背景总览与小卡片](docs/images/v1.1.9/mobile-overview-glass.png) | ![移动端透明背景总览与小卡片夜间模式](docs/images/v1.1.9/mobile-overview-glass-dark.png) |

</details>

<details>
<summary>展开查看：资产统计、主题管理与离线节点状态</summary>

| 资产统计 | 离线节点状态 |
| :---: | :---: |
| ![资产统计](docs/images/v1.1.7/asset-summary.png) | ![离线节点状态](docs/images/v1.1.7/offline-card.png) |

| 总览评级配置 | 小卡片与资产统计配置 |
| :---: | :---: |
| ![总览评级配置](docs/images/v1.1.7/settings-overview.png) | ![小卡片与资产统计配置](docs/images/v1.1.7/settings-card-cost.png) |

</details>

---

## 自定义视频背景

桌面端可在主题管理中将背景类型切换为 **视频**（支持浅色 / 深色分别指定地址）。内置一个静音 H.264 循环测试视频：

```text
/assets/LanternRivers_1080p15fps2Mbps3s.mp4
```

使用自己的视频时，推荐 **MP4（H.264、无音轨、短循环）** 或浏览器兼容的 WebM。

> 视频仅在宽屏、非触摸主设备且用户未启用「减少动态效果」或省流量模式时加载；其他情况自动回退为已配置的背景图。

### 方式一：VPS 上传自定义视频

主题视频资源位于 Komari 数据目录下（`<数据目录>/theme/LuminaPP/dist/assets`）。常见 docker 部署为 `/komari/data/theme/LuminaPP/dist/assets`，本仓库示例部署为 `/data/apps/komari/data/theme/LuminaPP/dist/assets`，**请按你的安装/挂载路径调整**：

```text
<你的 Komari 数据目录>/theme/LuminaPP/dist/assets
```

自定义视频文件名请勿与内置测试视频同名（以 `my-background.mp4` 为例）：

1. 先把视频上传到数据目录（如 `/komari`，按实际挂载替换）作为长期备份（本地执行，`VPS_IP` 替换为服务器地址）：

   ```bash
   scp ./background.mp4 root@VPS_IP:/komari/my-background.mp4
   ```

2. 登录 VPS，复制到主题资源目录：

   ```bash
   ssh root@VPS_IP
   cp -f /komari/my-background.mp4 <数据目录>/theme/LuminaPP/dist/assets/my-background.mp4
   chmod 644 <数据目录>/theme/LuminaPP/dist/assets/my-background.mp4
   ```

3. 在主题管理中启用自定义背景并选择 **视频**，将地址改为 `/assets/my-background.mp4`，保存后刷新。

> 更新或重装主题会覆盖 `dist/assets/`，保留备份文件后只需重复第 2 步。

### 方式二：自行构建打包

将视频以独立文件名放入 `public/assets/`（如 `public/assets/my-background.mp4`），执行 `npm run package` 自动打入主题 ZIP，随后在主题管理填写 `/assets/my-background.mp4`。

---

## 本地开发与构建

### 环境要求

- **Node.js**：`>= 20.19`（推荐 Node.js 22 LTS，与 CI 一致）
- **npm**：`>= 10`

### 常用命令

```bash
npm install         # 安装依赖
npm run dev         # 启动 Vite 开发服务器
npm run lint        # ESLint 代码检查
npm run typecheck   # TypeScript 类型检查（tsc -b）
npm run test        # 运行全部 Vitest 单元测试
npm run test:watch  # 监听模式运行单元测试
npm run build       # 类型检查 + Vite 生产构建
npm run package     # 构建并生成 preview.png 与 Komari-Theme-LuminaPP-vX.Y.Z.zip
npm run release     # 校验版本号对齐 + 完整构建打包（供本地 / CI 发布使用）
```

### 本地 UI 审查（无需 Komari 后端）

```bash
npm run dev -- --host 0.0.0.0
```

开发地址后追加 `?mock=1` 启用本地模拟数据（覆盖正常、高负载、临期、离线、多地区与多币种节点），仅 Vite 开发环境生效；移除参数恢复真实接口。

### 项目结构

```text
.
├── src/
│   ├── components/     # 业务与通用组件（instance / node / shell / theme / traffic / ui）
│   ├── dev/            # 本地开发 Mock API（?mock=1）
│   ├── hooks/          # 自定义 React Hooks（含远程执行可用性订阅）
│   ├── pages/          # 路由页面（Home / Instance / Traffic / Observatory / Assets / Compare / ThemeManage / NotFound）
│   ├── services/       # Komari API、RPC2、WebSocket、远程执行封装与伴生插件客户端
│   ├── styles/         # 样式文件与设计 Token
│   ├── types/          # Zod Schema 与 TypeScript 类型定义
│   ├── utils/          # 格式化、计费、排序、路由 / 解锁 / 标签解析等纯函数
│   ├── App.tsx         # 应用根组件
│   ├── router.tsx      # 路由表
│   └── main.tsx        # 应用入口
├── public/             # 静态资源（favicon、PWA 图标、国旗、OS Logo、内置视频）
├── docs/images/        # README 预览截图与 preview.png 源文件
├── scripts/            # 预览图同步、ZIP 打包与版本发布校验脚本
├── .github/
│   ├── workflows/      # GitHub Actions：PR 校验 + tag 发布
│   └── release-notes/  # 各版本 Release Notes（vX.Y.Z.md）
├── komari-theme.json   # Komari 主题清单与后台设置入口配置
├── index.html          # HTML 模板与首屏外观/背景预注入脚本
├── package.json        # 依赖与脚本配置
├── vite.config.ts      # Vite 与 Vitest 配置
├── tsconfig.json       # TypeScript 工程配置
└── eslint.config.js    # ESLint 配置
```

---

## 发版流程

`.github/workflows/build-package.yml` 在 **Pull Request** 时运行 `lint`、`test` 与打包校验（不发布）；推送 `vX.Y.Z` tag 时额外发布 GitHub Release。发版前请确保：

1. `package.json`、`komari-theme.json` 与 `package-lock.json` 中的 `version` 一致，且与目标 tag（`vX.Y.Z`）匹配；
2. 已新增对应的 `.github/release-notes/vX.Y.Z.md`（缺失会导致 tag 工作流失败）。

推荐流程（详见 [CONTRIBUTING.md](./CONTRIBUTING.md)）：日常修复合入 `develop` 累积并跑 CI，**不要按单个修复频繁发版**；准备发版时统一把版本号三处对齐到 `vX.Y.Z`、补 `release-notes/vX.Y.Z.md`，再把 `develop` 合入 `main` 并在 `main` 打 tag 触发 Release。

---

## 更新日志

完整变更见 [Release Notes](https://github.com/kkj22882/komari-theme-luminapp/releases) 与 `.github/release-notes/`。

- **v1.2.3（优化）**：今日流量查询减负——上下行速率采样上限 48 点（峰值数值不变，峰值时刻精度约 20~30 分钟）；35 节点规模下响应体积稳定约 952KB → 228KB（-76%），耗时通常下降，但受服务端缓存与并发影响会波动。
- **v1.2.2（修复 / 增强）**：节点禁用远程控制（`--disable-web-ssh`）时自动降级与提示；WAF 非 JSON 403 可读提示；回程插件按 helper roster 过滤入队；「清理失效节点数据」按钮（hydrated 防护 + 二次确认）；PR CI 门禁。
- **v1.2.1**：三网回程保留重复 ASN 与多跳路径；仅在真正抵达目标时接受结果。
- **v1.2.0**：轻玻璃材质、多线路图表风格、观测站、首页搜索快捷键。

---

## 致谢与参考

- 特别感谢 [stqfdyr/komari-theme-Lumina](https://github.com/stqfdyr/komari-theme-Lumina) 开源原版 Lumina 主题。
- 特别感谢 [Montia37/komari-theme-purcarte](https://github.com/Montia37/komari-theme-purcarte) 提供视频背景思路与内置测试视频素材。
- 感谢 Komari 官方主题、Mochi 等社区项目提供的设计与实现灵感。
- [Komari](https://github.com/komari-monitor/komari) · [Komari 主题开发文档](https://komari-document.pages.dev/) · [komari-theme-Lumina](https://github.com/stqfdyr/komari-theme-Lumina) · [komari-theme-purcarte](https://github.com/Montia37/komari-theme-purcarte)

## Star History

<a href="https://www.star-history.com/?repos=kkj22882%2Fkomari-theme-luminapp&type=timeline&legend=bottom-right">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=kkj22882/komari-theme-luminapp&type=timeline&theme=dark&legend=bottom-right" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=kkj22882/komari-theme-luminapp&type=timeline&legend=bottom-right" />
   <img alt="Star History Chart" src="https://api.star-history.com/chart?repos=kkj22882/komari-theme-luminapp&type=timeline&legend=bottom-right" />
 </picture>
</a>
