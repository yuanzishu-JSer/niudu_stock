import { prismaAdapter } from 'better-auth/adapters/prisma'
import { prisma } from './store'
import { randomBytes } from 'node:crypto'
import { betterAuth } from 'better-auth'

/**
 * Better Auth 懒初始化：匿名数据请求不会触发，只有 /api/auth/* 或带 Cookie 的数据请求才加载。
 * Better Auth 为 ESM-only，CommonJS 构建依赖 Node 22.12+ 的 require(ESM)。
 * test=true 时使用随机密钥与固定本地回调地址，供不依赖环境变量的测试使用。
 */
export async function initialize(test=false){
  const secret=test?randomBytes(48).toString('hex'):process.env.BETTER_AUTH_SECRET
  if(!secret?.trim())throw new Error('请在服务端配置 BETTER_AUTH_SECRET')
  const database=prismaAdapter(prisma,{provider:'mysql'})
  const options={database,secret,
    baseURL:test?'http://127.0.0.1:5173':process.env.BETTER_AUTH_URL||'http://127.0.0.1:5173',
    // 配置了 BETTER_AUTH_URL 时只信任该站点（自身 baseURL）；未配置时信任本地 Vite 开发地址
    trustedOrigins:process.env.BETTER_AUTH_URL?[]:['http://localhost:5173','http://127.0.0.1:5173'],
    emailAndPassword:{enabled:true},rateLimit:{enabled:true,window:60,max:60,customRules:{'/sign-in/email':{window:60,max:5}}},
    // input:false 禁止客户端通过注册/更新接口写入角色；管理员由数据库维护人员设置
    user:{additionalFields:{role:{type:'string' as const,required:false,defaultValue:'member',input:false as const}}}}
  return {auth:betterAuth(options)}
}
let instance:ReturnType<typeof initialize>|undefined
/** 获取单例；初始化失败时清除缓存，便于补齐配置后重试。 */
export function identity(){
  if(!instance){
    const current=initialize()
    instance=current
    current.catch(()=>{if(instance===current)instance=undefined})
  }
  return instance
}
/** 仅测试使用：丢弃已缓存的 Better Auth 实例，使下一次请求按当前环境变量重新初始化。 */
export function resetIdentity(){instance=undefined}
