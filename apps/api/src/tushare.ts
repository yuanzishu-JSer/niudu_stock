import { setTimeout as wait } from 'node:timers/promises'
import { z } from 'zod'

/**
 * Tushare HTTP 客户端与响应解码：
 * - 按 interval 毫秒限频串行调用（next 记录下一次允许请求时间）；
 * - 频次类业务码等待 1 分钟后最多重试 2 次，其他网络/HTTP 异常指数退避重试；
 * - 响应严格校验 fields/items 列数，字段缺失或错位直接抛错，避免静默污染数据。
 */
const response=z.object({fields:z.array(z.string()).min(1),items:z.array(z.array(z.union([z.string(),z.number(),z.null()])))})
/** 将 Tushare 的 fields+items 二维数组解码为对象数组；每行列数必须与 fields 一致，否则视为数据缺失。 */
export function decode(body:{code:number,data?:unknown,msg?:string}){
  if(body.code!==0) throw Error(`Tushare ${Number(body.code)}`)
  const {fields,items}=response.parse(body.data)
  return items.map(values=>{
    if(values.length!==fields.length) throw Error('Tushare 字段缺失')
    return Object.fromEntries(fields.map((k,i)=>[k,values[i]])) as Record<string, string|number|null>
  })
}
export function client(token:string,interval=350){
  if(!token) throw Error('缺少 TUSHARE_TOKEN')
  let next=0
  // next 记录下一次允许发起请求的时间；重试同样受最小间隔约束，避免触发上游频次限制
  return async(api_name:string,params:Record<string,string>,fields:string)=>{
    for(let i=0;;i++){
      await wait(Math.max(0,next-Date.now()));next=Date.now()+interval
      try{
        const res=await fetch('https://api.tushare.pro',{method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({api_name,params,fields,token}),redirect:'error',signal:AbortSignal.timeout(60000)})
        if(!res.ok) throw Error(`HTTP ${res.status}`)
        const body=await res.json()
        if(body.code && /频次|每分钟|频率/.test(body.msg) && i<2){await wait(61000);continue}
        return decode(body)
      }catch(e){
        if(e instanceof Error && /^Tushare /.test(e.message)) throw e
        if(i===2) throw Error(`${api_name} 请求或响应校验失败`)
        await wait(1000*2**i)
      }
    }
  }
}
