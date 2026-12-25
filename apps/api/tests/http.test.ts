import 'reflect-metadata'
import { expect, test } from 'vitest'
import { createApiApp } from '../src/bootstrap'
import { resetIdentity } from '../src/auth'

test('Nest HTTP layer keeps the v1 envelope, headers, guards and validation without MySQL', async () => {
  const app = await createApiApp({ logger: false })
  await app.listen(0, '127.0.0.1')
  const base = await app.getUrl()
  const savedSecret = process.env.BETTER_AUTH_SECRET
  const expectPrivate = (res: Response) => {
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(res.headers.get('vary')).toBe('Cookie')
  }
  try {
    const health = await fetch(base + '/api/v1/health')
    expect(health.status).toBe(200)
    expect(health.headers.get('x-powered-by')).toBeNull()
    expect(health.headers.get('x-content-type-options')).toBe('nosniff')
    expect(health.headers.get('referrer-policy')).toBe('same-origin')
    expectPrivate(health)
    expect(await health.json()).toEqual({ code: 0, message: 'success', data: { status: 'ok' } })

    const missing = await fetch(base + '/api/v1/market/unknown')
    expect(missing.status).toBe(404)
    expectPrivate(missing)
    expect(await missing.json()).toEqual({ code: 404, message: '接口不存在', data: null })

    const badParam = await fetch(base + '/api/v1/funds/etf?sort=bad')
    expect(badParam.status).toBe(400)
    expectPrivate(badParam)
    expect(await badParam.json()).toEqual({ code: 400, message: '参数无效', data: null })

    const duplicate = await fetch(base + '/api/v1/funds/etf?sort=scale&sort=change')
    expect(duplicate.status).toBe(400)
    expectPrivate(duplicate)
    expect(await duplicate.json()).toEqual({ code: 400, message: '参数无效', data: null })

    const unknownParam = await fetch(base + '/api/v1/market/overview?foo=1')
    expect(unknownParam.status).toBe(400)
    expectPrivate(unknownParam)
    expect(await unknownParam.json()).toEqual({ code: 400, message: '参数无效', data: null })

    const guest = await fetch(base + '/api/v1/market/history?period=21')
    expect(guest.status).toBe(401)
    expectPrivate(guest)
    expect(await guest.json()).toEqual({ code: 401, message: '请登录后查看', data: null })

    const guestPage = await fetch(base + '/api/v1/funds/etf?page=2')
    expect(guestPage.status).toBe(401)
    expectPrivate(guestPage)
    expect(await guestPage.json()).toEqual({ code: 401, message: '请登录后查看', data: null })

    const guestAdmin = await fetch(base + '/api/v1/admin/users')
    expect(guestAdmin.status).toBe(401)
    expectPrivate(guestAdmin)
    expect(await guestAdmin.json()).toEqual({ code: 401, message: '请登录后查看', data: null })

    const guestComparison = await fetch(base + '/api/v1/market/comparison')
    expect(guestComparison.status).toBe(401)
    expectPrivate(guestComparison)
    expect(await guestComparison.json()).toEqual({ code: 401, message: '请登录后查看', data: null })

    const unmatched = await fetch(base + '/api/other')
    expect(unmatched.status).toBe(404)
    expectPrivate(unmatched)
    expect(await unmatched.json()).toEqual({ code: 404, message: '接口不存在', data: null })

    if (!savedSecret?.trim()) process.env.BETTER_AUTH_SECRET = 'test-only-http-secret-0123456789abcdef0123456789abcdef'
    resetIdentity()
    const auth = await fetch(base + '/api/auth/get-session')
    expect(auth.status).toBe(200)
    expect(await auth.json()).toBeNull()
  } finally {
    resetIdentity()
    if (savedSecret === undefined) delete process.env.BETTER_AUTH_SECRET
    else process.env.BETTER_AUTH_SECRET = savedSecret
    await app.close()
  }
})
