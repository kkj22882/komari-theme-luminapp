# 贡献与分支规范

本仓库采用「开发分支日常迭代、稳定主线按版本发布」的流程，**不要为每个小修复单独发版或打 tag**。

## 分支模型

| 分支 | 用途 | CI |
| --- | --- | --- |
| `develop` | 日常开发与收集 bug 修复；多个未发布修复都合到这里测试 | push / PR 自动运行 lint、test、打包校验（不发布 Release） |
| `main` | 稳定分支，只在准备发版时从 `develop` 合入 | PR 校验；打 `vX.Y.Z` tag 触发 Release |
| `feature/*` / `fix/*` | 单个需求的短分支，从 `develop` 拉出，完成后合回 `develop` | PR 校验 |

## 日常开发流程

1. 从 `develop` 创建功能或修复分支（如 `fix/probe-2fa`）。
2. 在分支上修改代码、补测试；推送到远端后由 CI 跑 `lint` / `test` / 打包校验。
3. 需要真机验证或修复上线时，用分支构建 **dev 版本** 主题包（版本号自动为 `<当前版本>-dev.<短sha>`，本地可用 `npm run stamp:dev && npm run release`，或下载 Actions artifact）部署；**修复版本可以直接部署到线上，但不要打 tag、不要发 GitHub Release**。部署前仍须备份原主题目录。
4. PR 合入 `develop`；多个修复先在 `develop` 上累积，**不在每次提交时改版本号、不加 release note**。
5. 准备发版时统一做：
   - 确认 `develop` CI 通过且没有未完成的高优先级问题；
   - 三处版本号对齐到目标版本（`package.json`、`komari-theme.json`、`package-lock.json`）；
   - 新增 `.github/release-notes/vX.Y.Z.md`；
   - 合入 `main`，在 `main` 打 `vX.Y.Z` tag 并推送，等待 Release 工作流完成；
   - 需要上线时再按部署流程备份并覆盖主题目录。

## 修复版本部署（不发 Release）

- 用于线上验证/紧急修复：从 `develop` 或 `fix/*` 构建 dev 包（版本形如 `1.2.4-dev.20dcc92`），备份 `theme/LuminaPP` 后覆盖部署即可。
- 不打 `vX.Y.Z` tag、不创建 GitHub Release、不在 `main` 上改动版本号；正式版本仍按下面的节奏批量发布。
- 部署后 `komari-theme.json` 的 `version` 会显示带 `-dev.<sha>` 后缀，属预期；正式发版时会改回 `vX.Y.Z`。

## 发版节奏

- 按「一批修复 / 一个功能批次」发布一个版本，不按单个 commit 发版。
- 版本号遵循 semver：修复类 `PATCH`、功能类 `MINOR`（当前主线为 1.x）。
- 发版前必须保证：`npm run lint`、`npm run test`、`npm run release` 全部通过，且版本号三处一致、release notes 存在。
- CI 会在非 tag 构建（分支 / PR）时自动把版本临时改为 `<当前版本>-dev.<短sha>`（例如 `1.2.4-dev.8b40a64`）并产出同名 zip，**仅供测试，切勿用于正式部署**；正式版本只来自 `vX.Y.Z` tag 的 Release 资产。
- 本地执行 `npm run stamp:dev` 会改写工作区的 `package.json` / `komari-theme.json` / `package-lock.json`（不改 git 索引）；构建完成后请还原：`git checkout -- package.json komari-theme.json package-lock.json`，避免把 `-dev.<sha>` 版本号误提交到 `develop`。

## 提交与代码要求

- 不提交 `node_modules/`、`dist/`、`*.zip`、本地备份或密钥文件。
- 涉及主题设置结构变更时保持向后兼容（读取旧值 + 提供默认值）。
- 每个 bug 修复尽量附带回归测试（Vitest）。
