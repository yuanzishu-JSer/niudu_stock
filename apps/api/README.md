# apps/api 后端服务

`apps/api` 是“观市 · A 股市场观察站”的后端：提供 `/api/v1` 数据接口与 `/api/auth` 认证接口，并包含一套可独立运行（经 tsx）的离线采集、指标计算与数据发布管线。HTTP 服务与离线任务共享同一套 Prisma schema 与数据库。

- 框架：NestJS 12（Express 5）+ TypeScript（CommonJS 构建）
- 数据：Prisma 6 + MySQL 8.0（35 张业务表，中文表/字段注释）
- 认证：Better Auth（Prisma Adapter，邮箱密码）
- 校验：zod strict DTO
- 测试：Vitest（离线用例 + MySQL 门控集成用例）

接口契约与部署口径的唯一事实源是 `../../docs/api-pipeline.md`；给协作者/AI 的硬性规则见 `AGENTS.md`。本文件面向新加入的维护者，串起“怎么跑、代码怎么组织、改动注意什么”。

## 快速开始

要求 Node `>=22.12`（Better Auth 为 ESM-only 包，CommonJS 构建依赖 Node 22.12+ 的 `require(ESM)`）。

```powershell
# 仓库根目录：安装后端依赖（需同时启动前端时再执行 npm ci --prefix apps/web）
npm ci --prefix apps/api

# 进入 apps/api 配置环境变量并初始化数据库
cd apps/api
Copy-Item .env.example .env
# 编辑 .env，至少填写 DATABASE_URL；需要认证/会员接口时再填写 BETTER_AUTH_SECRET

npm run db:generate
npm run db:deploy
npm run db:status

npm run dev        # 只启动后端（默认 127.0.0.1:3000）
```

回到仓库根目录运行 `npm run dev` 可同时启动 `apps/web`（5173）与 `apps/api`（3000），前提是已安装前端依赖。也可以只启动后端：在 `apps/api` 下运行 `npm run dev`（`nest start --watch`）。

### 环境变量

| 变量 | 说明 |
| --- | --- |
| `DATABASE_URL` | MySQL 连接串，密码特殊字符须 URL 编码 |
| `BETTER_AUTH_SECRET` | Better Auth 签名密钥；所有 API 实例必须使用同一个固定值。缺失时启动仅告警，匿名数据接口仍可用，但认证与会员接口会报错 |
| `BETTER_AUTH_URL` | 对外站点地址（如 `https://example.com`）；未设置时默认 `http://127.0.0.1:5173` 并信任本地 Vite 开发地址 |
| `TRUST_PROXY` | 仅在反向代理会覆盖 `X-Real-IP` 时设为 `1`；否则所有请求共用本机限流配额 |
| `TUSHARE_TOKEN` | 仅离线采集任务使用；绝不写入前端、快照、日志或提交到仓库 |

### 常用命令

| 命令（在 `apps/api` 下） | 作用 |
| --- | --- |
| `npm run dev` | 监听源码启动 HTTP 服务 |
| `npm run build` | `prisma generate && nest build`，产物为 `dist/main.js`（只编译 `src/main.ts` 导入图，不含离线 job 模块） |
| `npm start` | 运行 `dist/main.js`，默认监听 `127.0.0.1:3000`，用 `HOST` / `PORT` 覆盖（容器内须 `HOST=0.0.0.0`） |
| `npm test` | 运行全部离线测试；需要 MySQL 的用例自动跳过 |
| `npm run test:mysql` | 针对本机专用测试库 `stock_dev_prisma_test` 运行集成测试（会改写该库数据） |
| `npm run db:generate` / `db:deploy` / `db:status` | 生成 Prisma Client、部署迁移、查看迁移状态 |
| `npm run db:migrate` / `db:studio` | 开发时生成迁移（审核 SQL 后再部署）/ 本机查看数据 |
| `npm run job -- <command>` | 运行离线管线，见下文 |
| `npm run collect` / `compute` / `status` | 常用管线命令的快捷别名 |

> Windows 下执行 `prisma generate` 前先停止占用引擎文件的进程（例如正在运行的 dev 服务），否则会提示文件被锁定。

## 目录结构

