import { z } from 'zod'

export const etfQuery = z.object({
  sort: z.enum(['scale', 'change']).default('scale'),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  page: z.coerce.number().int().min(1).max(10000).default(1),
}).strict()

export type EtfQuery = z.infer<typeof etfQuery>