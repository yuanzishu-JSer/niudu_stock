import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { AppModule } from './app.module'
import { ApiExceptionFilter } from './common/api-exception.filter'
import { cacheBaseline, securityHeaders } from './common/middleware'

/** 创建已完成通用中间件/过滤器装配的应用；main 与 HTTP 测试共用，避免契约配置漂移。 */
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
