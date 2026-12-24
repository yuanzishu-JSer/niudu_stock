import { setTimeout as wait } from 'node:timers/promises'
import { z } from 'zod'

const response=z.object({fields:z.array(z.string()).min(1),items:z.array(z.array(z.union([z.string(),z.number(),z.null()])))})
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
