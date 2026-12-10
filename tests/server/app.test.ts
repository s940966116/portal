import request from 'supertest'
import { describe, expect, it, vi } from 'vitest'
import { PORTAL_APPS } from '../../server/apps.ts'
import { createPortal } from '../../server/app.ts'
import { SESSION_TTL_MS, SessionStore } from '../../server/sessions.ts'
import { FAKE_AUTHORIZE_URL, FAKE_LOGOUT_URL, createFakeIdp } from './helpers/fakeIdp.ts'

function setup() {
  const clock = { now: 1_000_000 }
  const sessions = new SessionStore({ ttlMs: SESSION_TTL_MS, now: () => clock.now })
  const idp = createFakeIdp()
  const app = createPortal({ idp, apps: PORTAL_APPS, sessions })
  return { app, idp, sessions, clock, agent: request.agent(app) }
}

function sidOf(res: request.Response): string {
  const cookies = (res.headers['set-cookie'] as unknown as string[] | undefined) ?? []
  const match = cookies.map((c) => /^portal_sid=([^;]*)/.exec(c)).find((m) => m)
  return match?.[1] ?? ''
}

async function signIn(ctx: ReturnType<typeof setup>) {
  const login = await ctx.agent.get('/auth/login')
  const state = ctx.idp.pendings.at(-1)!.state
  const cb = await ctx.agent.get('/auth/callback').query({ state, code: 'abc' })
  return { login, cb, state }
}

