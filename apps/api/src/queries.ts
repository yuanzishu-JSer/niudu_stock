import {dayOf,iso,num,type Tx} from './store'
import {names} from './collect'

export async function marketView(db:Tx,field:string,date:Date,period:number){
  const where={tradeDate:date}
  if(field==='history'){
    const rows=await db.marketSummary.findMany({where:{tradeDate:{lte:date}},orderBy:{tradeDate:'desc'},take:period})
    return rows.reverse().map(({tradeDate,...row})=>({date:dayOf(tradeDate),...row}))
  }
  const breadth=await db.marketSummary.findUniqueOrThrow({where})
  if(field==='breadth')return breadth
  const distribution=(await db.marketDistribution.findMany({where,orderBy:{bucket:'asc'}})).map(r=>[r.label,r.count])
  if(field==='distribution')return distribution
  const e=await db.marketEarnings.findUniqueOrThrow({where})
  const earnings=[{count:e.count,median:num(e.median),gap:num(e.gap)}]
  if(field==='earnings')return earnings
  const history=await db.marketSummary.findMany({where:{tradeDate:{lte:date}},select:{tradeDate:true},orderBy:{tradeDate:'desc'},take:field==='comparison'?period:20})
  const dates=history.reverse().map(d=>dayOf(d.tradeDate))
  const levels=await db.indexMetrics.findMany({where:{tradeDate:{gte:history[0].tradeDate,lte:date}},select:{tradeDate:true,tsCode:true,close:true}})
  const values=new Map(levels.map(r=>[r.tsCode+dayOf(r.tradeDate),r.close.toNumber()]))
  const latest=await db.indexMetrics.findMany({where})
  const indices=Object.entries(names).flatMap(([tsCode,name])=>{
    const q=latest.find(r=>r.tsCode===tsCode)
    if(!q||tsCode==='H00985.CSI')return []
    const base={code:tsCode.split('.')[0],name},points=dates.map(d=>values.get(tsCode+d)??null)
    return [{...base,levels:field==='comparison'?points:undefined,group:'A股',tradingDay:dayOf(date),close:num(q.close),high:num(q.high),marketCap:num(q.marketCap),pe:num(q.pe),pePercentile:num(q.pePercentile),returns:[q.r1,q.r5,q.r20,q.r60,q.ytd,q.r250].map(num),path:points.slice(-20).filter(v=>v!=null)}]
  })
  if(field==='comparison')return {dates,indices:indices.map(({code,name,levels})=>({code,name,levels}))}
  return field==='indices'?indices:{date:dayOf(date),indices,breadth,distribution,earnings}
}

export async function sentimentView(db:Tx,field:string,date:Date,period:number,member:boolean){
  const take=['history','adl'].includes(field)?period:1
  const width=await db.marketBreadth.findMany({where:{tradeDate:{lte:date}},orderBy:{tradeDate:'desc'},take})
  width.reverse()
  if(field==='adl'){
    let adl=0
    return width.map(r=>({date:dayOf(r.tradeDate),adl:adl+=r.netAdvance}))
  }
  const where={tradeDate:{gte:width[0].tradeDate,lte:date}}
  const scores=await db.marketSentiment.findMany({where})
  const details=member?await db.marketLimit.findMany({where}):[]
  const trends=member?await db.marketTrend.findMany({where}):[]
  const scoreMap=new Map(scores.map(s=>[+s.tradeDate+':'+s.kind,s]))
  const detailMap=new Map(details.map(l=>[+l.tradeDate,l]))
  const trendMap=new Map<number,typeof trends>()
  for(const t of trends){const k=+t.tradeDate,arr=trendMap.get(k)??[];arr.push(t);trendMap.set(k,arr)}
  const rows=width.map(({tradeDate,netAdvance})=>{
    const score=(kind:string)=>{
      const s=scoreMap.get(+tradeDate+':'+kind)
      if(!s)return null
      const base={grade:s.grade,score:s.score}
      return member?{...base,raw:[s.raw1,s.raw2,s.raw3].map(num),ranks:[s.rank1,s.rank2,s.rank3].map(num)}:base
    }
    const base={date:dayOf(tradeDate),market:score('market'),short:score('short')}
    const l=detailMap.get(+tradeDate)
    const detail=l?{...l,brokenRate:num(l.brokenRate),sealRate:num(l.sealRate),promotionRate:num(l.promotionRate)}:null
    const t=trendMap.get(+tradeDate)??[]
    const trend={netAdvance,maAbovePct:Object.fromEntries(t.map(v=>[v.period,num(v.ma)])),netNewHighPct:Object.fromEntries(t.map(v=>[v.period,num(v.net)])),breakouts:Object.fromEntries(t.map(v=>[v.period,{n:v.n,above:v.above,high:v.high,low:v.low}]))}
    return {...base,detail:member?detail:undefined,trend:member?trend:undefined}
  })
  const latest=rows.at(-1)!
  if(field==='score')return {date:latest.date,market:latest.market?.score,short:latest.short?.score??null}
  if(field==='limits'||field==='streaks')return latest.detail
  if(field==='detail'){
    if(!latest.detail)return null
    const groups=await db.marketMoneyEffect.findMany({where:{tradeDate:date}})
    const moneyEffect=Object.fromEntries(['closeToClose','openPremium','intraday'].map(key=>[key,groups.filter(g=>g.caliber===key).map(g=>({...g,mean:num(g.mean),median:num(g.median),upRate:num(g.upRate),relativeMedian:num(g.relativeMedian)}))]))
    return {...latest.detail,moneyEffect}
  }
  return field==='history'?rows:latest
}

