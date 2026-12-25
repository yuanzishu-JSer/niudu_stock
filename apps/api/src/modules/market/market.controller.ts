import { Controller, Get, Inject, Query, UseGuards, UseInterceptors } from '@nestjs/common'
import { RateLimitGuard } from '../../common/rate-limit.guard'
import { SessionGuard } from '../../common/session.guard'
import { AccessGuard } from '../../common/access.guard'
import { Access } from '../../common/access.decorator'
import { EnvelopeInterceptor } from '../../common/envelope.interceptor'
import { CacheInterceptor } from '../../common/cache.interceptor'
import { ZodQueryPipe } from '../../common/zod-query.pipe'
import { COMPARISON_PERIOD, periodQuery, type PeriodQuery } from '../../common/dto'
import { MarketService } from './market.service'

/** 市场总览域接口：读取 market 发布快照；comparison 为会员专属（默认 period 1250）。 */
@Controller('api/v1/market')
@UseGuards(RateLimitGuard, SessionGuard, AccessGuard)
@UseInterceptors(EnvelopeInterceptor, CacheInterceptor)
export class MarketController {
  constructor(@Inject(MarketService) private readonly market: MarketService) {}

  @Get('overview')
  overview(@Query(new ZodQueryPipe(periodQuery())) q: PeriodQuery) { return this.market.overview(q.period) }

  @Get('indices')
  indices(@Query(new ZodQueryPipe(periodQuery())) q: PeriodQuery) { return this.market.indices(q.period) }

  @Get('distribution')
  distribution(@Query(new ZodQueryPipe(periodQuery())) q: PeriodQuery) { return this.market.distribution(q.period) }

  @Get('breadth')
  breadth(@Query(new ZodQueryPipe(periodQuery())) q: PeriodQuery) { return this.market.breadth(q.period) }

  @Get('earnings')
  earnings(@Query(new ZodQueryPipe(periodQuery())) q: PeriodQuery) { return this.market.earnings(q.period) }

  @Get('history')
  history(@Query(new ZodQueryPipe(periodQuery())) q: PeriodQuery) { return this.market.history(q.period) }

  @Get('comparison')
  @Access({ key: 'market/comparison', period: COMPARISON_PERIOD })
  comparison(@Query(new ZodQueryPipe(periodQuery(COMPARISON_PERIOD))) q: PeriodQuery) { return this.market.comparison(q.period) }
}