```text
apps/api
├─ src/
│  ├─ main.ts               进程入口：读取 HOST/PORT、注册停机钩子、启动监听
│  ├─ bootstrap.ts          createApiApp()：统一装配中间件与全局异常过滤器（main 与测试共用）
│  ├─ app.module.ts         根模块，停机时断开 Prisma
│  ├─ auth.ts               Better Auth 懒初始化单例（Prisma Adapter、邮箱密码、role 字段）
│  ├─ auth/                 /api/auth/* 控制器，整体转发给 Better Auth Node handler
│  ├─ common/               横切层：守卫、拦截器、管道、过滤器、包络、DTO、快照事务
│  ├─ modules/              按域拆分：market / funds / sentiment / admin / health
│  ├─ store.ts              Prisma 单例、UTC 日期工具、Decimal 转换、批量写入、publish()
│  ├─ policy.ts             接口访问策略（period 范围、会员/管理员规则）
│  ├─ queries.ts            只读视图层：在已发布快照事务内组装接口响应
│  ├─ collect.ts            行情/基础资料/指数采集
│  ├─ compute.ts            市场与情绪指标计算、发布
│  ├─ funds.ts              资金与 ETF 采集、发布
│  ├─ metrics.ts            情绪与市场宽度领域算法（纯函数/有状态计算器）
│  ├─ tushare.ts            Tushare HTTP 客户端（限频、重试、字段解码）
│  └─ job.ts                离线任务 CLI（经 tsx 直接运行 src）
├─ prisma/                  schema.prisma 与迁移（中文注释）
├─ tests/                   Vitest 用例
├─ test-mysql.mjs           test:mysql 包装脚本：校验本地库后设置 MYSQL_TEST=1
├─ nest-cli.json            deleteOutDir 必须保持 false（见“易踩坑”）
└─ tsconfig.json / tsconfig.build.json
```

框架无关的离线模块（`store`、`policy`、`queries`、`metrics`、`collect`、`compute`、`funds`、`tushare`、`job`）不要引入 Nest/HTTP 依赖，便于测试和 CLI 直接调用。

## HTTP 请求生命周期

```text
请求
  → middleware：/api 安全头；/api/v1 缓存基线（private, no-store + Vary: Cookie）
  → RateLimitGuard（60 次/分钟/IP，单实例全局共享配额；health 不经过）
  → SessionGuard（有 Cookie 才解析 Better Auth 会话；匿名放行）
  → AccessGuard（policy.access + @Access 元数据：period 范围、会员、管理员、page）
  → Interceptor：EnvelopeInterceptor（成功包络）、CacheInterceptor（匿名无 Cookie 升级 public）
  → ZodQueryPipe（strict，拒绝未知键与重复参数）
  → Controller → Service → withRelease()（RepeatableRead 事务）→ queries 视图函数
  → 异常时由 ApiExceptionFilter 输出统一错误包络并强制 private, no-store
```

关键契约：

- 所有 `/api/v1` 响应统一为 `{ code, message, data }`：成功 `code=0`，错误 `code=HTTP 状态码` 且 `data=null`。错误文案集中在 `common/envelope.ts`。
- 状态码：参数错误 `400`、需要登录 `401`、无管理权限 `403`、接口不存在 `404`、限流 `429`、未发布数据 `503`。
- 错误优先级遵循 Nest 标准顺序：限流 `429` → 权限 `401/403` → DTO 校验 `400`；同时违反参数格式与权限时返回 `401/403`（与旧 Next 实现的差异见 `docs/api-pipeline.md`）。
- 缓存：匿名且请求不带 Cookie 的成功数据响应为 `public, max-age=60`；其余（含带 Cookie 的公开数据、错误响应、health、admin）保持 `private, no-store`，并始终带 `Vary: Cookie`。
- 限流器是进程内单实例内存计数；多实例部署时每个实例各自计数。`health` 不参与限流与会话解析。
- `/api/auth/*` 不经过数据守卫与包络，直接由 Better Auth 处理。认证初始化是懒加载的，匿名数据请求不会触发。

## 模块与接口

| 模块 | 前缀 | 路由 | 说明 |
| --- | --- | --- | --- |
| market | `/api/v1/market` | `overview` `indices` `distribution` `breadth` `earnings` `history` `comparison` | `comparison` 为会员专属，默认 period 1250 |
| funds | `/api/v1/funds` | `overview` `turnover` `margin` `etf` | `etf` 支持 `sort`/`limit`/`page`，游客仅按规模排序且最多返回前 10 条 |
| sentiment | `/api/v1/sentiment` | `overview` `score` `history` `adl` `limits` `streaks` `detail` | `limits`/`streaks`/`detail` 为会员专属 |
| admin | `/api/v1/admin` | `collection` `coverage` `users` | 仅管理员，直接查库返回最近 100 条 |
| health | `/api/v1/health` | `GET` | 进程健康检查，不限流、不解析会话 |
| auth | `/api/auth` | `*` | Better Auth 注册/登录/退出/会话等 |

