import { ServiceUnavailableException } from '@nestjs/common'
import { prisma, type Tx } from '../store'

type Release = { tradeDate: Date; first: Date; updatedAt: Date }

/** 在 RepeatableRead 事务中读取已发布快照；未发布抛 503。各域 Service 共用。 */
export async function withRelease<T>(section: string, fn: (tx: Tx, release: Release) => Promise<T>): Promise<T> {
  const result = await prisma.$transaction(async tx => {
    const release = await tx.dataRelease.findUnique({ where: { section } })
    if (!release) return null
    return fn(tx, release)
  }, { isolationLevel: 'RepeatableRead', timeout: 15000 })
  if (result == null) throw new ServiceUnavailableException()
  return result
}