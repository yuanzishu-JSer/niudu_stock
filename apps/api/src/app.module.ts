import { Module, type OnApplicationShutdown } from '@nestjs/common'
import { CommonModule } from './common/common.module'
import { MarketModule } from './modules/market/market.module'
import { FundsModule } from './modules/funds/funds.module'
import { SentimentModule } from './modules/sentiment/sentiment.module'
import { AdminModule } from './modules/admin/admin.module'
import { HealthModule } from './modules/health/health.module'
import { AuthModule } from './auth/auth.module'
import { prisma } from './store'

@Module({
  imports: [CommonModule, MarketModule, FundsModule, SentimentModule, AdminModule, HealthModule, AuthModule],
})
export class AppModule implements OnApplicationShutdown {
  // HTTP 服务与离线任务共用 store.ts 中的 Prisma 单例，停机时统一断开
  async onApplicationShutdown() {
    await prisma.$disconnect()
  }
}