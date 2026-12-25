import {Prisma, type PrismaClient} from '@prisma/client'
import {engine,percentile,type Quote} from './metrics'
import {dayOf,num,publish,batches} from './store'

/** 计算单指数日度指标：收益率、年内基准、250 日区间高点与 PE 历史分位。 */
async function indexResults(db:PrismaClient,dates:Date[]){
  const tradeDate={gte:dates[0],lte:dates.at(-1)}
  const [prices,basic]=await Promise.all([db.indexDaily.findMany({where:{tradeDate}}),db.indexDailyBasic.findMany({where:{tradeDate},orderBy:{tradeDate:'asc'}})])
  const results:Prisma.IndexMetricsCreateManyInput[]=[]
  for(const tsCode of new Set(prices.map(p=>p.tsCode))){
    const byDay=new Map(prices.filter(p=>p.tsCode===tsCode).map(p=>[+p.tradeDate,p]))
    const values=new Map(basic.filter(p=>p.tsCode===tsCode).map(p=>[+p.tradeDate,p]))
    const levels=dates.map(d=>byDay.get(+d)?.close.toNumber()),history:number[]=[]
    let base:number|undefined
    dates.forEach((date,i)=>{
      // 跨年后以上一年最后一个交易日收盘作为 YTD 收益率基准
      if(i&&date.getUTCFullYear()!==dates[i-1].getUTCFullYear())base=levels[i-1]
      const close=levels[i],q=byDay.get(+date),v=values.get(+date)
      if(!q||!close)return
      const pe=num(v?.pe);if(pe!=null)history.push(pe)
      const change=(p?:number)=>p?(close/p-1)*100:null
      const window=levels.slice(Math.max(0,i-249),i+1)
      results.push({tsCode,tradeDate:date,close,pe,marketCap:v?.marketCap,pePercentile:percentile(history,pe),
        high:window.length===250&&window.every(n=>n!=null)?Math.max(...window):null,
        r1:change(q.prev.toNumber()),r5:change(levels[i-5]),r20:change(levels[i-20]),r60:change(levels[i-60]),ytd:change(base),r250:change(levels[i-250])})
    })
  }
  return results
}

/**
 * 市场与情绪快照计算/发布：
 * - 要求 market 采集任务 status='ok'、交易日历连续且每日行情数量与采集日志一致，否则抛错保留上次发布；
 * - ST 区间来自 stock_name_history，与最新名称交叉校验；不可靠时 reliable=false，跳过 ST 相关口径与短线评分；
 * - 所有指标在同一事务中整段替换写入，最后 publish('market') 原子切换发布交易日。
 */