- 匿名游客最多查看最近 20 个交易日；会员可按 `period` 查看最多 1250 个交易日。会员数据口径由 `queries.ts` 中的 `member` 分支控制。
- 业务数据的详细字段口径以 `../../docs/api-pipeline.md` 为准，市场情绪与资金口径分别见 `../../docs/sentiment-data.md`、`../../docs/funds-data.md`。

## 离线数据管线

离线任务与 HTTP 服务使用同一套 Prisma schema 与数据库，但通过 `src/job.ts` 以独立 CLI 运行（`npm run job -- <command>`，经 tsx 执行源码），各进程内复用各自的 Prisma 单例：

| 命令 | 是否需要 Token | 说明 |
| --- | --- | --- |
| `collect` | 是 | 采集交易日历、股票资料/名称历史、指数与逐日行情/复权/涨跌停/基本面 |
| `compute` | 否 | 基于已采集数据计算指数指标、市场宽度、情绪与赚钱效应并发布 |
| `funds` | 是 | 采集成交额、两融、ETF 份额/净值/规模并发布 |
| `update` | 是 | 依次执行 `collect` → `compute` → `funds` |
| `status` | 否 | 打印发布记录、采集任务与采集日志统计 |
| `check` | 否 | 检查数据质量缺口、业务表数与字段注释、采集错误 |
| `verify` | 是 | 调用 `scripts/verify_sentiment_data.py --mode sample --no-cache` 抽样验证 |

常用参数：`--days`（窗口，默认 2059）、`--end`、`--start`（仅 funds/补采）、`--interval`（毫秒，下限 350）、`--force`（忽略已成功日志重采）、`collect --dataset index --code 000001.SH --start ... --end ...`（单指数补采）。

发布与一致性要点：

- `store.publish()` 按 `section` 记录已发布数据的首日、最新交易日和更新时间；禁止发布日期回退，`first` 始终取历史最小值。数据读取以发布记录为边界。
- 市场/情绪写入 `market` 段，ETF 指标写入独立的 `etf` 段，资金汇总写入 `funds` 段。`withRelease()` 在 RepeatableRead 事务中读取 `dataRelease`，对应段未发布时返回 `503`。
- 采集任务 `CollectionTask.status` 不是 `ok`、交易日历不连续、每日行情数量与采集日志不一致，或存在无法解释的缺失/异常行情时，`compute`/`collect` 会报错并保留上一次发布。
- 数据质量记录在 `DataQuality` 表；`npm run job -- check` 会检查覆盖率、表结构注释与错误日志。
- `TUSHARE_TOKEN` 只在离线任务环境读取；未设置 Token 时，网络采集命令会直接提示并跳过，不发起请求。

## 关键约定与易踩坑

- **关闭了 Nest body parser**：Better Auth 的 `toNodeHandler` 自行读取请求体，提前消费请求流会导致认证失败。相关配置在 `bootstrap.ts`。
- **构造器注入必须显式 `@Inject(Token)`**：vitest/tsx 的 esbuild 不产出装饰器元数据，省略 `@Inject` 会在测试或离线路径注入 `undefined`（包括 `Reflector`）。
- **Better Auth 是 ESM-only**：依赖 Node 22.12+ 的 `require(ESM)` 在 CommonJS 下加载；不要降级 Node，也不要改回 bundler 模块解析。
- **限流依赖客户端 IP**：仅当 nginx 覆盖 `X-Real-IP` 时才可设置 `TRUST_PROXY=1`；否则所有请求共享同一配额。deploy 下的 nginx 配置已设置该请求头。
- **`queries.ts` 的查找必须用 Map 索引**：视图内按 `+tradeDate`（或 `tradeDate + 业务键`）建 Map，保持 O(n)，不要改回线性 `find`/`filter`。
- **压缩在 nginx 层**：应用不引入 compression，`deploy/site.conf` 与 `deploy/api.nginx.conf` 已启用 gzip 与 `gzip_proxied any`。
- **`nest-cli.json` 的 `deleteOutDir` 保持 `false`**：本机安全机制拦截批量删除，设为 `true` 会导致 `nest start`/`nest build` 失败。删除源码后如需清理 dist 旧产物，请小批量手动处理。
- **`dist` 不含离线模块**：`tsconfig.build.json` 只编译 `src/main.ts` 的导入图；离线任务始终经 tsx 跑 `src/job.ts`。
- **不要把 Token 放进前端**：`TUSHARE_TOKEN` 只在 `apps/api` 或 Python 采集脚本的运行环境读取，绝不写入 Vite 环境变量、前端代码、快照或日志。
- **会话未启用 cookieCache**：保持服务端撤销即时生效；如调整 Better Auth 配置需同步评估登出语义。

