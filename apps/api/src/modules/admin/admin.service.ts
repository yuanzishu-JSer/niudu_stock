import { Injectable } from '@nestjs/common'
import { prisma } from '../../store'

/** 管理端只读查询：返回最近 100 条用户、采集日志与数据质量记录。 */
@Injectable()
export class AdminService {
  users() {
    return prisma.user.findMany({ select: { id: true, name: true, email: true, role: true }, take: 100, orderBy: { createdAt: 'desc' } })
  }

  collection() {
    return prisma.collectionLog.findMany({ take: 100, orderBy: { tradeDate: 'desc' } })
  }

  coverage() {
    return prisma.dataQuality.findMany({ take: 100, orderBy: { tradeDate: 'desc' } })
  }
}