export async function compute(db:PrismaClient){
  const task=await db.collectionTask.findUnique({where:{dataset:'market'}})
  if(!task)return false
  if(task.status!=='ok')throw Error('采集未完成，保留上次发布')
  const calendar=await db.tradeCalendar.findMany({where:{tradeDate:{lte:task.end}},orderBy:{tradeDate:'asc'}})
  const dates=calendar.map(s=>s.tradeDate)
  if(!dates.length||calendar.some((s,i)=>i&&Number(s.previous)!==+dates[i-1]))throw Error('交易日历不连续，先补采缺失区间')
  const where={tradeDate:{gte:dates[0],lte:task.end}}
  const logs=await db.collectionLog.findMany({where:{...where,dataset:'market',status:'ok'}})
  const counts=new Map(logs.map(l=>[+l.tradeDate,l.count]))
  const stocks=await db.stock.findMany(),listed=new Map(stocks.map(s=>[s.tsCode,s.listDate]))
  const intervals=new Map<string,Array<[Date,Date|null]>>()
  const isST=(name:string)=>/^S?\*?ST/i.test(name.trim())
  for(const row of await db.stockNameHistory.findMany()){
    if(!isST(row.name))continue
    const list=intervals.get(row.tsCode)??[]
    list.push([row.startDate,row.endDate]);intervals.set(row.tsCode,list)
  }
  const flagged=(code:string,day:Date)=>intervals.get(code)?.some(([a,b])=>day>=a&&(!b||day<=b))??false
  // 以最新交易日股票名称与历史 ST 区间交叉校验；历史名称缺失或对不上时停用 ST 相关口径
  const reliable=task.reliable&&stocks.every(s=>s.status!=='L'||isST(s.name)===flagged(s.tsCode,task.end))
  const indexes=await indexResults(db,dates)
  if(!indexes.some(q=>q.tsCode!=='H00985.CSI'&&Number(q.tradeDate)===+task.end))throw Error('没有当日指数数据')
  const benchmark=new Map(indexes.filter(q=>q.tsCode==='H00985.CSI').map(q=>[Number(q.tradeDate),Number(q.r1)]))
  const step=engine(),summary:Prisma.MarketSummaryCreateManyInput[]=[],earnings:Prisma.MarketEarningsCreateManyInput[]=[]
  const distribution:Prisma.MarketDistributionCreateManyInput[]=[],trend:Prisma.MarketTrendCreateManyInput[]=[],width:Prisma.MarketBreadthCreateManyInput[]=[]
  const scores:Prisma.MarketSentimentCreateManyInput[]=[],effects:Prisma.MarketMoneyEffectCreateManyInput[]=[],limits:Prisma.MarketLimitCreateManyInput[]=[]
  for(const [i,tradeDate] of dates.entries()){
    const rows=await db.$queryRaw<Quote[]>`SELECT q.ts_code AS code,q.open+0e0 AS open,q.close+0e0 AS close,q.high+0e0 AS high,q.low+0e0 AS low,q.prev+0e0 AS prev,
        a.factor+0e0 AS factor,l.upper+0e0 AS upper,l.lower+0e0 AS lower
        FROM raw_stock_daily q JOIN raw_stock_adj_factor a USING(trade_date,ts_code)
        JOIN raw_stock_limit l USING(trade_date,ts_code) WHERE q.trade_date=${tradeDate}`
    if(!rows.length||rows.length!==counts.get(+tradeDate))throw Error(dayOf(tradeDate)+' 行情不完整')
    for(const q of rows){
      // normal 要求 ST 口径可靠且该股当日非 ST；mature 还要求上市满 60 个交易日；eligible 要求有有效涨跌停价
      const normal=reliable&&!flagged(q.code,tradeDate)
      q.mature=normal&&i>=59&&listed.get(q.code)! <= dates[i-59]
      q.eligible=normal&&q.upper!=null&&q.lower!=null
    }
    const result=step(rows),t=result.trend,e=result.earnings[0],b=benchmark.get(+tradeDate)
    summary.push({tradeDate,...result.breadth});width.push({tradeDate,netAdvance:t.netAdvance})
    earnings.push({tradeDate,...e,gap:b!=null&&e.median!=null?b-e.median:null})
    result.distribution.forEach(([label,count],bucket)=>distribution.push({tradeDate,bucket,label:String(label),count:Number(count)}))
    for(const [n,s] of Object.entries(t.breakouts))trend.push({tradeDate,period:+n,...s,ma:t.maAbovePct[+n],net:t.netNewHighPct[+n]})
    for(const kind of ['market','short'] as const){
      if(kind==='short'&&!reliable)continue
      const {raw:[raw1,raw2,raw3],ranks:[rank1,rank2,rank3],score,grade}=result[kind]
      scores.push({tradeDate,kind,score,grade,raw1,raw2,raw3,rank1,rank2,rank3})
    }
    if(reliable){
      const {moneyEffect,...detail}=result.detail;limits.push({tradeDate,...detail})
      for(const [caliber,groups] of Object.entries(moneyEffect))for(const group of groups)effects.push({tradeDate,caliber,...group})
    }
  }
  await db.$transaction(async tx=>{
    await tx.marketSummary.deleteMany({where});await tx.marketDistribution.deleteMany({where});await tx.marketEarnings.deleteMany({where})
    await tx.marketBreadth.deleteMany({where});await tx.marketTrend.deleteMany({where});await tx.marketSentiment.deleteMany({where})
    await tx.marketLimit.deleteMany({where});await tx.marketMoneyEffect.deleteMany({where});await tx.indexMetrics.deleteMany({where})
    await batches(summary,data=>tx.marketSummary.createMany({data}));await batches(distribution,data=>tx.marketDistribution.createMany({data}))
    await batches(earnings,data=>tx.marketEarnings.createMany({data}));await batches(width,data=>tx.marketBreadth.createMany({data}))
    await batches(trend,data=>tx.marketTrend.createMany({data}));await batches(scores,data=>tx.marketSentiment.createMany({data}))
    await batches(limits,data=>tx.marketLimit.createMany({data}));await batches(effects,data=>tx.marketMoneyEffect.createMany({data}))
    await batches(indexes,data=>tx.indexMetrics.createMany({data}))
    await publish(tx,'market',dates[0],task.end)
  },{timeout:180000})
  return true
}
