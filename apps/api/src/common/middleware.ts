import type { NextFunction, Request, Response } from 'express'

/** /api 全路径安全响应头：禁止 MIME 嗅探并限制 Referer 外泄。 */
export function securityHeaders(_req: Request, res: Response, next: NextFunction) {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'same-origin')
  next()
}

/** /api/v1 响应缓存基线：私有；匿名数据由 CacheInterceptor 升级为 public。 */
export function cacheBaseline(_req: Request, res: Response, next: NextFunction) {
  res.setHeader('Cache-Control', 'private, no-store')
  res.setHeader('Vary', 'Cookie')
  next()
}