import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { AppModule } from './app.module'
import { ApiExceptionFilter } from './common/api-exception.filter'
import { cacheBaseline, securityHeaders } from './common/middleware'

/**
 * 创建已完成通用装配的应用：main 与 HTTP 测试共用，避免契约配置漂移。
 * Better Auth 的 toNodeHandler 自行读取请求体，因此关闭 Nest 内置 body parser；
 * 安全头/缓存基线必须在路由前挂载，全局异常过滤器保证 404 与错误响应也使用统一包络。
 */
export async function createApiApp(options: { logger?: boolean } = {}) {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bodyParser: false,
    ...(options.logger === false ? { logger: false } : {}),
  })
  app.disable('x-powered-by')
  app.use('/api', securityHeaders)
  app.use('/api/v1', cacheBaseline)
  app.useGlobalFilters(new ApiExceptionFilter())
  return app
}
