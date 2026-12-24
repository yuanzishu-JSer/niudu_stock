# Repository guidance

单仓库双目录：`apps/web`（Vue 3 + Vite 前端）与 `apps/api`（Node 22 + TypeScript 离线数据管线）。根目录只放编排、共享文档与既有 Python 工具，不要在这里再加源码或依赖目录。

## 从根目录操作

- `npm run dev` / `npm run build` / `npm run preview`：委托给 `apps/web`。
- `npm run test`：依次运行前端 Vitest 与后端 Vitest；单测某端用 `npm run test:web` / `npm run test:api`。
- `npm run data:collect`、`npm run data:compute`、`npm run data:status`：委托给 `apps/api` 的离线管线。
- `npm run data:funds`：运行既有 Python 资金快照脚本 `scripts/collect_funds.py`。
- 不设置 `TUSHARE_TOKEN` 时所有离线命令与测试都应可运行且不发起网络请求。

## 目录路由

- 前端细则（路由、组件、图表注册、mock 契约、资金页数据）：读 `apps/web/AGENTS.md`。工作目录设在 `apps/web` 可以减少无关上下文。
- 后端细则（SQLite 表、Tushare 采集、情绪领域计算、快照发布）：读 `apps/api/AGENTS.md`。工作目录设在 `apps/api`。
- `docs/` 是两个子项目共享的唯一口径来源：`docs/superpowers/specs/2026-12-24-market-sentiment-design.md`（情绪页设计）、`docs/sentiment-data.md`（Tushare 权限与覆盖验证）、`docs/funds-data.md`（资金页数据）。改动口径先改文档，再同时改两端。
- `scripts/` 保留既有 Python 3.10+ 标准库工具：`collect_funds.py` 产出 `apps/web/public/data/funds.json`；`verify_sentiment_data.py` 与 `test_verify_sentiment_data.py` 用于拿到 Token 后的权限/覆盖验证，不要重写。
- `deploy/` 仅预留部署编排；当前没有常驻服务。
- `.superpowers/` 是历史头脑风暴产物，不作为实现依据。

## 安全与约定

- `TUSHARE_TOKEN` 只在 `apps/api` 或 Python 采集脚本的运行环境读取，绝不写入 Vite 环境变量、前端代码、快照或日志。
- 前端产生的数据文件统一放 `apps/web/public/data/`（`funds.json`、`sentiment.json`），由对应管线原子替换。
- 修改领域口径时，Python 验证脚本、后端 TS 领域模块与前端 `src/domain` 三处必须同步，并在 `docs/` 记录实测状态。
