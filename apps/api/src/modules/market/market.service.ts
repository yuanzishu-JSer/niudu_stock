import { Injectable } from '@nestjs/common'
import { marketView } from '../../queries'
import { withRelease } from '../../common/snapshot'

@Injectable()
export class MarketService {
  private run(field: string, period: number) {
    return withRelease('market', (tx, release) => marketView(tx, field, release.tradeDate, period))
  }

  overview(period: number) { return this.run('overview', period) }
  indices(period: number) { return this.run('indices', period) }
  distribution(period: number) { return this.run('distribution', period) }
  breadth(period: number) { return this.run('breadth', period) }
  earnings(period: number) { return this.run('earnings', period) }
  history(period: number) { return this.run('history', period) }
  comparison(period: number) { return this.run('comparison', period) }
}