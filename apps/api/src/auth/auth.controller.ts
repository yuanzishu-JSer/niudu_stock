import { All, Controller, Req, Res } from '@nestjs/common'
import type { Request, Response } from 'express'
import { toNodeHandler } from 'better-auth/node'
import { identity } from '../auth'

@Controller('api/auth')
export class AuthController {
  @All('*splat')
  async handle(@Req() req: Request, @Res() res: Response) {
    const { auth } = await identity()
    await toNodeHandler(auth)(req, res)
  }
}