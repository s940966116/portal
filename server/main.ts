import { PORTAL_APPS } from './apps.ts'
import { createPortal } from './app.ts'
import { createOidcIdpClient } from './idp.ts'
import { SESSION_TTL_MS, SessionStore } from './sessions.ts'

const SWEEP_INTERVAL_MS = 10 * 60 * 1000

const issuer = process.env.ISSUER
const clientSecret = process.env.PORTAL_CLIENT_SECRET
const missing = [
  ...(issuer ? [] : ['ISSUER']),
  ...(clientSecret ? [] : ['PORTAL_CLIENT_SECRET']),
]
if (!issuer || !clientSecret) {
  console.error(`Missing required environment variable(s): ${missing.join(', ')} (see .env.example)`)
  process.exit(1)
}

const port = Number(process.env.PORT ?? 4001)
const origin = process.env.PORTAL_ORIGIN ?? 'http://localhost:5174'

const sessions = new SessionStore({ ttlMs: SESSION_TTL_MS })
const idp = createOidcIdpClient({
  issuer,
  clientId: 'portal',
  clientSecret,
  redirectUri: `${origin}/auth/callback`,
  postLogoutRedirectUri: `${origin}/`,
})

setInterval(() => sessions.sweep(), SWEEP_INTERVAL_MS).unref()

createPortal({ idp, apps: PORTAL_APPS, sessions }).listen(port, () => {
  console.log(`portal backend listening on port ${port} (issuer ${issuer})`)
})
