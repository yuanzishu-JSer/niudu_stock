import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common'
import { fromNodeHeaders } from 'better-auth/node'
import { identity } from '../auth'
import type { ApiRequest } from './request'

/** 解析 Better Auth 会话挂到 req（匿名放行，绝不拒绝）；后续 AccessGuard/CacheInterceptor 读取。 */
@Injectable()
export class SessionGuard implements CanActivate {
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<ApiRequest>()
    const headers = fromNodeHeaders(req.headers)
    req.session = headers.has('cookie') ? await (await identity()).auth.api.getSession({ headers }) : null
    req.member = !!req.session
    req.admin = req.session?.user.role === 'admin'
    return true
  }
}