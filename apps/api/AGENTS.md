# 后端细则（apps/api）

NestJS 12（Express 5）+ Prisma/MySQL 8.0 + Better Auth。HTTP 服务与离线数据管线共用同一 Prisma Client。入口 `src/main.ts`，默认监听 `127.0.0.1:3000`，用 `HOST`、`PORT` 环境变量调整（容器内须 `HOST=0.0.0.0`）。

## 结构

- `src/main.ts`、`src/app.module.ts`：引导与根模块。关闭内置 body parser（Better Auth 自读请求体）、`/api` 安全头与 `/api/v1` 缓存基线（private no-store + Vary Cookie）、全局异常过滤器、停机时断开 Prisma。
- `src/common/`：横切层。`RateLimitGuard`（60 次/分/IP，CommonModule 全局单例跨路由共享配额）、`SessionGuard`（解析会话挂 req，匿名放行）、`AccessGuard`（委托 `policy.access` + `@Access()` 路由元数据）、`ZodQueryPipe`（zod strict DTO，拒绝未知/重复参数）、`EnvelopeInterceptor`（成功包络）、`CacheInterceptor`（匿名无 Cookie 升级 public max-age=60）、`ApiExceptionFilter`（错误包络兜底）、`withRelease`（RepeatableRead 快照事务，未发布抛 503）。
- `src/modules/`：按域分模块 market/funds/sentiment/admin/health，共 21 条显式 `@Get` + health。Controller 只收 DTO、调 Service、返回纯数据；Service 纯数据+事务，包装 `queries.ts` 视图函数。请求流：Guard（限流→会话→权限）→ Pipe → Controller → Service → Interceptor → Filter。错误优先级遵循 Nest 标准顺序（Guard 401 先于 Pipe 400，混合错误场景与旧实现略有差异，单一错误场景完全一致）。
- `src/auth/`：`/api/auth/*` 经 Better Auth 官方 `toNodeHandler` 转发；`src/auth.ts` 懒初始化 Better Auth（Prisma Adapter、邮箱密码、role 附加字段）。匿名数据请求不触发初始化。
- `src/store.ts`、`policy.ts`、`queries.ts`、`metrics.ts`、`collect.ts`、`compute.ts`、`funds.ts`、`tushare.ts`、`job.ts`：与框架无关的离线管线与领域计算，不要引入 Nest/HTTP 依赖。`queries.ts` 视图内查找一律按 `+tradeDate` Map 索引（O(n)，勿改回线性 find/filter）；响应包络单一事实源在 `common/envelope.ts`。
- `prisma/`：schema 与迁移（35 张表，中文注释）。`tests/`：Vitest；默认跑离线用例，MySQL 集成须 `npm run test:mysql`（仅本机 `stock_dev_prisma_test` 库）。`api.test.ts` 含 MYSQL_TEST 门控的 HTTP 端到端块（包络/缓存头/会员 200/管理员 403/429/注册登出），`domain.test.ts` 为离线域测试，`http.test.ts` 为无 DB 的 HTTP 层回归。

## 命令

- `npm run dev`：`nest start --watch`；`npm run build`：`prisma generate && nest build`（tsc CommonJS + 装饰器元数据；`tsconfig.build.json` 只编译 `src/main.ts` 导入图，dist 不含 job/compute/funds/metrics 等离线模块，CLI 经 tsx 跑 src）；`npm start`：`node dist/main.js`。`nest-cli.json` 的 `deleteOutDir` 须保持 `false`（本机安全机制对 >50 文件批量删除要求确认，true 会导致 nest start/build 失败）；删除源码后如需清理 dist 旧产物，小批量手动删除。
- `npm run job -- collect|compute|funds|status|check|verify|update`：离线管线，经 tsx 运行 `src/job.ts`。
- Windows 下 `prisma generate` 前先停止占用引擎的本项目进程（dev 服务），避免引擎文件被锁定。

## 约定

- 接口行为（状态码、包络、限流、缓存头、参数校验、会员口径）是前后端契约：先改 `docs/api-pipeline.md`，再改代码，并同步前端。
- 匿名且无 Cookie 的已发布数据响应 `Cache-Control: public, max-age=60`；其余 `private, no-store`；始终 `Vary: Cookie`。
- `TUSHARE_TOKEN` 只在离线任务环境读取，绝不写入日志、快照或前端；`BETTER_AUTH_SECRET` 必须配置且所有实例共用同一固定值。
- Better Auth 为 ESM-only 包，依赖 Node 22.12+ 的 require(ESM) 在 CommonJS 构建下加载；不要降级 Node 或改回 bundler 解析。
- vitest/tsx 的 esbuild 不产出装饰器元数据：所有构造器注入必须显式 `@Inject(Token)`（含 Reflector），否则测试/离线路径注入 undefined。
- tsconfig 已启用 `noUnusedLocals`/`noUnusedParameters`；`engines.node>=22.12`（require(ESM) 硬依赖）。启动时缺 `BETTER_AUTH_SECRET` 仅告警不拒启（匿名接口保持可用，认证懒初始化）。
- 响应压缩在 nginx 层（deploy 两个 conf 已启用 gzip，`gzip_proxied any`），应用层不引入 compression；会话未启用 better-auth cookieCache，保持服务端撤销即时生效。