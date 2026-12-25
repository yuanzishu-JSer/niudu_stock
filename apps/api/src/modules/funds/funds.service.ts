import { Injectable } from '@nestjs/common'
import { fundsView } from '../../queries'
import { withRelease } from '../../common/snapshot'

/**
 * 资金域服务：overview/turnover/margin 读取 funds 发布；
 * etf 读取独立的 etf 发布（由 fundsView 内部按 section='etf' 再取发布记录）。
 */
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
    // ETF 接口不接受 period 查询参数，fundsView 的 etf 分支也不会使用该值，固定传 20
    return withRelease('funds', (tx, release) => fundsView(tx, 'etf', release.tradeDate, 20, member, sort, limit, page))
  }
}