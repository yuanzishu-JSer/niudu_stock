import { Injectable } from '@nestjs/common'
import { sentimentView } from '../../queries'
import { withRelease } from '../../common/snapshot'

@Injectable()
export class SentimentService {
  private run(field: string, period: number, member: boolean) {
    return withRelease('market', (tx, release) => sentimentView(tx, field, release.tradeDate, period, member))
  }

  overview(period: number, member: boolean) { return this.run('overview', period, member) }
  score(period: number, member: boolean) { return this.run('score', period, member) }
  history(period: number, member: boolean) { return this.run('history', period, member) }
  adl(period: number, member: boolean) { return this.run('adl', period, member) }
  limits(period: number, member: boolean) { return this.run('limits', period, member) }
  streaks(period: number, member: boolean) { return this.run('streaks', period, member) }
  detail(period: number, member: boolean) { return this.run('detail', period, member) }
}