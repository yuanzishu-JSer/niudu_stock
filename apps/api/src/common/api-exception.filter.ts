import { Catch, type ArgumentsHost, type ExceptionFilter, HttpException } from '@nestjs/common'
import type { Response } from 'express'
import { envelope } from './envelope'

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>()
    const status = exception instanceof HttpException ? exception.getStatus() : 500
    if (status >= 500) console.error(exception)
    res.setHeader('Cache-Control', 'private, no-store')
    res.setHeader('Vary', 'Cookie')
    res.status(status).json(envelope(status, null))
  }
}