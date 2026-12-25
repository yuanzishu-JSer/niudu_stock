# 数据管线与 NestJS API

前端使用同域 `/api`。Node 22、NestJS 和离线任务共用 Prisma Client 与 MySQL 8.0。全新建库，原 SQLite 和资金 JSON 不作为输入，不导入旧用户、行情或会话。

## 初始化与运行

从根目录运行 `npm ci --prefix apps/api`、`npm ci --prefix apps/web`。在 `apps/api/.env` 设置 `DATABASE_URL`（见 `.env.example`，密码特殊字符须 URL 编码），运行 `npm run db:generate`、`npm run db:deploy`、`npm run db:status`，再用 `npm run dev` 启动 Vue 5173 和 NestJS 3000。Windows 下生成客户端前先停止使用 Prisma 的本项目进程，避免引擎文件被锁定。

- `apps/api/prisma/schema.prisma` 定义 35 张业务表。`base_*` 基础资料、`raw_*` 日线与资金、`calc_*` 逐日结果、`user_*` 认证、`sys_*` 任务与发布。`db:studio` 仅监听本机，`db:check` 查看字段注释、覆盖与采集错误。`db:migrate` 仅供开发生成迁移，审核 SQL 和中文注释后再部署。
- Better Auth 使用 Prisma Adapter。必须在 `apps/api/.env` 或部署环境中设置 `BETTER_AUTH_SECRET`，所有 API 实例使用相同的固定密钥，Compose 也需传入该变量。升级时沿用原 `auth.key` 的值；新部署可用 `node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"` 生成一次。首个管理员需先注册，再由维护人员按已核实的用户 ID 设置 `user_account.role='admin'`。客户端不能写入角色。
- `npm run test:mysql` 仅使用本机专用 `stock_dev_prisma_test` 库，须提前在该库部署相同迁移。测试会改写测试库数据。`npm test` 默认跳过需要 MySQL 的用例。

只在独立采集终端设置 `TUSHARE_TOKEN`。`npm run data:verify` 使用现有 Python 工具抽样；验证通过后，盘后执行 `npm run data:update`。可通过系统计划任务每日调用。按需分步：

```powershell
npm run data:collect -- --days 5 --end 20261222
npm run data:compute
npm run data:funds -- --end 20261222
npm run data:status
```

首次建议短窗口验证。完整窗口默认 2059 日，`--interval` 至少 350 毫秒，`--force` 重采。短窗口不产生足够的评分历史；计算使用库内截至任务结束日的连续交易日。按日期跳过成功日，失败在首个异常日停止。首次完整采集需数千次请求。指数补采示例：`npm.cmd run data:collect -- --dataset index --code 000001.SH --start 20261201 --end 20261222`，仅覆盖已有交易日，完成后执行 `data:compute`。基础数据缺失、行情截断、停牌无法对账、复权因子或限价异常时拒绝发布；历史 ST 未核实则关闭相关统计，指数估值缺失返回 null。行情与情绪一起提交，资金独立发布。交易日不足时连板只反映窗口内已观察到的连续序列。

## HTTP

`/api/auth/` 为 Better Auth 邮箱注册、登录、退出和会话。`GET /api/v1/health` 检查进程。`/api/v1/` 下接口响应 `{code,message,data}`，缺少发布返回 503，参数错误 400，需要登录 401，无管理权限 403。匿名可看 20 个交易日，会员历史 `?period=250` 等最高 1250 日。带会话的响应不进公共缓存。错误优先级遵循 Nest 标准顺序：限流 429 先于权限，权限 401/403 先于 DTO 参数校验 400；同时违反参数格式与权限时返回 401/403（旧 Next 路由为先 400），其余单错误场景与旧实现一致。

- `market/overview`、`indices`、`breadth`、`distribution`、`earnings`、`history`；会员 `market/comparison` 返回已发布指数的历史收盘。仅提供实际采集到的境内指数。卡片使用日线，不模拟分时。
- `funds/overview`、`turnover`、`margin` 支持 `period`；`funds/etf?sort=scale&limit=20&page=1` 支持会员按规模或 `change` 净值涨幅排序、分页，每页至多 100 只。游客仅有规模前十。资金数据口径见 `funds-data.md`。
- `sentiment/overview`、`score`、`history`、`adl`；会员 `sentiment/detail`、`limits`、`streaks`。全市场与短线评分按各自窗口计算，未满足窗口时不打分。
- `admin/collection`、`admin/coverage`、`admin/users`。无 HTTP 采集入口。

容器预览先在 Compose 环境中设置容器能访问的 `DATABASE_URL`（容器内 localhost 指向容器自身），执行 `docker compose -f deploy/compose.yaml up --build -d`，访问 `http://127.0.0.1:8080`。新库执行 `docker compose -f deploy/compose.yaml run --rm -w /site api npm run db:deploy`。仅给采集任务传递 Token：`docker compose -f deploy/compose.yaml run --rm -w /site -e TUSHARE_TOKEN api npm run data:update`。

生产执行 `npm run build`，静态站点根目录仅指向 `apps/web/dist`，API 运行 `npm --prefix apps/api start`（NestJS 编译产物 `dist/main.js`，默认监听 `127.0.0.1:3000`，用 `HOST`、`PORT` 环境变量调整；容器内须设 `HOST=0.0.0.0`）。设置 `BETTER_AUTH_URL=https://站点域名`。参考 `deploy/api.nginx.conf` 将 `/api/` 转发给本机 NestJS（两个 nginx 配置均已启用 gzip，压缩在代理层完成），仅在代理覆盖客户端 IP 的条件下启用 `TRUST_PROXY=1`；单实例进程限流，未使用代理时共用本机数据接口配额。认证、行情与采集环境分离。真实账号权限和全量覆盖尚未验证，验证要求见 `sentiment-data.md`。
