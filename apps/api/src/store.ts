import {Prisma,PrismaClient} from '@prisma/client'

/**
 * 与框架无关的数据层基础：Prisma 单例、UTC 日期工具、Decimal 转换、批量写入与发布快照。
 * 日期字段统一按 UTC 零点存取，避免本地时区造成交易日偏移。
 */
const globalDb=globalThis as typeof globalThis & {stockDb?:PrismaClient}
// 开发热重载或多测试实例下复用同一客户端，避免重复建连接池
export const prisma=globalDb.stockDb??=new PrismaClient()
export type Tx=Prisma.TransactionClient
export const dayOf=(date:Date)=>date.toISOString().slice(0,10).replaceAll('-','')
export const iso=(date:Date)=>date.toISOString().slice(0,10)
/** 解析 YYYYMMDD（也接受 ISO 日期），严格校验日历合法性（如 20260229 会抛错）。 */
export function dateOf(value:unknown){
  const s=String(value),date=new Date(s.replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3T00:00:00Z'))
  if(!Number.isFinite(date.getTime())||dayOf(date)!==s)throw Error('无效交易日期 '+s)
  return date
}
/** Prisma Decimal -> number；空值保留 null。 */
export const num=(v:Prisma.Decimal|null|undefined)=>v==null?null:v.toNumber()
/** 分批写入，单批 800 行，避免 MySQL 参数个数/包大小上限。 */
export async function batches<T>(rows:T[],write:(batch:T[])=>Promise<unknown>){
  for(let i=0;i<rows.length;i+=800)await write(rows.slice(i,i+800))
}
/**
 * 记录某 section 的已发布快照（必须在调用方事务内执行）：
 * 禁止发布日期回退；first 取历史最小值，tradeDate 为本次最新发布日。
 */
export async function publish(tx:Tx,section:string,first:Date,tradeDate:Date){
  const old=await tx.dataRelease.findUnique({where:{section}})
  if(old&&old.tradeDate>tradeDate)throw Error('拒绝回退已发布日期')
  const data={first:old&&old.first<first?old.first:first,tradeDate,updatedAt:new Date()}
  await tx.dataRelease.upsert({where:{section},create:{section,...data},update:data})
}
