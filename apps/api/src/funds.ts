import type {PrismaClient,Prisma} from '@prisma/client'
import {client,decode} from './tushare'
import {dateOf,dayOf,batches,publish} from './store'

/**
 * 资金与 ETF 采集/发布：
 * - 成交额优先用 daily_info 的交易所口径，缺失时由全市场日线汇总回退；两融按交易所写入；
 * - ETF 采集基金列表、份额与单位净值，覆盖率择优后写入 etf 段（含每日 etfMetrics 与 DataQuality）；
 * - 汇总数据写入 funds 段，两条 publish 在同一事务内完成。
 */
type Rows=ReturnType<typeof decode>
const amount=(x:unknown)=>{
  if(x==null||x===''||!Number.isFinite(Number(x))||Number(x)<0)throw Error('无效金额或份额')
  return Number(x)
}
/** 仅统计沪深 A 股（剔除北交所等），amount 单位千元 -> 亿元（/1e5）；重复代码或跨日数据视为异常。 */
export function turnover(rows:Rows,day:string){
  const seen=new Set(),totals=[0,0]
  for(const r of rows){
    const code=String(r.ts_code),i=/^6[08]\d{4}\.SH$/.test(code)?0:/^[03]0\d{4}\.SZ$/.test(code)?1:-1
    if(i<0)continue
    if(seen.has(code)||r.trade_date!==day)throw Error('日线日期或代码重复')
    seen.add(code);totals[i]+=amount(r.amount)
  }
  return totals.map(n=>n>0?n/100000:null)
}
/**
 * 计算单日 ETF 指标：
 * shares/navs 的 key 为 `YYYYMMDD:ts_code`；scale=nav*shares（亿元），navChangePct 相对上一交易日净值，
 * shareChange 为份额变化（亿份）；缺任一数据时为 null。
 */
