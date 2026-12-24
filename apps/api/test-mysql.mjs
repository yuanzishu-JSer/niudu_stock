import 'dotenv/config'
import {execFileSync} from 'node:child_process'
const url=new URL(process.env.DATABASE_URL)
if(!['127.0.0.1','localhost'].includes(url.hostname))throw Error('仅允许本地独立测试库')
url.pathname='/stock_dev_prisma_test'
execFileSync(process.execPath,['node_modules/vitest/vitest.mjs','run'],{stdio:'inherit',env:{...process.env,MYSQL_TEST:'1',DATABASE_URL:url.href}})
