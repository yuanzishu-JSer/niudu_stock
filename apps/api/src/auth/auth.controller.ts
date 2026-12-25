import { All, Controller, Req, Res } from '@nestjs/common'
import type { Request, Response } from 'express'
import { toNodeHandler } from 'better-auth/node'
import { identity } from '../auth'

/** /api/auth/* 全部方法与子路径统一转发给 Better Auth 官方 Node handler（自行读取请求体）。 */
@Controller('api/auth')
export class AuthController {
  @All('*splat')
  async handle(@Req() req: Request, @Res() res: Response) {
    const { auth } = await identity()
    await toNodeHandler(auth)(req, res)
  }
}