import { Controller, Get, UseInterceptors } from '@nestjs/common'
import { EnvelopeInterceptor } from '../../common/envelope.interceptor'

/** 进程健康检查：不限流、不解析会话，始终 private no-store（middleware 基线）。 */
@Controller('api/v1/health')
@UseInterceptors(EnvelopeInterceptor)
export class HealthController {
  @Get()
  health() { return { status: 'ok' } }
}