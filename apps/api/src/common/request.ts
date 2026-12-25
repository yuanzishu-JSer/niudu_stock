import type { Request } from 'express'

/** Express 请求上由 SessionGuard 写入、AccessGuard 与 CacheInterceptor 读取的会话/权限标记。 */
export interface ApiSession {
  user: { role: string }
}

export interface ApiRequest extends Request {
  session?: ApiSession | null
  member?: boolean
  admin?: boolean
}