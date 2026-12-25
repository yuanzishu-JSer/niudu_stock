import { CanActivate, ExecutionContext, HttpException, Injectable } from '@nestjs/common'
import type { ApiRequest } from './request'

/** 单实例每分钟 60 次/IP 限流；CommonModule 全局单例，跨所有数据路由共享配额。health 不挂此守卫。 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly requests = new Map<string, number>()
  private minute = 0

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<ApiRequest>()
    const real = req.headers['x-real-ip']
    const ip = process.env.TRUST_PROXY === '1' ? (Array.isArray(real) ? real[0] : real) || 'local' : 'local'
    const now = Math.floor(Date.now() / 60000)
    if (now !== this.minute) { this.requests.clear(); this.minute = now }
    const count = (this.requests.get(ip) ?? 0) + 1
    this.requests.set(ip, count)
    if (count > 60) throw new HttpException('请求过于频繁', 429)
    return true
  }
}