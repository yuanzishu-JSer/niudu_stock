import { BadRequestException, Injectable, PipeTransform } from '@nestjs/common'
import type { ZodType } from 'zod'

/** 查询参数校验：拒绝重复参数（Express 解析为数组）与未知键（strict），zod coerce 后输出类型化 DTO。 */
@Injectable()
export class ZodQueryPipe implements PipeTransform {
  constructor(private readonly schema: ZodType) {}

  transform(value: unknown) {
    if (value && typeof value === 'object' && Object.values(value).some(Array.isArray)) throw new BadRequestException()
    const result = this.schema.safeParse(value ?? {})
    if (!result.success) throw new BadRequestException()
    return result.data
  }
}