import { z } from 'zod'

/** 非 ETF 接口通用查询：仅 period，1..1250；默认 20，comparison 默认 1250。AccessGuard 复用同一默认值。 */
export const DEFAULT_PERIOD = 20
export const COMPARISON_PERIOD = 1250

export const periodQuery = (defaultPeriod = DEFAULT_PERIOD) =>
  z.object({ period: z.coerce.number().int().min(1).max(1250).default(defaultPeriod) }).strict()

export type PeriodQuery = z.infer<ReturnType<typeof periodQuery>>