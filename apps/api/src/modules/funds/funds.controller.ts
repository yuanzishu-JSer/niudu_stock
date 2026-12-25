import { Controller, Get, Inject, Query, Req, UseGuards, UseInterceptors } from '@nestjs/common'
import { RateLimitGuard } from '../../common/rate-limit.guard'
import { SessionGuard } from '../../common/session.guard'
import { AccessGuard } from '../../common/access.guard'
import { Access } from '../../common/access.decorator'
import { EnvelopeInterceptor } from '../../common/envelope.interceptor'
import { CacheInterceptor } from '../../common/cache.interceptor'
import { ZodQueryPipe } from '../../common/zod-query.pipe'
import { periodQuery, type PeriodQuery } from '../../common/dto'
import type { ApiRequest } from '../../common/request'
import { FundsService } from './funds.service'
import { etfQuery, type EtfQuery } from './funds.dto'

/** 资金域接口：overview/turnover/margin 公开；etf 支持会员排序与分页，游客仅规模前十。 */
@Controller('api/v1/funds')
@UseGuards(RateLimitGuard, SessionGuard, AccessGuard)
@UseInterceptors(EnvelopeInterceptor, CacheInterceptor)
export class FundsController {
  constructor(@Inject(FundsService) private readonly funds: FundsService) {}

  @Get('overview')
  overview(@Query(new ZodQueryPipe(periodQuery())) q: PeriodQuery) { return this.funds.overview(q.period) }

  @Get('turnover')
  turnover(@Query(new ZodQueryPipe(periodQuery())) q: PeriodQuery) { return this.funds.turnover(q.period) }

  @Get('margin')
  margin(@Query(new ZodQueryPipe(periodQuery())) q: PeriodQuery) { return this.funds.margin(q.period) }

  @Get('etf')
  @Access({ page: true })
  etf(@Query(new ZodQueryPipe(etfQuery)) q: EtfQuery, @Req() req: ApiRequest) {
    return this.funds.etf(q.sort, q.limit, q.page, req.member === true)
  }
}