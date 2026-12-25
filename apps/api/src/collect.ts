import type { PrismaClient } from '@prisma/client'
import { client,decode } from './tushare'
import { dateOf,dayOf,batches } from './store'

/**
 * 行情与基础资料采集：
 * 1) 刷新交易日历、股票列表、历史名称与指数行情（名称不可用时降级并停用 ST 统计）；
 * 2) 逐日采集日线/复权因子/涨跌停/基本面，校验上市股票覆盖、停牌解释与价格合理性，并写入 CollectionLog/DataQuality；
 * 3) 任一日失败会记录 error 并中止，compute 会因此拒绝发布，保留上一次快照。
 */
type Rows=ReturnType<typeof decode>
type Query=ReturnType<typeof client>
const aShare=(code:unknown)=>/^(?:6[08]\d{4}\.SH|[03]0\d{4}\.SZ)$/.test(String(code))
const positive=(x:unknown):x is number=>typeof x==='number'&&Number.isFinite(x)&&x>0
export const today=()=>dayOf(new Date(Date.now()+8*3600000))
export const names:Record<string,string>={'000001.SH':'上证指数','399001.SZ':'深证成指','399006.SZ':'创业板指','000688.SH':'科创50','000985.CSI':'中证全指','000300.SH':'沪深300','000905.SH':'中证500','000852.SH':'中证1000','932000.CSI':'中证2000','000016.SH':'上证50','000510.CSI':'中证A500','000922.CSI':'中证红利','H00985.CSI':'中证全指全收益'}

