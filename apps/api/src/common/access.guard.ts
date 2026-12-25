import { CanActivate, ExecutionContext, HttpException, Injectable, Inject, UnauthorizedException } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { access } from '../policy'
import { ACCESS_KEY, type AccessMeta } from './access.decorator'
import { DEFAULT_PERIOD } from './dto'
import type { ApiRequest } from './request'

/** 权限策略：委托 policy.access（period 范围/会员专属/管理员），page>1 游客拒绝按路由元数据。 */
@Injectable()
export class AccessGuard implements CanActivate {
  constructor(@Inject(Reflector) private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const meta = this.reflector.getAllAndOverride<AccessMeta>(ACCESS_KEY, [context.getHandler(), context.getClass()]) ?? {}
    const req = context.switchToHttp().getRequest<ApiRequest>()
    const member = req.member === true, admin = req.admin === true
    const key = meta.admin ? 'admin/' : meta.key ?? 'data'
    // period 未传时使用路由声明的默认值（如 comparison 为 1250）；范围校验先于会员/管理员判断
    const period = Number(req.query.period ?? meta.period ?? DEFAULT_PERIOD)
    const status = access(key, period, member, admin)
    if (status !== 200) throw new HttpException('', status)
    // funds/etf 的分页仅会员可用；游客 page>1 直接 401
    if (meta.page && !member && Number(req.query.page ?? 1) > 1) throw new UnauthorizedException()
    return true
  }
}