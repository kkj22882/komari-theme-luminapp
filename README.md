# Komari-Theme-LuminaPP

基于 [komari-theme-Lumina](https://github.com/stqfdyr/komari-theme-Lumina) 的增强分支，使用 React 19 + TypeScript + Vite 8 + Tailwind CSS 4 构建的 [Komari](https://github.com/komari-monitor/komari) 服务器监控主题。

<p align="center">
  <img src="docs/images/theme-preview.png" alt="Komari-Theme-LuminaPP 综合预览" width="90%">
</p>

> 一直以来，比较支持这样一个观点：**如果有比较特殊的需求，并且自己具备相关能力，最好可以进行二次开发**，原因主要有几点：
> 1. 需考虑大方向设计维护。毕竟公用产品，但每个兄弟的审美、习惯和需求都有所不同，“众口难调”，自己喜欢的才是最好的。
> 2. 能力、精力有限。我是后端开发，前端也仅是通过 Vibe Coding 完成。如果兄弟具备前端开发能力，最好是再开发。
> 3. 版本存在滞后性。有问题或者好建议我会记录并在后续版本中处理，但现实本职与生活影响，时间并非充裕。
>
> 产品最初的价值和目标，是希望兄弟们用得、看得、体验舒服。所以，无论是建议、功能优化、交互逻辑、设计思路，还是发现 Bug，都非常欢迎积极、开放地提交 Issue。

---

## 核心特性

### v1.2.1 回程检测修复
- 完整保留原生回程输出中的重复 ASN 与多跳路径，不再在 8 个 ASN 后截断。
- 北京 / 上海 / 广州三网结果仅在确实抵达对应目标时接受，兼容脚本输出的目标 IPv4 映射；旧版输出格式继续按原有规则解析。
- 不更改设置结构或后端接口；已有配置继续有效。

### v1.2.0 轻玻璃 · 观测站
- **卡片表面材质预设**：外观设置新增 `classic`（经典）/ `frost`（轻玻璃）/ `tint`（染色玻璃）/ `contrast`（高对比）四档，默认 `classic` 与旧版逐像素一致；材质只通过颜色、描边、阴影与内嵌微面板令牌表达，不对整张卡片使用 `backdrop-filter`。微面板与离线节点降饱和仅在非经典材质下生效。
- **多线路图表风格**：多线路 Ping 的延迟/丢包图表可选 `bars`（柱条，默认）或 `sparkline`（折线）；折线只连接有值样本、缺数据处断开，保留悬停提示与无障碍摘要。
- **观测站（`/observatory`）**：只读页面，将多节点 × 多探测任务整理为延迟矩阵、可用性条带与最近持续 ≥ 5 分钟的离线事件；支持 `1h / 6h / 24h / 7d` 时间范围、搜索、分组筛选、仅看异常与排序，按节点按需查询、失败仅标记该行、不新增轮询；入口位于首页浮动控件「多机对比」旁。
- **首页搜索快捷键**：按 `/` 聚焦搜索框并全选，`Esc` 清空并失焦；输入框、模态框与输入法组合输入时不会抢键。
- **兼容性**：无后端 / API 变更、无新增依赖、无新增常驻轮询；新设置缺省即默认值，备份导入忽略未知键，切回 `classic` / `bars` 即可恢复旧外观；减弱动效下遵循 `prefers-reduced-motion`，旧存储键与清理逻辑不变。

### 视图与外观定制
- **四档节点视图**：桌面端支持 **大卡片 / 小卡片 / 迷你卡片 / 列表** 四档切换，移动端支持 **大卡片 / 小卡片 / 迷你卡片**，管理员可分别设定默认档位。
- **外观与背景系统**：支持浅色 / 深色 / 跟随系统与深色深度调节；支持桌面与移动端独立背景图、桌面视频背景（支持浅/深色双视频）、桌面节点地图背景、卡片毛玻璃透明度与 6 种环境动效（樱花、细雨、缓雪、秋叶、彩纸、烟花）。
- **站点规范与 PWA**：遵循 Komari 标题/描述占位约定，后台「站点标题」「站点描述」直接生效；提供完整的 favicon、PWA 图标与独立站点页脚。

### 首页巡检与节点展示
- **总览与评级**：支持顶部节点总览与自定义文字评级（流量、带宽、资产），支持定时自动隐藏顶部信息。
- **节点地图流动可视化**：桌面节点地图支持常驻拓扑底网、按实时流量加权的双色光流粒子与落点涟漪，悬停地区节点弹出毛玻璃详情浮卡并支持点击联动地区筛选。
- **分组、地区与排序**：根据后端配置生成分组与地区筛选栏，桌面端支持登录管理员长按拖拽或 `Alt + ←/→` 键盘调整分组/地区顺序；内置多字段排序与节点隐藏。
- **「需要关注」零占高告警与状态微闪**：基于 CPU/内存/磁盘、剩余流量与到期时间的滞回防抖顶边告警书签（不因多网丢包触发满屏黄框，离线自动过滤实时残影），搭配上线/离线/告警一次性边缘微闪、离线节点「最后在线」时间与四档结构化骨架屏。
- **单 / 多线路延迟检测**：支持为首页节点绑定单线路或多线路 Ping 任务（多线路采用「线路名 → 延迟图形 → 延迟数值 → 丢包图形 → 丢包数值」5 列单行工整对齐，单线路自动标注探测点名称）；支持为未绑定节点按需开启模拟延迟兜底，设置页支持节点绑定列表展开/收缩。
- **IP 纯净度评分 & 多库 IP 类型（IPv4 + IPv6 双栈，零插件）**：参考 `ip.net.coffee` / `ipsuper.com` / `ipfinal.com` 体系，通过 Komari 原生远程执行免 Key 并发查询 `ipapi`、`IPinfo`、`IP2Location`、`ProxyCheck`（并支持管理员在设置页临时填写免费 Key 启用 `AbuseIPDB`、`ipregistry`；Key 仅保存在当前页面内存中，点击检测时会随远程命令下发到所选节点，请使用可撤销、限额的专用 Key），纯净度评分与机房/广播属性解耦、不暴露真实 IP；卡片 `V4` / `V6` 药丸升级为着色评分徽标，悬停弹出毛玻璃报告卡，展示多库 IP 类型（使用/公司类型）与风控对照表、6 项风险体检与场景适配度。
- **IP 解锁胶囊（零插件开箱即用）**：以简洁胶囊（`● YT` `● NF` `● D+` `● GPT` `● TT` `● PV`，已解锁淡绿、未解锁淡红，支持扩展 `CL / GM / SP / RD / BILI`）在大卡、小卡、迷你卡、列表视图与实例详情页展示解锁状态；支持在主题管理页通过 **Komari 原生远程执行（纯 `curl` 并发探测，支持 2FA）一键检测**、**按节点手动点选**、节点 `tags` 中 `unlock:` 声明，以及兼容外置 `UnlockTest` 插件快照。
- **三网回程检测（零插件、支持多系统与 Alpine）**：主题内置纯 POSIX `sh` 路由追踪引擎，通过 Komari 原生远程执行在 Debian / Ubuntu / CentOS / Rocky / Arch / **Alpine（BusyBox `ash`）** 等多系统节点一键或按节点手动探测北京 / 上海 / 广东三网回程（按 `nexttrace → traceroute → mtr → tracepath → ping` 自动降级，并结合 Cymru DNS 与骨干网段识别 ASN），无需安装第三方插件或 `systemd` 助手；同时保留外置 `Transit Route Probe` 插件兼容。
- **大陆 VPS 智能槽位替换**：针对无回程和无解锁的中国大陆节点，国内外混排视图下自动在对应槽位展示等高的硬件规格胶囊（核数 / 内存 / 磁盘 / 虚拟化）与环境属性胶囊（`● 中国大陆` / CPU / 架构 / 内核），零空洞且同排卡片严丝合缝对齐。
- **精细卡片信息与自愈体验**：支持按服务器自定义每月流量重置日、今日流量峰值悬浮窗、TCP/UDP 连接数、商家直达链接与图标，以及覆盖升级主题后的动态模块加载失败自动恢复。

### 独立页面与实例详情
- **实例详情（`/instance/:uuid`）**：基于 uPlot 的高性能 Ping 与负载历史图表（支持断点连线、手动刷新与多时间范围）；新增 GPU 使用率、显卡温度、系统温度与 Agent 节点消息展示；关闭历史记录时给出明确提示。
- **今日流量（`/traffic`）**：汇总全站当日上/下行总流量、峰值时刻与各节点速率趋势图。
- **资产统计（`/assets`）**：汇总服务器费用、按账单周期折算的剩余价值、收购溢价与多币种汇率换算（支持自定义汇率 API），可控制是否向未登录访客展示费用。
- **主题管理（`/settings`）**：已在 `komari-theme.json` 中声明 `configuration`（redirect），Komari 服务端 > 1.2.0 可直接从后台「主题」菜单进入；同时兼容旧入口 `/?view=theme-manage`。
- **探针运营中心**：在主题设置页统一汇总回程、去程、解锁与 IP 纯净度探测的结果覆盖率、最近运行时间、数据新鲜度与自动补测状态；展示待测过期/缺失数量、下次自动运行时间和失败退避，可一键重测过期项，并记录探测结果变化历史。去程、解锁、IP 纯净度与回程均可配置自动探测间隔、冷却时间和「仅补缺失结果」，只对在线节点运行，失败指数退避重试。
- **事件与告警中心**：应用打开期间（切换页面不会中断）按实时指标生成离线、CPU、内存、磁盘、流量、到期与上报停滞事件，并新增探测变化与探测失败事件；支持活动/已恢复时间线、逐条确认、全部确认、清除已恢复事件、提示音、免打扰时段和浏览器桌面通知。告警阈值支持全局值、节点/分组级覆盖、滞回宽度、上报停滞分钟数与维护节点名单。事件记录保存在当前浏览器，清除站点数据后会丢失。
- **配置备份、预设与模块重置**：支持导出/导入主题设置 JSON（导入前差异预览、合并导入或完整替换）、保存浏览器本地预设，以及按「外观与背景 / 首页、卡片与 Ping / 费用、资产与流量重置 / 探针配置与探测结果」模块恢复默认值。

---

## 安装与使用

1. 前往 [Releases](https://github.com/kaomu/komari-theme-luminapp/releases) 下载最新的主题压缩包 `Komari-Theme-LuminaPP-vX.Y.Z.zip`。
2. 登录 Komari 管理后台，进入 **主题管理** 上传该 ZIP 包并启用 **Komari-Theme-LuminaPP**。
3. 进入后台「主题设置」（或直接访问站点 `/settings`）按需配置外观、卡片显示项、延迟检测、资产统计与扩展功能。

---

## 可选伴生插件联动

主题原生支持以下 Komari 伴生插件；**所有插件均为可选扩展**，未安装或未启用时对应模块自动隐藏，不影响主题核心功能：

| 插件 / 接口 | API 前缀 | 功能说明 |
| --- | --- | --- |
| **Transit Route Probe（可选增强）** | `/api/transit-route-probe/v1` | 主题已内置纯 POSIX `sh` 原生回程检测（支持多系统与 Alpine，无需插件与助手）；若额外安装了该伴生插件，管理页也支持按需切换回插件队列 |
| **UnlockTest（可选增强）** | `/api/plugin/unlock-test` | 主题已内置原生远程检测、手动配置与 `unlock:` 标签支持；若额外安装了 `Komari-Plugin-UnlockTest`，也会自动兼容其只读快照作为兜底数据源 |
| **IP 信息检测** | `/api/public/ip-info/v1` | 在实例详情页展示地理位置、ASN/运营商、原生/广播/任播 IP 分类、纯净度/风险评分与全球延迟，管理员支持手动强制刷新 |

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

桌面端可在主题管理中将背景类型切换为 **视频**（支持浅色/深色分别指定视频地址）。主题内置一个静音 H.264 循环测试视频，默认站内路径为：

```text
/assets/LanternRivers_1080p15fps2Mbps3s.mp4
```

使用自己的视频时，推荐使用 **MP4（H.264、无音轨、短循环）** 或浏览器兼容的 WebM。

> 视频仅在宽屏、非触摸主设备且用户未启用“减少动态效果”或省流量模式时加载；其他情况自动回退为已配置的背景图。

### 方式一：VPS 上传自定义视频

Komari 常见安装目录下，主题视频资源位置为：

```text
/komari/data/theme/LuminaPP/dist/assets
```

自定义视频文件名请勿与内置测试视频同名（下面以 `my-background.mp4` 为例）：

1. 先把视频上传到 `/komari` 作为长期备份（在本地电脑执行，将 `VPS_IP` 替换为服务器地址）：

   ```bash
   scp ./background.mp4 root@VPS_IP:/komari/my-background.mp4
   ```

2. 登录 VPS，将备份视频复制到主题资源目录：

   ```bash
   ssh root@VPS_IP
   cp -f /komari/my-background.mp4 /komari/data/theme/LuminaPP/dist/assets/my-background.mp4
   chmod 644 /komari/data/theme/LuminaPP/dist/assets/my-background.mp4
   ```

3. 在主题管理中启用自定义背景并选择 **视频**，将视频地址改为 `/assets/my-background.mp4`，保存后刷新页面。

> 更新或重新安装主题后会覆盖 `dist/assets/`。保留 `/komari/my-background.mp4` 备份后，升级完成只需重新执行第 2 步的两条命令即可恢复。

### 方式二：自行构建打包

将视频以独立文件名放入 `public/assets/`（例如 `public/assets/my-background.mp4`），执行 `npm run package` 后会自动打入主题 ZIP 包，随后在主题管理中填写 `/assets/my-background.mp4` 即可。

---

## 本地开发与构建

### 环境要求

- **Node.js**：`>= 20.19`（推荐 Node.js 22 LTS，与 CI 环境一致）
- **npm**：`>= 10`

### 常用命令

```bash
npm install         # 安装依赖
npm run dev         # 启动 Vite 开发服务器
npm run lint        # ESLint 代码检查
npm run typecheck   # TypeScript 类型检查（tsc -b）
npm run test        # 运行 Vitest 单元测试
npm run test:watch  # 监听模式运行单元测试
npm run build       # 类型检查 + Vite 生产构建
npm run package     # 构建并生成 preview.png 与 Komari-Theme-LuminaPP-vX.Y.Z.zip
npm run release     # 校验版本号对齐 + 完整构建打包（供本地/CI 发布使用）
```

### 本地 UI 审查（无需 Komari 后端）

无需连接真实 Komari 后端即可预览完整数据界面：

```bash
npm run dev -- --host 0.0.0.0
```

在开发地址后追加 `?mock=1` 即可启用本地模拟数据（覆盖正常、高负载、临期、离线、多地区与多币种节点）。该模式仅在 Vite 开发环境生效，生产构建不包含测试数据；移除查询参数即可恢复真实接口。

### 项目结构

```text
.
├── src/
│   ├── components/     # 业务与通用组件（instance / node / shell / theme / traffic / ui）
│   ├── dev/            # 本地开发 Mock API（?mock=1）
│   ├── hooks/          # 自定义 React Hooks
│   ├── pages/          # 路由页面（Home / Instance / Traffic / Observatory / Assets / ThemeManage / NotFound）
│   ├── services/       # Komari API、RPC2、WebSocket 与伴生插件客户端
│   ├── styles/         # 样式文件与设计 Token
│   ├── types/          # Zod Schema 与 TypeScript 类型定义
│   ├── utils/          # 格式化、计费、排序、路由解析等纯函数工具
│   ├── App.tsx         # 应用根组件
│   ├── router.tsx      # 路由表
│   └── main.tsx        # 应用入口
├── public/             # 静态资源（favicon、PWA 图标、国旗、OS Logo、内置视频）
├── docs/images/        # README 预览截图与 preview.png 源文件
├── scripts/            # 预览图同步、ZIP 打包与版本发布校验脚本
├── .github/
│   ├── workflows/      # GitHub Actions 自动构建与发布工作流
│   └── release-notes/  # 各版本 Release Notes（vX.Y.Z.md）
├── komari-theme.json   # Komari 主题清单与后台设置入口配置
├── index.html          # HTML 模板与首屏外观/背景预注入脚本
├── package.json        # 依赖与脚本配置
├── vite.config.ts      # Vite 与 Vitest 配置
├── tsconfig.json       # TypeScript 工程配置
└── eslint.config.js    # ESLint 配置
```

### 发布流程

推送 `vX.Y.Z` Tag 时，GitHub Actions（`.github/workflows/build-package.yml`）会自动执行 `lint`、`test` 与 `npm run release`，并发布 GitHub Release。发版前请确保：

1. `package.json` 与 `komari-theme.json` 中的 `version` 一致，且与目标 Tag（`vX.Y.Z`）匹配。
2. 已新增对应的 `.github/release-notes/vX.Y.Z.md` 发布说明文件。

---

## 致谢

- 特别感谢 [stqfdyr/komari-theme-Lumina](https://github.com/stqfdyr/komari-theme-Lumina) 开源原版 Lumina 主题。
- 特别感谢 [Montia37/komari-theme-purcarte](https://github.com/Montia37/komari-theme-purcarte) 提供视频背景的设计思路与内置测试视频素材。
- 感谢 Komari 官方主题、Mochi 等社区项目为 Komari 生态提供的设计与实现灵感。

## 参考

- [Komari](https://github.com/komari-monitor/komari)
- [komari-theme-Lumina](https://github.com/stqfdyr/komari-theme-Lumina)
- [komari-theme-purcarte](https://github.com/Montia37/komari-theme-purcarte)
- [Komari 主题开发文档](https://komari-document.pages.dev/)

## Star History

<a href="https://www.star-history.com/?repos=kaomu%2Fkomari-theme-luminapp&type=timeline&legend=bottom-right">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=kaomu/komari-theme-luminapp&type=timeline&theme=dark&legend=bottom-right" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=kaomu/komari-theme-luminapp&type=timeline&legend=bottom-right" />
   <img alt="Star History Chart" src="https://api.star-history.com/chart?repos=kaomu/komari-theme-luminapp&type=timeline&legend=bottom-right" />
 </picture>
</a>
