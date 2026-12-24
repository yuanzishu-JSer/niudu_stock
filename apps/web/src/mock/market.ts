import { periods, perceptionGap, summarizeReturns } from '../domain/market'

export const date = '2026-12-22'
export const groups = ['A股','港股','美股'] as const
type Six = [number,number,number,number,number,number]
// Simulated aggregate capitalizations in trillions of local currency, trailing PE and historical percentile.
const valuations: Record<string, [number, number, number]> = {
  '000985':[110.28,20.32,42], '000001':[62.31,14.21,46], '399001':[28.64,25.63,52],
  '000510':[56.72,14.76,41], '000016':[25.18,10.86,32], '000300':[55.16,12.52,35],
  '000905':[16.24,25.62,26], '000852':[12.07,42.61,58], '932000':[8.02,52.31,66],
  '399006':[8.63,35.24,18], '000688':[3.65,85.62,92], '000922':[12.62,7.61,42],
  '899050':[0.32,38.47,67], HSI:[31.52,12.16,55], HSTECH:[15.29,24.89,32],
  SPX:[58.43,27.35,84], NDX:[31.25,34.56,79],
}
function quote(name:string, code:string, close:number, returns:Six, high:number,
  averages:[number,number,number,number], group:typeof groups[number]='A股') {
  const [a,b,c,d] = averages
  const [marketCap,pe,pePercentile] = valuations[code]
  return {name,code,close,returns,high,group,marketCap,pe,pePercentile,averages:{20:a,60:b,120:c,250:d},
    tradingDay:group==='美股'?'2026-12-21':date}
}

export const indices = [
  quote('中证全指','000985',5683.42,[0.82,1.56,3.27,-2.61,12.63,14.25],6012,[5565,5718,5512,5215]),
  quote('上证指数','000001',3892.16,[0.56,1.02,2.18,3.52,9.68,11.52],4058,[3841,3805,3754,3586]),
  quote('深证成指','399001',12368.52,[-0.35,1.21,3.87,-1.06,15.84,17.39],13275,[12265,12418,11957,11380]),
  quote('中证A500','000510',4936.56,[0.76,1.35,3.51,2.74,11.35,13.11],5238,[4870,4812,4756,4478]),
  quote('上证50','000016',2865.28,[0.32,0.66,1.25,4.56,8.32,9.45],3021,[2824,2786,2697,2654]),
  quote('沪深300','000300',4568.32,[1.08,2.31,4.65,5.86,13.26,15.32],4820,[4410,4365,4210,4117]),
  quote('中证500','000905',6283.89,[0.68,1.12,2.52,-3.67,12.56,13.69],6878,[6212,6439,6158,5875]),
  quote('中证1000','000852',6352.78,[-0.35,-1.32,0.86,-5.23,8.35,10.23],7286,[6375,6577,6610,6018]),
  quote('中证2000','932000',2851.93,[-0.61,-2.14,-1.51,-6.87,7.23,9.12],3310,[2900,3043,3115,2783]),
  quote('创业板指','399006',2786.32,[1.62,3.52,7.86,5.32,23.51,25.18],3021,[2688,2591,2514,2328]),
  quote('科创50','000688',1286.57,[1.82,4.68,8.32,6.84,26.86,29.53],1450,[1210,1178,1141,1058]),
  quote('中证红利','000922',5532.68,[-0.26,0.36,-1.21,2.34,7.23,8.57],5892,[5582,5495,5432,5295]),
  quote('北证50','899050',1362.83,[-1.12,-2.56,-3.85,-7.31,15.35,18.63],1680,[1414,1510,1477,1298]),
  quote('恒生指数','HSI',25462.28,[1.25,2.53,5.36,-1.67,18.61,20.35],27045,[24967,25333,24778,23654],'港股'),
  quote('恒生科技','HSTECH',5618.63,[2.13,4.63,8.79,-2.68,22.52,25.29],6436,[5364,5664,5320,5163],'港股'),
  quote('标普500','SPX',6648.55,[0.36,1.21,3.56,5.31,12.65,14.52],6732,[6556,6480,6261,6090],'美股'),
  quote('纳斯达克100','NDX',24321.53,[-0.32,0.62,2.88,6.23,16.21,18.56],25112,[24148,23779,23126,22234],'美股'),
]

// Interpolate a single mock history through known closing levels, then rebase the visible window.
export function comparisonSeries(q:typeof indices[number], days:5|20|60) {
  const offsets = [0,1,5,20,60]
  const levels = [q.close,...q.returns.slice(0,4).map(r=>q.close/(1+r/100))]
  const phase = Array.from(q.code).reduce((s,c)=>s*1.3+c.charCodeAt(0),0)
  const base = levels[offsets.indexOf(days)]
  return Array.from({length:days+1},(_,i)=>{
    const age = days-i
    const right = offsets.findIndex(n=>n>=age)
    if (offsets[right]===age) return (levels[right]/base-1)*100
    const left = right-1
    const t = (age-offsets[left])/(offsets[right]-offsets[left])
    const trend = levels[left]*(1-t)+levels[right]*t
    const noise = Math.sin(Math.PI*t)*(.009*Math.sin(age*.6+phase)+.005*Math.sin(age*2.5+phase))
    return (trend*(1+noise)/base-1)*100
  })
}

export const distribution = [
  ['≤−10%',23],['−10~−7',44],['−7~−5',95],['−5~−3',232],['−3~−1',642],['−1~0',780],
  ['平盘',108],['0~1',1148],['1~3',1376],['3~5',485],['5~7',212],['7~10',93],['≥10%',62],
] as const
const sum = (start:number,end?:number) => distribution.slice(start,end).reduce((n,x)=>n+x[1],0)
export const breadth = {up:sum(7),flat:sum(6,7),down:sum(0,6),total:sum(0),limitUp:78,limitDown:16}

const benchmarks = [.82,1.58,3.36,-2.35,14.21,15.91]
// Representative return cohorts for the filtered sample (not the full exchange counts).
export const earnings = [
  [-8,-3,-2,-1,-.8,-.6,-.3,0,.1,.2,.46,.68,.8,1,1.2,1.6,2,2.5,3.2,5,9],
  [-12,-7,-5,-4,-3,-2,-1,-.6,-.2,.2,.75,1,2,3,4,5,6,7,8,10,16],
  [-21,-16,-10,-7,-6,-3,-1,.2,.4,1,2.45,3,4,5,6,8,10,12,13,15,25],
  [-30,-22,-20,-18,-16,-13,-11,-9,-7,-6,-4.8,-3,-1,1,2,4,6,9,10,18,37],
  [-41,-30,-25,-15,-10,-4,-1,2,4,6,8.73,10,12,15,21,25,32,38,47,58,92],
  [-46,-29,-21,-13,-6,-2,1,4,5,7,10.31,12,14,19,22,27,33,42,51,64,106],
].map((sample,i)=>{
  const stats = summarizeReturns(sample)
  return {...stats,period:periods[i],benchmark:benchmarks[i],gap:perceptionGap(benchmarks[i],stats.median)}
})
