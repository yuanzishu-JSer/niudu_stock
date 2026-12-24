import {Prisma,PrismaClient} from '@prisma/client'

const globalDb=globalThis as typeof globalThis & {stockDb?:PrismaClient}
export const prisma=globalDb.stockDb??=new PrismaClient()
export type Tx=Prisma.TransactionClient
export const dayOf=(date:Date)=>date.toISOString().slice(0,10).replaceAll('-','')
export const iso=(date:Date)=>date.toISOString().slice(0,10)
export function dateOf(value:unknown){
  const s=String(value),date=new Date(s.replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3T00:00:00Z'))
  if(!Number.isFinite(date.getTime())||dayOf(date)!==s)throw Error('无效交易日期 '+s)
  return date
}
export const num=(v:Prisma.Decimal|null|undefined)=>v==null?null:v.toNumber()
export async function batches<T>(rows:T[],write:(batch:T[])=>Promise<unknown>){
  for(let i=0;i<rows.length;i+=800)await write(rows.slice(i,i+800))
}
export async function publish(tx:Tx,section:string,first:Date,tradeDate:Date){
  const old=await tx.dataRelease.findUnique({where:{section}})
  if(old&&old.tradeDate>tradeDate)throw Error('拒绝回退已发布日期')
  const data={first:old&&old.first<first?old.first:first,tradeDate,updatedAt:new Date()}
  await tx.dataRelease.upsert({where:{section},create:{section,...data},update:data})
}
