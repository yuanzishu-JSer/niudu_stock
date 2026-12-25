import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common'
import { map, type Observable } from 'rxjs'
import { envelope } from './envelope'

/** 成功返回值统一包络 {code:0,message:'success',data}；Controller 只返回纯数据。 */
@Injectable()
export class EnvelopeInterceptor implements NestInterceptor {
  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(map(data => envelope(200, data)))
  }
}