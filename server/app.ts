import express, { type Express, type Request, type Response } from 'express'
import type { PortalApp } from './apps.ts'
import { IdpUnavailableError, type IdpClient } from './idp.ts'
import type { SessionStore } from './sessions.ts'

const SESSION_COOKIE = 'portal_sid'
const COOKIE_OPTIONS = { httpOnly: true, sameSite: 'lax', path: '/' } as const

export type PortalOptions = { idp: IdpClient; apps: PortalApp[]; sessions: SessionStore }

export function createPortal({ idp, apps, sessions }: PortalOptions): Express {
  function readSessionId(req: Request): string | undefined {
    const header = req.headers.cookie ?? ''
    for (const part of header.split(';')) {
      const [name, ...rest] = part.trim().split('=')
      if (name === SESSION_COOKIE) return rest.join('=')
    }
    return undefined
  }

  function setSessionCookie(res: Response, id: string): void {
    res.cookie(SESSION_COOKIE, id, COOKIE_OPTIONS)
  }

  function sendError(res: Response, status: number, message: string): void {
    res.status(status).type('html').send(page(`<p class="error">${escapeHtml(message)}</p><p><a href="/">回首頁</a></p>`))
  }

  function sendIdpUnavailable(res: Response): void {
    sendError(res, 502, '無法連線到 auth-server。請確認 auth-server 已經啟動。')
  }

  const app = express()
  app.disable('x-powered-by')

  app.get('/auth/login', async (req, res) => {
    let started: Awaited<ReturnType<IdpClient['startLogin']>>
    try {
      started = await idp.startLogin()
    } catch (error) {
      if (error instanceof IdpUnavailableError) return sendIdpUnavailable(res)
      throw error
    }
    sessions.destroy(readSessionId(req))
    const { id, session } = sessions.create()
    session.pending = started.pending
    setSessionCookie(res, id)
    res.redirect(302, started.url)
  })

  app.get('/auth/callback', async (req, res) => {
    const sid = readSessionId(req)
    const session = sessions.get(sid)
    const pending = session?.pending
    if (!session || !pending || req.query.state !== pending.state) {
      return sendError(res, 400, '登入狀態不符（state 不正確或已失效），請重新登入。')
    }
    session.pending = undefined

    try {
      const signedIn = await idp.finishLogin(new URL(req.originalUrl, 'http://portal.invalid'), pending)
      sessions.destroy(sid)
      const fresh = sessions.create()
      fresh.session.signedIn = signedIn
      setSessionCookie(res, fresh.id)
      res.redirect(302, '/')
    } catch (error) {
      if (error instanceof IdpUnavailableError) return sendIdpUnavailable(res)
      sendError(res, 400, '登入失敗，請重新登入。')
    }
  })

  app.post('/auth/logout', async (req, res) => {
    const sid = readSessionId(req)
    const idToken = sessions.get(sid)?.signedIn?.idToken
    sessions.destroy(sid)
    res.clearCookie(SESSION_COOKIE, { path: '/' })
    if (!idToken) {
      res.redirect(302, '/')
      return
    }
    try {
      res.status(302).location(await idp.logoutUrl(idToken)).end()
    } catch (error) {
      if (error instanceof IdpUnavailableError) return sendIdpUnavailable(res)
      throw error
    }
  })

  app.get('/api/me', (req, res) => {
    const signedIn = sessions.get(readSessionId(req))?.signedIn
    if (!signedIn) {
      res.status(401).json({ error: 'unauthenticated' })
      return
    }
    res.json({ name: signedIn.name, email: signedIn.email })
  })

  app.get('/api/apps', (req, res) => {
    if (!sessions.get(readSessionId(req))?.signedIn) {
      res.status(401).json({ error: 'unauthenticated' })
      return
    }
    res.json(apps)
  })

  return app
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function page(body: string): string {
  return `<!DOCTYPE html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<title>Portal</title>
<style>
body { font-family: system-ui, sans-serif; max-width: 720px; margin: 2rem auto; padding: 0 1rem; }
.error { color: #b00020; }
</style>
</head>
<body>
<h1>Portal</h1>
${body}
</body>
</html>`
}
