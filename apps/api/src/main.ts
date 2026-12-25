import 'reflect-metadata'
import 'dotenv/config'
import { createApiApp } from './bootstrap'

async function bootstrap() {
  if (!process.env.BETTER_AUTH_SECRET?.trim()) console.warn('警告：未配置 BETTER_AUTH_SECRET，认证与会员接口将不可用')
  const app = await createApiApp()
  app.enableShutdownHooks()
  const port = Number(process.env.PORT ?? 3000)
  const host = process.env.HOST ?? '127.0.0.1'
  await app.listen(port, host)
  console.log(`API 已启动 http://${host}:${port}`)
}
bootstrap().catch(err => {
  console.error('API 启动失败', err)
  process.exit(1)
})
