import { z } from 'zod'

/** ETF 查询参数：sort 仅 scale/change，limit 1..100，page 1..10000；游客仅可 page=1，且最多返回 10 条。 */
export const etfQuery = z.object({
  sort: z.enum(['scale', 'change']).default('scale'),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  page: z.coerce.number().int().min(1).max(10000).default(1),
}).strict()

export type EtfQuery = z.infer<typeof etfQuery>