type Series=Map<string,number>
export function etfRows(day:string,prior:string|undefined,codes:string[],shares:Series,navs:Series){
  const tradeDate=dateOf(day)
  return codes.map(tsCode=>{
    const key=day+':'+tsCode,prev=prior+':'+tsCode
    const nav=navs.get(key)??null,s=shares.get(key),p=navs.get(prev),last=shares.get(prev)
    return {tradeDate,tsCode,nav,scale:nav&&s!=null?nav*s:null,navChangePct:nav&&p?(nav/p-1)*100:null,shareChange:s!=null&&last!=null?s-last:null}
  })
}
export async function funds(db:PrismaClient,query:ReturnType<typeof client>,end:string,start?:string){
  const cutoff=dateOf(end)
  const period={start_date:start??dayOf(new Date(+cutoff-450*86400000)),end_date:end}
  const get=async(name:string,params:Record<string,string>,fields:string,cap=2000)=>{
    const rows=await query(name,params,fields)
    if(rows.length>=cap)throw Error(name+' 返回数据触顶，请缩短日期范围')
    return rows
  }
  const calendar=await get('trade_cal',{...period,exchange:'SSE',is_open:'1'},'cal_date,pretrade_date')
  const dates=[...new Set(calendar.map(r=>String(r.cal_date)))].sort()
  if(!dates.length)throw Error('资金交易日历为空')
  const previous=new Map(calendar.map(r=>[String(r.cal_date),r.pretrade_date]))
  // 若区间首日的上一交易日与库内最近 summary 连续，沿用已存 20 日成交额以计算首日均值
  const seed=await db.fundsSummary.findMany({where:{tradeDate:{lt:dateOf(dates[0])}},orderBy:{tradeDate:'desc'},take:20})
  const history=previous.get(dates[0])===dayOf(seed[0]?.tradeDate??new Date(0))?seed.reverse().map(r=>r.amount?.toNumber()??null):[]
  const exchanges=['SH','SZ'],values=new Map<string,number>(),margin:Prisma.MarginDailyCreateManyInput[]=[]
  for(const exchange of exchanges){
    const ts_code=exchange+'_A'
    for(const r of await get('daily_info',{...period,exchange,ts_code},'ts_code,trade_date,amount',4000)){
      if(r.ts_code===ts_code&&r.amount!=null&&amount(r.amount)>0)values.set(r.trade_date+exchange,amount(r.amount))
    }
    for(const r of await get('margin',{...period,exchange_id:exchange==='SH'?'SSE':'SZSE'},'trade_date,rzye,rzmre,rzche')){
      if(r.rzye!=null&&r.rzmre!=null&&r.rzche!=null&&dates.includes(String(r.trade_date)))margin.push({exchange,tradeDate:dateOf(r.trade_date),balance:amount(r.rzye)/1e8,buy:amount(r.rzmre)/1e8,repay:amount(r.rzche)/1e8})
    }
  }
  const raw:Prisma.MarketTurnoverCreateManyInput[]=[],summary:Prisma.FundsSummaryCreateManyInput[]=[]
  let last=-1
  for(const [i,day] of dates.entries()){
    const tradeDate=dateOf(day),direct=exchanges.every(x=>values.has(day+x))
    const pair=direct?exchanges.map(x=>values.get(day+x)!):turnover(await get('daily',{trade_date:day},'ts_code,trade_date,amount',6000),day)
    const total=pair[0]!=null&&pair[1]!=null?pair[0]+pair[1]:null
    if(total!=null)last=i
    exchanges.forEach((exchange,j)=>raw.push({tradeDate,exchange,amount:pair[j],source:direct?'daily_info':'daily'}))
    const past=history.slice(-20)
    history.push(total)
    const average=past.length===20&&past.every(x=>typeof x==='number')?past.reduce((a,b)=>a+b,0)/20:null
    summary.push({tradeDate,amount:total,average,relative:total!=null&&average?total/average:null})
  }
  if(last<0)throw Error('沪深成交额缺失')
  const latest=dateOf(dates[last]),first=dateOf(dates[0]),window=dates.slice(Math.max(0,last-4),last+1)
  const basic=await get('fund_basic',{market:'E',status:'L'},'ts_code,name,fund_type,list_date,delist_date',15000)
  const etfs=basic.filter(r=>/^\d{6}\.(SH|SZ)$/.test(String(r.ts_code))&&(/ETF/i.test(String(r.name))||/^(159\d{3}\.SZ|(?:51[0-8]\d{3}|5[268]\d{4})\.SH)$/.test(String(r.ts_code)))).map(r=>({
    tsCode:String(r.ts_code),name:String(r.name||r.ts_code),type:/货币/.test(String(r.fund_type))?'货币市场型':String(r.fund_type||'其他'),
    listDate:r.list_date?dateOf(r.list_date):null,delistDate:r.delist_date?dateOf(r.delist_date):null
  }))
  const codes=etfs.map(e=>e.tsCode),universe=new Set(codes),shares:Series=new Map(),navs:Series=new Map()
  if(!codes.length)throw Error('场内 ETF 列表为空')
  const range={start_date:window[0],end_date:dates[last]}
  // Tushare 份额/净值接口按 60 只分批查询；fd_share 单位万份 -> 亿份，净值保留原单位（元）
  for(let i=0;i<codes.length;i+=60){
    const rows=await get('fund_share',{...range,ts_code:codes.slice(i,i+60).join(',')},'ts_code,trade_date,fd_share')
    for(const r of rows)if(r.fd_share!=null&&universe.has(String(r.ts_code)))shares.set(r.trade_date+':'+r.ts_code,amount(r.fd_share)/10000)
  }
  function addNav(rows:Rows){
    for(const r of rows)if(universe.has(String(r.ts_code))&&Number(r.unit_nav)>0)navs.set(r.nav_date+':'+r.ts_code,amount(r.unit_nav))
  }
  for(const nav_date of window)addNav(await query('fund_nav',{nav_date,market:'E'},'ts_code,nav_date,unit_nav'))
  const coverage=()=>window.map(day=>codes.filter(code=>shares.has(day+':'+code)&&navs.has(day+':'+code)).length)
  // 覆盖率择优：取最后一个达到最大覆盖率 80% 的交易日，避免近期个别缺失导致整段 ETF 指标不可用
  const select=(counts:number[])=>counts.findLastIndex(n=>n>=Math.max(1,Math.ceil(Math.max(...counts)*.8)))
  const candidate=select(coverage())
  if(candidate>=0)for(const ts_code of codes){
    if(shares.has(window[candidate]+':'+ts_code)&&[window[candidate],window[candidate-1]].some(d=>d&&!navs.has(d+':'+ts_code)))addNav(await get('fund_nav',{ts_code,...range},'ts_code,nav_date,unit_nav'))
  }
  const counts=coverage(),rank=select(counts)
  if(rank<0)throw Error('ETF 份额和净值无同日覆盖')
  const rankDate=dateOf(window[rank])
  console.log('ETF',window[rank],counts[rank],'/',codes.length,'成交额截至',dates[last])
  await db.$transaction(async tx=>{
    const where={tradeDate:{gte:first,lte:latest}}
    await tx.marketTurnover.deleteMany({where});await tx.fundsSummary.deleteMany({where})
    await tx.marketTurnover.createMany({data:raw.slice(0,(last+1)*2)})
    await tx.fundsSummary.createMany({data:summary.slice(0,last+1)})
    for(const exchange of exchanges){
      const data=margin.filter(r=>r.exchange===exchange&&Number(r.tradeDate)<=+latest)
      await tx.marginDaily.deleteMany({where:{exchange,tradeDate:{in:data.map(r=>new Date(r.tradeDate))}}})
      await tx.marginDaily.createMany({data})
    }
    await batches(etfs,async data=>{
      await tx.etf.deleteMany({where:{tsCode:{in:data.map(e=>e.tsCode)}}});await tx.etf.createMany({data})
    })
    for(const [i,day] of window.entries()){
      const tradeDate=dateOf(day),metrics=etfRows(day,window[i-1],codes,shares,navs)
      const s=metrics.flatMap(({tsCode})=>shares.has(day+':'+tsCode)?[{tradeDate,tsCode,shares:shares.get(day+':'+tsCode)!}]:[])
      const n=metrics.flatMap(({tsCode,nav})=>nav?[{tradeDate,tsCode,nav}]:[])
      await batches(s,async data=>{await tx.etfShare.deleteMany({where:{tradeDate,tsCode:{in:data.map(r=>r.tsCode)}}});await tx.etfShare.createMany({data})})
      await batches(n,async data=>{await tx.etfNav.deleteMany({where:{tradeDate,tsCode:{in:data.map(r=>r.tsCode)}}});await tx.etfNav.createMany({data})})
      if(i>rank||!counts[i])continue
      const key={tradeDate,dataset:'etf'},quality={total:codes.length,covered:counts[i]}
      // 不覆盖覆盖率更高的已有同日记录；窗口首日（i===0）直接跳过，避免重跑时覆盖历史完整快照
      const old=await tx.dataQuality.findUnique({where:{tradeDate_dataset:key}})
      if(old&&(i===0||old.covered>counts[i]))continue
      await tx.etfMetrics.deleteMany({where:{tradeDate}})
      await batches(metrics,data=>tx.etfMetrics.createMany({data}))
      await tx.dataQuality.upsert({where:{tradeDate_dataset:key},create:{...key,...quality},update:quality})
    }
    await publish(tx,'etf',dateOf(window[0]),rankDate)
    await publish(tx,'funds',first,latest)
    const key={tradeDate:latest,dataset:'funds'},status={status:'ok',count:last+1}
    await tx.collectionLog.upsert({where:{tradeDate_dataset:key},create:{...key,...status},update:status})
  },{timeout:120000})
}
