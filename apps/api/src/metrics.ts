export type Quote={code:string,open:number,close:number,high:number,low:number,prev:number,factor:number,upper:number|null,lower:number|null,eligible:boolean,mature:boolean}
type Value=number|null
const pct=(n:number,d:number)=>d?100*n/d:null
const cents=(n:number)=>Math.round(n*100)
function median(values:number[]){
  values.sort((a,b)=>a-b)
  return values.length?(values[Math.floor(values.length/2)]+values[Math.floor((values.length-1)/2)])/2:null
}
export function percentile(history:Value[],x:Value){
  if(x===null)return null
  const valid=history.filter(v=>v!==null)
  return pct(valid.reduce((n,v)=>n+(v<x?1:v===x?.5:0),0),valid.length)
}
function thermometer(window:number){
  const history:Value[][]=[]
  return (raw:Value[])=>{
    const ranks=raw.map((v,i)=>history.length===window?percentile(history.map(h=>h[i]),v):null)
    history.push(raw);if(history.length>window)history.shift()
    const score=ranks.every(n=>n!==null)?Math.round(ranks.reduce((a,b)=>a+b,0)/3):null
    return {raw,ranks,score,grade:score===null?null:['极冷','偏冷','中性','偏热','极热'][Math.min(4,Math.floor(score/20))]}
  }
}
const labels=['≤−10%','−10~−7','−7~−5','−5~−3','−3~−1','−1~0','平盘','0~1','1~3','3~5','5~7','7~10','≥10%']
const windows=[5,10,20,60,120,250]
const groups=['limitUp','broken','limitDown','bigUp','bigDown','benchmark']
type Pair={group:string,q:Quote,up:boolean,down:boolean}
function effect(pairs:Pair[],price:(q:Quote)=>number){
  const base=median(pairs.map(p=>price(p.q)))
  return groups.map(group=>{
    const rows=group==='benchmark'?pairs:pairs.filter(p=>p.group===group)
    const values=rows.map(p=>price(p.q)),m=median(values),count=rows.length
    return {group,count,median:m,mean:count?values.reduce((a,b)=>a+b,0)/count:null,
      upRate:pct(values.filter(v=>v>0).length,count),relativeMedian:group==='benchmark'||m===null||base===null?null:m-base,
      limitUpCount:rows.filter(p=>p.up).length,limitDownCount:rows.filter(p=>p.down).length}
  })
}
export function engine(){
  const prices=new Map<string,number[]>(),market=thermometer(750),short=thermometer(250)
  let previous=new Map<string,{group:string,boards:number}>()
  return (quotes:Quote[])=>{
    const current=new Map<string,{group:string,boards:number}>(),pairs:Pair[]=[],sample:number[]=[]
    const bins=labels.map(()=>0),stats=windows.map(()=>({n:0,above:0,high:0,low:0}))
    let up=0,down=0,limitUp=0,limitDown=0,touched=0,sealed=0,fell=0,consecutive=0,maxBoard=0
    for(const q of quotes){
      const c=cents(q.close),r=(c-cents(q.prev))*100/cents(q.prev)
      const hit=q.upper!=null&&cents(q.high)===cents(q.upper)
      const capped=q.upper!=null&&c===cents(q.upper),floor=q.lower!=null&&c===cents(q.lower)
      if(capped)limitUp++;if(floor)limitDown++
      if(r>0)up++;if(r<0)down++
      bins[6+Math.sign(r)*(1+[1,3,5,7,10].filter(n=>Math.abs(r)>=n).length)]++
      if(q.mature)sample.push(r)
      const history=prices.get(q.code)??[],value=q.close*q.factor
      history.push(value);if(history.length>250)history.shift();prices.set(q.code,history)
      let total=value,high=-Infinity,low=Infinity,w=0
      for(let j=2;j<=history.length;j++){
        const p=history[history.length-j];total+=p;high=Math.max(high,p);low=Math.min(low,p)
        if(j!==windows[w])continue
        const s=stats[w++];s.n++;if(value>total/j)s.above++;if(value>high)s.high++;if(value<low)s.low++
      }
      if(!q.eligible)continue
      if(hit)touched++;if(capped)sealed++;if(floor)fell++
      const prior=previous.get(q.code),boards=capped?(prior?.boards??0)+1:0
      if(boards>=2)consecutive++;maxBoard=Math.max(maxBoard,boards)
      const group=capped?'limitUp':floor?'limitDown':hit?'broken':r>=5?'bigUp':r<=-5&&q.lower!=null&&cents(q.low)>cents(q.lower)?'bigDown':''
      current.set(q.code,{group,boards})
      if(prior)pairs.push({group:prior.group,q,up:capped,down:floor})
    }
    previous=current
    const maAbovePct:Record<number,Value>={},netNewHighPct:Record<number,Value>={}
    windows.forEach((n,i)=>{const s=stats[i];maAbovePct[n]=pct(s.above,s.n);netNewHighPct[n]=pct(s.high-s.low,s.n)})
    const moneyEffect={closeToClose:effect(pairs,q=>(q.close/q.prev-1)*100),openPremium:effect(pairs,q=>(q.open/q.prev-1)*100),intraday:effect(pairs,q=>(q.close/q.open-1)*100)}
    const prior=moneyEffect.closeToClose[0],sealRate=pct(sealed,touched),promotionRate=pct(prior.limitUpCount,prior.count)
    return {breadth:{total:quotes.length,up,down,flat:quotes.length-up-down,limitUp,limitDown},
      distribution:labels.map((label,i)=>[label,bins[i]]),earnings:[{count:sample.length,median:median(sample),gap:null}],
      trend:{maAbovePct,netNewHighPct,netAdvance:up-down,breakouts:Object.fromEntries(windows.map((n,i)=>[n,stats[i]]))},
      market:market([maAbovePct[20],maAbovePct[60],netNewHighPct[20]]),short:short([prior.median,sealRate,promotionRate]),
      detail:{limitUpCount:sealed,limitDownCount:fell,brokenRate:pct(touched-sealed,touched),sealRate,promotionRate,consecutiveCount:consecutive,maxBoard,moneyEffect}}
  }
}
