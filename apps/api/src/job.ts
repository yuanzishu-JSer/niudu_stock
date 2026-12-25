import 'dotenv/config'
import {execFileSync} from 'node:child_process'
import {parseArgs} from 'node:util'
import {z} from 'zod'
import {prisma as db,dateOf} from './store'
import {collect,today,repairIndex} from './collect'
import {compute} from './compute'
import {funds} from './funds'
import {client} from './tushare'

/**
 * 离线任务 CLI（经 tsx 直接运行 src/job.ts）：
 * - collect：采集交易日历、股票基础资料/名称历史、指数与逐日行情；支持 --dataset index --code 补采单指数；
 * - compute：计算并发布市场/情绪快照；funds：采集并发布资金与 ETF；update = collect + compute + funds；
 * - status / check：查看发布记录、采集任务与日志（check 额外校验质量缺口、表数/字段注释与错误记录）；
 * - verify：调用 Python 脚本抽样验证情绪数据。
 * 网络采集与 verify 需要 TUSHARE_TOKEN；status/check/compute 不需要。未配置 Token 时直接跳过网络命令。
 */
async function main(){
  const [command,...args]=process.argv.slice(2)
  if(command==='status'||command==='check'){
    console.table(await db.dataRelease.findMany())
    console.table(await db.collectionTask.findMany())
    console.table(await db.collectionLog.groupBy({by:['dataset','status'],_count:true}))
    if(command==='check'){
      const missing=await db.$queryRaw`SELECT dataset,trade_date,total,covered FROM sys_data_quality WHERE covered<total ORDER BY trade_date DESC LIMIT 50`
      console.table(missing)
      const [info]=await db.$queryRaw<{tables:bigint,uncommented:bigint}[]>`SELECT COUNT(DISTINCT table_name) AS tables, CAST(SUM(column_comment='') AS UNSIGNED) AS uncommented FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name<>'_prisma_migrations'`
      console.log('业务表数',Number(info.tables),'无字段注释',Number(info.uncommented))
      if(Number(info.tables)<35||Number(info.uncommented)||await db.collectionLog.count({where:{status:'error'}}))throw Error('数据库结构或采集状态异常')
    }
    return
  }
  if(command==='compute')return console.log(await compute(db)?'已发布':'暂无采集数据')
  // 未配置 Token 时网络采集/验证命令直接跳过，不发起请求
  const token=process.env.TUSHARE_TOKEN?.trim()
  if(!token)return console.log('未设置 TUSHARE_TOKEN，跳过网络采集')
  if(command==='verify')return execFileSync('python',['../../scripts/verify_sentiment_data.py','--mode','sample','--no-cache',...args],{stdio:'inherit'})
  const {values}=parseArgs({args,options:{start:{type:'string'},end:{type:'string'},days:{type:'string'},interval:{type:'string'},force:{type:'boolean'},dataset:{type:'string'},code:{type:'string'}}})
  const end=values.end??today();dateOf(end)
  if(values.start){dateOf(values.start);if(values.start>end)throw Error('起始日期晚于截止日')}
  const days=z.coerce.number().int().min(1).max(4000).parse(values.days??2059)
  const query=client(token,z.coerce.number().int().min(350).parse(values.interval??(command==='funds'?1000:350)))
  if(command==='collect'&&values.dataset==='index'&&values.code)return repairIndex(db,query,values.code,values.start??end,end)
  if(values.code||values.dataset)throw Error('单指数补采请使用 collect --dataset index --code 000001.SH')
  if(command==='collect'&&values.start)throw Error('行情采集请用 --days 和 --end 指定窗口')
  if(command==='collect'||command==='update'){
    await collect(db,query,end,days,!!values.force)
    if(command==='update')await compute(db)
  }
  if(command==='funds'||command==='update')await funds(db,query,end,values.start)
  console.log('数据任务完成',command)
}
main().catch(e=>{console.error(e instanceof Error?e.message:'数据任务失败');process.exitCode=1}).finally(()=>db.$disconnect())