## 维护指南

### 新增或修改 `/api/v1` 接口

1. 先改 `../../docs/api-pipeline.md`（状态码、包络、限流、缓存头、参数校验、会员口径是前后端契约），再改代码。
2. 在对应域 `modules/<domain>/` 增加 Controller 路由与 Service 方法；查询参数用 zod strict schema（公共 `periodQuery` 在 `common/dto.ts`，ETF 参数见 `modules/funds/funds.dto.ts`，并复用 `ZodQueryPipe`）。
3. 需要权限差异时在路由上声明 `@Access({ key | admin | page | period })`，规则逻辑集中在 `policy.ts`；默认 `period` 同时用于 AccessGuard 校验与 DTO 默认值。
4. Service 通过 `withRelease('market' | 'funds' | ...)` 打开已发布快照事务，再调用 `queries.ts` 的视图函数；视图字段的会员可见性由 `member` 控制。
5. 补充测试：无 DB 的行为写入 `tests/http.test.ts`；依赖数据库/发布流程的写入 `tests/api.test.ts` 的 MySQL 门控块；纯领域算法写入 `tests/domain.test.ts`。
6. 同步前端 `apps/web` 的类型、请求与页面。

### 修改领域口径

情绪/资金口径由多处共同实现：Python 验证脚本（`scripts/verify_sentiment_data.py` 等）、后端 TS 领域模块（`metrics.ts`、`compute.ts`、`funds.ts`、`queries.ts`）与前端 `apps/web/src/domain`。修改时三处同步，并在 `docs/` 记录实测状态。

### 测试分层

- `tests/http.test.ts`：不依赖 MySQL，启动真实 Nest 应用验证包络、缓存头、安全头、守卫顺序、参数校验、权限与认证路由转发。
- `tests/api.test.ts`：仅 `MYSQL_TEST=1` 且连接 `stock_dev_prisma_test` 时运行，覆盖发布/回滚、资金口径、端到端注册登录/登出、会员与管理员权限、限流等。
- `tests/domain.test.ts`：纯离线领域测试（日期边界、成交额/ETF 换算等）。
- `test-mysql.mjs` 会把 `DATABASE_URL` 改写到本机专用测试库并设置 `MYSQL_TEST=1`；不会连接远程库。

### 常见问题

| 现象 | 排查方向 |
| --- | --- |
| 数据接口返回 503 | 对应 section（`market` / `funds` / `etf`）尚未发布；先执行采集与 `compute`/`funds`，再看 `npm run job -- status` |
| 会员接口 401 / 管理接口 403 | 检查是否带会话 Cookie、`BETTER_AUTH_SECRET` 是否配置且各实例一致、`BETTER_AUTH_URL` 是否正确 |
| 匿名请求返回 429 | 单实例每分钟 60 次/IP 限流；确认 `TRUST_PROXY` 与代理是否覆盖 `X-Real-IP` |
| 启动日志提示缺少 `BETTER_AUTH_SECRET` | 仅认证与会员接口不可用，匿名接口仍可运行；补齐环境变量后重启 |
| `prisma generate` 报文件被占用 | 先停止占用引擎的 dev 进程（Windows 常见） |
| 采集命令提示未设置 `TUSHARE_TOKEN` | 网络采集/验证需要 Token；离线 `compute`/`status`/`check` 不需要 |
| `job check` 报数据库结构或采集状态异常 | 检查缺失数据质量记录、无字段注释的列或 `CollectionLog` 中的 error 记录 |

## 相关文档

- `../../docs/api-pipeline.md`：接口契约、数据发布与部署说明
- `../../docs/sentiment-data.md`：情绪指标口径与 Tushare 覆盖验证
- `../../docs/funds-data.md`：资金与 ETF 数据口径
- `AGENTS.md`：本目录的硬性约定与命令速查
- 仓库根目录 `AGENTS.md`：双目录协作、安全与文档口径规则
