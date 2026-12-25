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
import { SentimentService } from './sentiment.service'

/** 情绪域接口：limits/streaks/detail 为会员专属，会员响应还包含明细与趋势数据。 */
@Controller('api/v1/sentiment')
@UseGuards(RateLimitGuard, SessionGuard, AccessGuard)
@UseInterceptors(EnvelopeInterceptor, CacheInterceptor)
export class SentimentController {
  constructor(@Inject(SentimentService) private readonly sentiment: SentimentService) {}

  @Get('overview')
  overview(@Query(new ZodQueryPipe(periodQuery())) q: PeriodQuery, @Req() req: ApiRequest) { return this.sentiment.overview(q.period, req.member === true) }

  @Get('score')
  score(@Query(new ZodQueryPipe(periodQuery())) q: PeriodQuery, @Req() req: ApiRequest) { return this.sentiment.score(q.period, req.member === true) }

  @Get('history')
  history(@Query(new ZodQueryPipe(periodQuery())) q: PeriodQuery, @Req() req: ApiRequest) { return this.sentiment.history(q.period, req.member === true) }

  @Get('adl')
  adl(@Query(new ZodQueryPipe(periodQuery())) q: PeriodQuery, @Req() req: ApiRequest) { return this.sentiment.adl(q.period, req.member === true) }

  @Get('limits')
  @Access({ key: 'sentiment/limits' })
  limits(@Query(new ZodQueryPipe(periodQuery())) q: PeriodQuery, @Req() req: ApiRequest) { return this.sentiment.limits(q.period, req.member === true) }

  @Get('streaks')
  @Access({ key: 'sentiment/streaks' })
  streaks(@Query(new ZodQueryPipe(periodQuery())) q: PeriodQuery, @Req() req: ApiRequest) { return this.sentiment.streaks(q.period, req.member === true) }

  @Get('detail')
  @Access({ key: 'sentiment/detail' })
  detail(@Query(new ZodQueryPipe(periodQuery())) q: PeriodQuery, @Req() req: ApiRequest) { return this.sentiment.detail(q.period, req.member === true) }
}