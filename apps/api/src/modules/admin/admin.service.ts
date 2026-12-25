import { Injectable } from '@nestjs/common'
import { prisma } from '../../store'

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