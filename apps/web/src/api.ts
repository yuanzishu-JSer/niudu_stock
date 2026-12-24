import { ref } from 'vue'

export const member=ref(false)
export const date=ref('')
export async function api<T>(path:string):Promise<T>{
  const response=await fetch('/api/v1/'+path,{cache:'no-store'})
  if(!response.headers.get('content-type')?.includes('application/json'))throw Error('数据服务暂不可用')
  const body=await response.json()
  if(!response.ok)throw Error(body.message||'数据加载失败')
  return body.data
}
// API 的 marketCap 单位为亿元，展示时换算为万亿元。
export type IndexQuote={code:string,name:string,close:number,group:string,high:number|null,marketCap:number|null,pe:number|null,pePercentile:number|null,returns:[number,...(number|null)[]],path:number[]}
export type Overview={date:string,indices:IndexQuote[],breadth:{up:number,down:number,flat:number,total:number,limitUp:number,limitDown:number},distribution:[string,number][],earnings:{median:number|null,gap:number|null}[]}
export type Comparison={dates:string[],indices:{code:string,name:string,levels:(number|null)[]}[]}