describe('GET /auth/login', () => {
  it('302 到 IdP 並設定 portal_sid（HttpOnly、SameSite=Lax）', async () => {
    const { agent } = setup()
    const res = await agent.get('/auth/login')
    expect(res.status).toBe(302)
    expect(res.headers.location).toContain(FAKE_AUTHORIZE_URL)
    const cookie = (res.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('portal_sid='))!
    expect(cookie).toMatch(/HttpOnly/i)
    expect(cookie).toMatch(/SameSite=Lax/i)
    expect(cookie).toMatch(/Path=\//)
  })

  it('IdP 不可用時回 502，訊息含「無法連線到 auth-server」', async () => {
    const { agent, idp } = setup()
    idp.mode = 'unavailable'
    const res = await agent.get('/auth/login')
    expect(res.status).toBe(502)
    expect(res.text).toContain('無法連線到 auth-server')
  })
})

describe('GET /auth/callback', () => {
  it('缺 cookie → 400，不呼叫 finishLogin', async () => {
    const { agent, idp } = setup()
    const res = await agent.get('/auth/callback').query({ state: 'x', code: 'abc' })
    expect(res.status).toBe(400)
    expect(idp.calls.finishLogin).toBe(0)
  })

  it('state 不符 → 400，finishLogin 未被呼叫', async () => {
    const { agent, idp } = setup()
    await agent.get('/auth/login')
    const res = await agent.get('/auth/callback').query({ state: 'wrong', code: 'abc' })
    expect(res.status).toBe(400)
    expect(idp.calls.finishLogin).toBe(0)
  })

  it('缺 state 參數 → 400', async () => {
    const { agent, idp } = setup()
    await agent.get('/auth/login')
    const res = await agent.get('/auth/callback').query({ code: 'abc' })
    expect(res.status).toBe(400)
    expect(idp.calls.finishLogin).toBe(0)
  })

  it('成功回呼 302 到 /，session id 已換發，舊 id 失效，之後 /api/me 回 200', async () => {
    const ctx = setup()
    const { login, cb } = await signIn(ctx)
    const oldId = sidOf(login)
    const newId = sidOf(cb)
    expect(cb.status).toBe(302)
    expect(cb.headers.location).toBe('/')
    expect(newId).not.toBe('')
    expect(newId).not.toBe(oldId)
    expect(ctx.sessions.get(oldId)).toBeUndefined()
    expect(ctx.sessions.get(newId)?.signedIn).toBeDefined()

    const me = await ctx.agent.get('/api/me')
    expect(me.status).toBe(200)
    expect(me.body).toEqual({ name: 'Ada <b>', email: 'ada@example.com' })
  })

  it('舊 session id 在成功回呼後無法使用', async () => {
    const ctx = setup()
    const { login } = await signIn(ctx)
    const res = await request(ctx.app).get('/api/me').set('Cookie', `portal_sid=${sidOf(login)}`)
    expect(res.status).toBe(401)
  })

  it('同一個 state 重放第二次 → 400', async () => {
    const ctx = setup()
    const { state } = await signIn(ctx)
    const calls = ctx.idp.calls.finishLogin
    const replay = await ctx.agent.get('/auth/callback').query({ state, code: 'abc' })
    expect(replay.status).toBe(400)
    expect(ctx.idp.calls.finishLogin).toBe(calls)
  })

  it('用舊 cookie 重放同一個 state → 400', async () => {
    const ctx = setup()
    const login = await ctx.agent.get('/auth/login')
    const state = ctx.idp.pendings.at(-1)!.state
    await ctx.agent.get('/auth/callback').query({ state, code: 'abc' })
    const res = await request(ctx.app)
      .get('/auth/callback')
      .query({ state, code: 'abc' })
      .set('Cookie', `portal_sid=${sidOf(login)}`)
    expect(res.status).toBe(400)
    expect(ctx.idp.calls.finishLogin).toBe(1)
  })

  it('finishLogin 丟 LoginFailedError → 400，仍未登入', async () => {
    const ctx = setup()
    ctx.idp.mode = 'ok'
    await ctx.agent.get('/auth/login')
    const state = ctx.idp.pendings.at(-1)!.state
    ctx.idp.mode = 'login-failed'
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await ctx.agent.get('/auth/callback').query({ state, code: 'abc' })
    expect(res.status).toBe(400)
    expect(errorLog).toHaveBeenCalledWith('登入失敗：', expect.any(Error))
    errorLog.mockRestore()
    expect((await ctx.agent.get('/api/me')).status).toBe(401)
  })

  it('回呼時 IdP 不可用 → 502，仍未登入', async () => {
    const ctx = setup()
    await ctx.agent.get('/auth/login')
    const state = ctx.idp.pendings.at(-1)!.state
    ctx.idp.mode = 'unavailable'
    const res = await ctx.agent.get('/auth/callback').query({ state, code: 'abc' })
    expect(res.status).toBe(502)
    expect((await ctx.agent.get('/api/me')).status).toBe(401)
  })
})

describe('/api', () => {
  it('未登入 /api/me 與 /api/apps → 401', async () => {
    const { agent } = setup()
    expect((await agent.get('/api/me')).status).toBe(401)
    expect((await agent.get('/api/apps')).status).toBe(401)
  })

  it('session 過期後 /api/me → 401', async () => {
    const ctx = setup()
    await signIn(ctx)
    expect((await ctx.agent.get('/api/me')).status).toBe(200)
    ctx.clock.now += SESSION_TTL_MS
    expect((await ctx.agent.get('/api/me')).status).toBe(401)
  })

  it('/api/me 的 JSON 鍵恰為 email、name', async () => {
    const ctx = setup()
    await signIn(ctx)
    const me = await ctx.agent.get('/api/me')
    expect(Object.keys(me.body).sort()).toEqual(['email', 'name'])
  })

  it('登入後 /api/apps 回 PORTAL_APPS', async () => {
    const ctx = setup()
    await signIn(ctx)
    const res = await ctx.agent.get('/api/apps')
    expect(res.status).toBe(200)
    expect(res.body).toEqual(PORTAL_APPS)
  })

})

describe('logout', () => {
  it('POST 已登入 → 302 到 logoutUrl（不帶 id_token_hint），之後 /api/me 401，cookie 被清除', async () => {
    const ctx = setup()
    await signIn(ctx)
    const res = await ctx.agent.post('/auth/logout')
    expect(res.status).toBe(302)
    expect(res.headers.location).toContain(FAKE_LOGOUT_URL)
    expect(res.headers.location).not.toContain('id_token_hint')
    expect(res.text).toBe('')
    const cookie = (res.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('portal_sid='))!
    expect(cookie).toMatch(/portal_sid=;/)
    expect(cookie).toMatch(/Expires=Thu, 01 Jan 1970/)
    expect((await ctx.agent.get('/api/me')).status).toBe(401)
  })

  it('POST 未登入 → 仍 302 到 logoutUrl，並清掉 cookie', async () => {
    const { agent, idp } = setup()
    const res = await agent.post('/auth/logout')
    expect(res.status).toBe(302)
    expect(res.headers.location).toContain(FAKE_LOGOUT_URL)
    expect(res.text).toBe('')
    expect(idp.calls.logoutUrl).toBe(1)
    const cookie = (res.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('portal_sid='))!
    expect(cookie).toMatch(/portal_sid=;/)
  })

  it('GET /auth/logout → 404', async () => {
    const ctx = setup()
    await signIn(ctx)
    expect((await ctx.agent.get('/auth/logout')).status).toBe(404)
    expect((await ctx.agent.get('/api/me')).status).toBe(200)
  })

  it('登出時 IdP 不可用 → 502，但本地 session 已被清掉', async () => {
    const ctx = setup()
    const { cb } = await signIn(ctx)
    ctx.idp.logoutMode = 'unavailable'
    const res = await ctx.agent.post('/auth/logout')
    expect(res.status).toBe(502)
    expect(res.text).toContain('無法連線到 auth-server')
    expect(ctx.sessions.get(sidOf(cb))).toBeUndefined()
    expect((await ctx.agent.get('/api/me')).status).toBe(401)
  })
})