export async function fundsView(db:Tx,field:string,date:Date,period:number,member:boolean,sort:string,limit:number,page=1){
  if(field==='etf'){
    const release=await db.dataRelease.findUniqueOrThrow({where:{section:'etf'}}),tradeDate=release.tradeDate
    const quality=await db.dataQuality.findUniqueOrThrow({where:{tradeDate_dataset:{tradeDate,dataset:'etf'}}})
    const column=member&&sort==='change'?'navChangePct':'scale'
    const metrics=await db.etfMetrics.findMany({where:{tradeDate,[column]:{not:null}},orderBy:[{[column]:'desc'},{tsCode:'asc'}],skip:member?(page-1)*limit:0,take:member?limit:Math.min(10,limit)})
    const info=await db.etf.findMany({where:{tsCode:{in:metrics.map(r=>r.tsCode)}}})
    const infoMap=new Map(info.map(e=>[e.tsCode,e]))
    const rows=metrics.map(r=>{
      const etf=infoMap.get(r.tsCode)!
      return {code:r.tsCode,name:etf.name,type:etf.type,nav:num(r.nav),scale:num(r.scale),navChangePct:num(r.navChangePct)}
    })
    return {date:iso(tradeDate),total:quality.total,covered:quality.covered,rows}
  }
  const days=await db.fundsSummary.findMany({where:{tradeDate:{lte:date}},orderBy:{tradeDate:'desc'},take:period})
  days.reverse()
  const tradeDate={gte:days[0].tradeDate,lte:date}
  if(field==='overview')return {dates:days.map(d=>iso(d.tradeDate)),amount:num(days.at(-1)!.amount),relative:num(days.at(-1)!.relative)}
  if(field==='turnover'){
    const amounts=await db.marketTurnover.findMany({where:{tradeDate}})
    const amountMap=new Map(amounts.map(r=>[+r.tradeDate+':'+r.exchange,r]))
    return days.map(d=>{
      const get=(exchange:string)=>num(amountMap.get(+d.tradeDate+':'+exchange)?.amount)
      return {date:iso(d.tradeDate),sh:get('SH'),sz:get('SZ'),average:num(d.average)}
    })
  }
  const margins=await db.marginDaily.findMany({where:{tradeDate}})
  const marginMap=new Map(margins.map(r=>[+r.tradeDate+':'+r.exchange,r]))
  const rows=days.map(d=>{
    const get=(exchange:string)=>{
      const r=marginMap.get(+d.tradeDate+':'+exchange)
      return r?{balance:num(r.balance),buy:num(r.buy),repay:num(r.repay)}:null
    }
    return {date:iso(d.tradeDate),sh:get('SH'),sz:get('SZ')}
  })
  return rows.slice(0,rows.findLastIndex(r=>r.sh&&r.sz)+1)
}
