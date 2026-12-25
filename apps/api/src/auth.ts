import { prismaAdapter } from 'better-auth/adapters/prisma'
import { prisma } from './store'
import { randomBytes } from 'node:crypto'
import { betterAuth } from 'better-auth'

export async function initialize(test=false){
  const secret=test?randomBytes(48).toString('hex'):process.env.BETTER_AUTH_SECRET
  if(!secret?.trim())throw new Error('请在服务端配置 BETTER_AUTH_SECRET')
  const database=prismaAdapter(prisma,{provider:'mysql'})
  const options={database,secret,
    baseURL:test?'http://127.0.0.1:5173':process.env.BETTER_AUTH_URL||'http://127.0.0.1:5173',
    trustedOrigins:process.env.BETTER_AUTH_URL?[]:['http://localhost:5173','http://127.0.0.1:5173'],
    emailAndPassword:{enabled:true},rateLimit:{enabled:true,window:60,max:60,customRules:{'/sign-in/email':{window:60,max:5}}},
    user:{additionalFields:{role:{type:'string' as const,required:false,defaultValue:'member',input:false as const}}}}
  return {auth:betterAuth(options)}
}
let instance:ReturnType<typeof initialize>|undefined
export function identity(){
  if(!instance){
    const current=initialize()
    instance=current
    current.catch(()=>{if(instance===current)instance=undefined})
  }
  return instance
}
export function resetIdentity(){instance=undefined}
