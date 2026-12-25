import { Global, Module } from '@nestjs/common'
import { RateLimitGuard } from './rate-limit.guard'
import { SessionGuard } from './session.guard'
import { AccessGuard } from './access.guard'
import { EnvelopeInterceptor } from './envelope.interceptor'
import { CacheInterceptor } from './cache.interceptor'

/** 全局共享横切组件：限流守卫必须跨路由单例，保证 60 次/分钟/IP 的全局配额语义。 */
@Global()
@Module({
  providers: [RateLimitGuard, SessionGuard, AccessGuard, EnvelopeInterceptor, CacheInterceptor],
  exports: [RateLimitGuard, SessionGuard, AccessGuard, EnvelopeInterceptor, CacheInterceptor],
})
export class CommonModule {}