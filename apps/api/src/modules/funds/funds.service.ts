import { Injectable } from '@nestjs/common'
import { fundsView } from '../../queries'
import { withRelease } from '../../common/snapshot'

@Injectable()
export class FundsService {
  overview(period: number) {
    return withRelease('funds', async (tx, release) => ({
      ...await fundsView(tx, 'overview', release.tradeDate, period, false, 'scale', 20, 1),
      updatedAt: release.updatedAt,
    }))
  }

  turnover(period: number) {
    return withRelease('funds', (tx, release) => fundsView(tx, 'turnover', release.tradeDate, period, false, 'scale', 20, 1))
  }

  margin(period: number) {
    return withRelease('funds', (tx, release) => fundsView(tx, 'margin', release.tradeDate, period, false, 'scale', 20, 1))
  }

  etf(sort: string, limit: number, page: number, member: boolean) {
    return withRelease('funds', (tx, release) => fundsView(tx, 'etf', release.tradeDate, 20, member, sort, limit, page))
  }
}