// 名称变更单次返回 1500 条视为触顶，二分时间区间继续查询，直到区间收敛
async function namesBetween(query:Query,start:number,end:number):Promise<Rows>{
  const rows=await query('namechange',{start_date:dayOf(new Date(start)),end_date:dayOf(new Date(end))},'ts_code,name,start_date,end_date')
  if(rows.length<1500)return rows
  if(start===end)throw Error('名称区间截断')
  const mid=Math.floor((start+end)/172800000)*86400000
  return [...await namesBetween(query,start,mid),...await namesBetween(query,mid+86400000,end)]
}
// 校验所有行属于同一交易日且代码唯一，转换为 Map 便于 O(1) 查找
function keyed(rows:Rows,date:string){
  const map=new Map<string,Rows[number]>()
  for(const row of rows){
    const code=String(row.ts_code)
    if(row.trade_date!==date||map.has(code))throw Error('日期或重复代码异常')
    map.set(code,row)
  }
  return map
}
/** 单指数补采：只写入已有交易日历内的日期，按区间清除并重建该指数的行情与估值。 */
export async function repairIndex(db:PrismaClient,query:Query,tsCode:string,start:string,end:string){
  if(!Object.hasOwn(names,tsCode))throw Error('未知指数代码')
  const sessions=await db.tradeCalendar.findMany({where:{tradeDate:{gte:dateOf(start),lte:dateOf(end)}}})
  const days=new Set(sessions.map(s=>dayOf(s.tradeDate)))
  if(!days.size)throw Error('请先采集区间行情')
  const params={ts_code:tsCode,start_date:start,end_date:end}
  const prices=await query('index_daily',params,'trade_date,close,pre_close')
  const basic=await query('index_dailybasic',params,'trade_date,total_mv,pe_ttm')
  const rows=prices.filter(r=>days.has(String(r.trade_date)))
  if(!rows.length||rows.some(r=>!positive(r.close)||!positive(r.pre_close)))throw Error('指数行情缺失或异常')
  const values=basic.filter(r=>days.has(String(r.trade_date))&&(r.total_mv!=null||r.pe_ttm!=null))
  await db.$transaction(async tx=>{
    await tx.marketIndex.upsert({where:{tsCode},create:{tsCode,name:names[tsCode]},update:{name:names[tsCode]}})
    await batches(rows,async batch=>{
      const data=batch.map(r=>({tsCode,tradeDate:dateOf(r.trade_date),close:Number(r.close),prev:Number(r.pre_close)}))
      await tx.indexDaily.deleteMany({where:{tsCode,tradeDate:{in:data.map(r=>r.tradeDate)}}})
      await tx.indexDaily.createMany({data})
    })
    await batches(values,async batch=>{
      const data=batch.map(r=>({tsCode,tradeDate:dateOf(r.trade_date),marketCap:r.total_mv==null?null:Number(r.total_mv)/1e8,pe:r.pe_ttm}))
      await tx.indexDailyBasic.deleteMany({where:{tsCode,tradeDate:{in:data.map(r=>r.tradeDate)}}})
      await tx.indexDailyBasic.createMany({data})
    })
  },{timeout:60000})
}
/** 单日采集：行情/复权/涨跌停必须覆盖当日全部上市股票，停牌须能用 suspend_d 解释；事务内整日替换并更新日志与质量记录。 */
async function collectDay(db:PrismaClient,query:Query,day:string,stocks:Rows){
  const params={trade_date:day}
  const daily=await query('daily',params,'ts_code,trade_date,open,high,low,close,pre_close,pct_chg,amount')
  const adj=await query('adj_factor',params,'ts_code,trade_date,adj_factor')
  if(!daily.length||daily.length>=6000||adj.length>=6000)throw Error('日线为空或数据触顶')
  const quotes=keyed(daily.filter(q=>aShare(q.ts_code)),day),factors=keyed(adj,day)
  const active=stocks.filter(s=>String(s.list_date)<=day&&(!s.delist_date||String(s.delist_date)>day))
  const missing=active.filter(s=>!quotes.has(String(s.ts_code)))
  if(!quotes.size||quotes.size+missing.length!==active.length)throw Error('上市样本不一致')
  // 停牌股允许无行情，但必须能在 suspend_d 中查到，否则视为数据缺失
  if(missing.length){
    const suspended=await query('suspend_d',{...params,suspend_type:'S'},'ts_code,trade_date,suspend_type')
    const codes=new Set(suspended.filter(s=>s.trade_date===day&&s.suspend_type==='S').map(s=>s.ts_code))
    if(missing.some(s=>!codes.has(s.ts_code)))throw Error('存在未解释缺失行情')
  }
  const fields='ts_code,trade_date,up_limit,down_limit'
  const limits=keyed(await query('stk_limit',params,fields),day)
  // 涨跌停价先整日取；对缺失代码按 50 只批量补采，仍缺失则逐只补采，保证每只股票都有涨跌停价
  const uncovered=[...quotes.keys()].filter(code=>!limits.has(code))
  for(let i=0;i<uncovered.length;i+=50){
    const codes=uncovered.slice(i,i+50)
    const extra=await query('stk_limit',{...params,ts_code:codes.join(',')},fields)
    for(const [code,row] of keyed(extra,day))limits.set(code,row)
    for(const code of codes.filter(c=>!limits.has(c))){
      const single=keyed(await query('stk_limit',{...params,ts_code:code},fields),day).get(code)
      if(!single)throw Error('限价补采不完整')
      limits.set(code,single)
    }
  }
  const tradeDate=dateOf(day),where={tradeDate}
  const bars=[...quotes].map(([code,q])=>{
      const {open,high,low,close,pre_close:prev,pct_chg:r}=q,f=factors.get(code)?.adj_factor,l=limits.get(code)!
      if(!positive(open)||!positive(high)||!positive(low)||!positive(close)||!positive(prev)||!positive(f)||typeof r!=='number'||
        high<Math.max(open,close)||low>Math.min(open,close)||Math.abs((close/prev-1)*100-r)>.05)throw Error('价格或复权因子异常')
      const {up_limit:u,down_limit:d}=l
      if(!(u===null&&d===null)&&!(positive(u)&&positive(d)&&u>d))throw Error('涨跌停价格异常')
      // 单位换算：日线 amount 千元 -> 亿元（/1e5）；daily_basic total_mv 万元 -> 亿元（/1e4）
      return {tradeDate,tsCode:code,open,high,low,close,prev,amount:q.amount==null?null:Number(q.amount)/1e5,factor:f,upper:u,lower:d}
  })
  const basic=await query('daily_basic',params,'ts_code,trade_date,total_mv,pe_ttm,turnover_rate').catch(()=>[])
  if(basic.length>=6000)throw Error('每日基本面截断')
  const fundamentals=[...keyed(basic,day)].filter(([code])=>quotes.has(code)).map(([tsCode,r])=>({tradeDate,tsCode,marketCap:r.total_mv==null?null:Number(r.total_mv)/10000,pe:r.pe_ttm,turnover:r.turnover_rate}))
  await db.$transaction(async tx=>{
    await tx.stockDaily.deleteMany({where});await tx.stockAdjFactor.deleteMany({where});await tx.stockLimit.deleteMany({where});await tx.stockSuspend.deleteMany({where})
    await batches(bars,async batch=>{
      await tx.stockDaily.createMany({data:batch.map(({factor,upper,lower,...row})=>row)})
      await tx.stockAdjFactor.createMany({data:batch.map(({tsCode,factor})=>({tradeDate,tsCode,factor}))})
      await tx.stockLimit.createMany({data:batch.map(({tsCode,upper,lower})=>({tradeDate,tsCode,upper,lower}))})
    })
    if(fundamentals.length){
      await tx.stockDailyBasic.deleteMany({where})
      await batches(fundamentals,data=>tx.stockDailyBasic.createMany({data}))
    }
    await tx.stockSuspend.createMany({data:missing.map(r=>({tradeDate,tsCode:String(r.ts_code),kind:'S'}))})
    const key={tradeDate,dataset:'market'}
    const result={count:bars.length,status:'ok',reason:null}
    await tx.collectionLog.upsert({where:{tradeDate_dataset:key},create:{...key,...result},update:result})
    const quality={total:active.length,covered:bars.length+missing.length}
    await tx.dataQuality.upsert({where:{tradeDate_dataset:key},create:{...key,...quality},update:quality})
  },{timeout:120000})
}
export async function collect(db:PrismaClient,query:Query,end:string,days:number,force:boolean){
  const year=Number(end.slice(0,4)),calendar:Rows=[]
  // 从截止年向前按 4 年分段拉取交易日历，直到凑够 days 个交易日；返回的 pretrade_date 必须首尾连续
  for(let y=year;y>=1990&&calendar.length<days;y-=4){
    calendar.push(...await query('trade_cal',{exchange:'SSE',is_open:'1',start_date:`${y-3}0101`,end_date:y===year?end:`${y}1231`},'cal_date,pretrade_date'))
  }
  const sessions=calendar.sort((a,b)=>String(a.cal_date).localeCompare(String(b.cal_date))).slice(-days)
  if(!sessions.length||sessions.some((s,i)=>i&&s.pretrade_date!==sessions[i-1].cal_date))throw Error('交易日历不连续')
  const first=String(sessions[0].cal_date),stocks:Rows=[]
  const range={gte:dateOf(first),lte:dateOf(sessions.at(-1)!.cal_date)}
  const done=new Set((await db.collectionLog.findMany({where:{dataset:'market',tradeDate:range,status:'ok'}})).map(r=>dayOf(r.tradeDate)))
  for(const exchange of ['SSE','SZSE'])for(const list_status of ['L','D','P']){
    const rows=await query('stock_basic',{exchange,list_status},'ts_code,name,list_date,delist_date,list_status')
    if(rows.length>=6000||(!rows.length&&list_status==='L'))throw Error('股票范围异常')
    stocks.push(...rows.filter(s=>aShare(s.ts_code)))
  }
  let changes:Rows|null=[]
  try{
    for(let y=1990;y<=year;y+=4)changes.push(...await namesBetween(query,Date.UTC(y,0,1),Math.min(Date.UTC(y+4,0,0),Date.UTC(year,+end.slice(4,6)-1,+end.slice(6)))))
  }catch{changes=null;console.warn('历史名称不可用，停用 ST 相关统计')}
  const indexes:Record<string,Rows>={}
  for(const ts_code of Object.keys(names)){
    try{
      const range={ts_code,start_date:first,end_date:end}
      const rows=await query('index_daily',range,'trade_date,close,pre_close')
      const basic=await query('index_dailybasic',range,'trade_date,total_mv,pe_ttm').catch(()=>[])
      const valuation=new Map(basic.map(r=>[r.trade_date,r]))
      indexes[ts_code]=rows.filter(r=>positive(r.close)&&positive(r.pre_close)).map(r=>({...r,...valuation.get(r.trade_date)}))
    }catch{console.warn('指数不可用',ts_code)}
  }
  const dataset='market'
  await db.$transaction(async tx=>{
    const data={first:range.gte,end:range.lte,reliable:!!changes?.length,status:'running'}
    await tx.collectionTask.upsert({where:{dataset},create:{dataset,...data},update:data})
    await tx.tradeCalendar.deleteMany({where:{tradeDate:range}})
    await batches(sessions,b=>tx.tradeCalendar.createMany({data:b.map(s=>({tradeDate:dateOf(s.cal_date),previous:s.pretrade_date?dateOf(s.pretrade_date):null}))}))
    await tx.stock.deleteMany()
    await batches(stocks,b=>tx.stock.createMany({data:b.map(s=>({tsCode:String(s.ts_code),name:String(s.name),listDate:dateOf(s.list_date),delistDate:s.delist_date?dateOf(s.delist_date):null,status:String(s.list_status)}))}))
    if(changes?.length){
      await tx.stockNameHistory.deleteMany()
      await batches(changes.filter(r=>r.start_date&&r.name&&aShare(r.ts_code)),b=>tx.stockNameHistory.createMany({skipDuplicates:true,data:b.map(s=>({tsCode:String(s.ts_code),name:String(s.name),startDate:dateOf(s.start_date),endDate:s.end_date?dateOf(s.end_date):null}))}))
    }
    for(const [tsCode,rows] of Object.entries(indexes)){
      if(!rows.length)continue
      await tx.marketIndex.upsert({where:{tsCode},create:{tsCode,name:names[tsCode]},update:{name:names[tsCode]}})
      await tx.indexDaily.deleteMany({where:{tsCode,tradeDate:range}})
      await batches(rows,b=>tx.indexDaily.createMany({data:b.map(r=>({tsCode,tradeDate:dateOf(r.trade_date),close:Number(r.close),prev:Number(r.pre_close)}))}))
      const valuation=rows.filter(r=>r.total_mv!=null||r.pe_ttm!=null)
      if(!valuation.length)continue
      await tx.indexDailyBasic.deleteMany({where:{tsCode,tradeDate:range}})
      await batches(valuation,b=>tx.indexDailyBasic.createMany({data:b.map(r=>({tsCode,tradeDate:dateOf(r.trade_date),marketCap:r.total_mv==null?null:Number(r.total_mv)/1e8,pe:r.pe_ttm}))}))
    }
  },{timeout:120000})
  // 非 force 模式跳过已有成功日志的交易日，支持断点续采；任一日失败会记录 error 并中止
  for(const s of sessions){
    const day=String(s.cal_date)
    if(!force&&done.has(day))continue
    console.log('采集行情',day)
    try{await collectDay(db,query,day,stocks)}catch(e){
      const key={tradeDate:dateOf(day),dataset},result={status:'error',count:0,reason:String(e).slice(0,180)}
      await db.collectionLog.upsert({where:{tradeDate_dataset:key},create:{...key,...result},update:result})
      await db.collectionTask.update({where:{dataset},data:{status:'error'}})
      throw e
    }
  }
  await db.collectionTask.update({where:{dataset},data:{status:'ok'}})
}
