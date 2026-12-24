import { comparisonSeries, date, indices } from './market'

export const ranges = [1,3,5,10] as const
type Years = typeof ranges[number]
type Quote = typeof indices[number]
const [year,month,day] = date.split('-').map(Number)
const anniversary = (age:number) => Date.UTC(year-age,month-1,day)

// 250 synthetic observations per year. Anchor the last 60 returns to the market snapshot.
function generate(q:Quote) {
  let seed = Array.from(q.code).reduce((s,c)=>s*31+c.charCodeAt(0),1) >>> 0
  const annual = q.code==='NDX' ? .145 : q.code==='SPX' ? .096 : .015+(seed%60)/1000
  const recent = comparisonSeries(q,60)
  const prices = recent.map(r=>q.close*(100+r)/(100+recent[60])).reverse()
  for(let i=61;i<=2500;i++) {
    seed = (Math.imul(seed,1664525)+1013904223) >>> 0
    const noise = (seed/2**32-.5)*.028
    const cycle = .0016*Math.sin(i/59)+.001*Math.cos(i/22)
    prices.push(prices[i-1]*Math.exp(noise+cycle-annual/250))
  }
  const scale = q.close/(1+q.returns[5]/100)/prices[250]
  return prices.map((v,i)=>v*scale**Math.max(0,Math.min(1,(i-60)/190)))
}

const history = new Map(indices.map(q=>[q.code,generate(q)]))
const dates = Array.from({length:2501},(_,i)=>{
  const age = Math.floor(i/250)
  const time = anniversary(age)+(anniversary(age+1)-anniversary(age))*(i%250)/250
  return new Date(time).toISOString().slice(0,10).replaceAll('-','/')
})

export function historyFor(q:Quote,years:Years) {
  const prices = history.get(q.code)!
  const start = years*250
  return {
    labels: dates.slice(0,start+1).reverse(),
    values: prices.slice(0,start+1).reverse().map(v=>100*v/prices[start]),
  }
}
