# 观市 · mini-stock

A 股市场观察站。同一个仓库包含两个平级子项目：

- `apps/web`：Vue 3 + Vite + TypeScript（总览、资金、情绪）。
- `apps/api`：NestJS HTTP 服务（`/api/v1` 数据接口、Better Auth 认证）及独立的 Tushare 采集和指标计算任务。
- `scripts/`：Python 3.10+ 权限和覆盖验证工具，以及独立资金导出脚本（手动运行时写入 `.cache/funds.json`）。日常采集使用 `apps/api` 的 TypeScript 任务。
- `docs/`：设计与数据口径文档；`deploy/` 预留部署配置。

## 开发

使用 Node 22.12+ 与 MySQL 8.0。参照 `apps/api/.env.example` 在 `apps/api/.env` 配置 `DATABASE_URL` 和 `BETTER_AUTH_SECRET`，然后从仓库根目录运行：

```powershell
npm ci --prefix apps/web
npm ci --prefix apps/api
npm run db:generate
npm run db:deploy
npm run dev        # http://127.0.0.1:5173，/api 转发到 3000
npm run build
```

数据管线（另开采集终端）：

```powershell
$env:TUSHARE_TOKEN = '你的 Token'   # 仅采集端需要
npm run data:verify                 # 抽样检查账号权限
npm run data:update                 # 行情、计算、发布和资金
npm run data:status                 # 查看采集状态
```

分步运行：

```powershell
npm run data:collect
npm run data:compute
npm run data:funds
```

测试：`npm test` 依次运行前后端 Vitest。

## 文档

- `AGENTS.md`：仓库路由与操作约定（子项目细则见 `apps/web/AGENTS.md`、`apps/api/AGENTS.md`）。
- `docs/api-pipeline.md`：数据管线命令、表结构、快照契约与当前验证状态。
- `docs/sentiment-data.md`：Tushare 权限与覆盖验证方法及现状。
- `docs/funds-data.md`：资金页数据接入与单位。
- `docs/superpowers/specs/2026-12-24-market-sentiment-design.md`：市场情绪页设计口径。

## 当前状态

- 业务数据通过 Prisma 存入 MySQL，前端仅通过 API 读取。未发布数据时显示空状态；2000 积分账号权限和真实数据覆盖待持 Token 实测。
