import { SetMetadata } from '@nestjs/common'

export const ACCESS_KEY = 'access'

export interface AccessMeta {
  /** admin/* 路由：仅管理员 */
  admin?: boolean
  /** 会员专属路由的 policy key（如 market/comparison、sentiment/detail） */
  key?: string
  /** 允许 page 参数；游客 page>1 拒绝（funds/etf） */
  page?: boolean
  /** 该路由 period 缺省值，须与 DTO 默认值一致，供 AccessGuard 范围校验使用 */
  period?: number
}

export const Access = (meta: AccessMeta) => SetMetadata(ACCESS_KEY, meta)