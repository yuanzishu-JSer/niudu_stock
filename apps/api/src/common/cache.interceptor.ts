import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common'
import type { Response } from 'express'
import type { Observable } from 'rxjs'
import type { ApiRequest } from './request'

/** 匿名且无 Cookie 的已发布数据升级为公共缓存；其余保持 middleware 的 private no-store 基线。 */
@Injectable()
export class CacheInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<ApiRequest>()
    const res = context.switchToHttp().getResponse<Response>()
    if (!req.member && !('cookie' in req.headers)) res.setHeader('Cache-Control', 'public, max-age=60')
    return next.handle()
  }
}