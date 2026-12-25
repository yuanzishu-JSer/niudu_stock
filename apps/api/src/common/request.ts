import type { Request } from 'express'

export interface ApiSession {
  user: { role: string }
}

export interface ApiRequest extends Request {
  session?: ApiSession | null
  member?: boolean
  admin?: boolean
}