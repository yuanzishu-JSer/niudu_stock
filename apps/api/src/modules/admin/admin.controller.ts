import { Controller, Get, Inject, UseGuards, UseInterceptors } from '@nestjs/common'
import { RateLimitGuard } from '../../common/rate-limit.guard'
import { SessionGuard } from '../../common/session.guard'
import { AccessGuard } from '../../common/access.guard'
import { Access } from '../../common/access.decorator'
import { EnvelopeInterceptor } from '../../common/envelope.interceptor'
import { AdminService } from './admin.service'

/** 管理端只读接口：仅管理员可访问，直接查询数据库而非发布快照。 */
@Controller('api/v1/admin')
@Access({ admin: true })
@UseGuards(RateLimitGuard, SessionGuard, AccessGuard)
@UseInterceptors(EnvelopeInterceptor)
export class AdminController {
  constructor(@Inject(AdminService) private readonly admin: AdminService) {}

  @Get('collection')
  collection() { return this.admin.collection() }

  @Get('coverage')
  coverage() { return this.admin.coverage() }

  @Get('users')
  users() { return this.admin.users() }
}