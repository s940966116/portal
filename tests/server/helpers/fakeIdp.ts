import {
  IdpUnavailableError,
  LoginFailedError,
  type IdpClient,
} from '../../../server/idp.ts'
import type { Pending, SignedIn } from '../../../server/sessions.ts'

export const FAKE_AUTHORIZE_URL = 'http://idp.test/auth'
export const FAKE_LOGOUT_URL = 'http://idp.test/session/end'

export type FakeIdp = IdpClient & {
  mode: 'ok' | 'login-failed' | 'unavailable'
  logoutMode: 'ok' | 'unavailable'
  calls: { startLogin: number; finishLogin: number; logoutUrl: number }
  pendings: Pending[]
}

export function createFakeIdp(): FakeIdp {
  const idp: FakeIdp = {
    mode: 'ok',
    logoutMode: 'ok',
    calls: { startLogin: 0, finishLogin: 0, logoutUrl: 0 },
    pendings: [],
    async startLogin() {
      idp.calls.startLogin++
      if (idp.mode === 'unavailable') throw new IdpUnavailableError('down')
      const pending: Pending = {
        state: `state-${idp.calls.startLogin}`,
        nonce: `nonce-${idp.calls.startLogin}`,
        codeVerifier: `verifier-${idp.calls.startLogin}`,
      }
      idp.pendings.push(pending)
      return { url: `${FAKE_AUTHORIZE_URL}?state=${pending.state}`, pending }
    },
    async finishLogin(): Promise<SignedIn> {
      idp.calls.finishLogin++
      if (idp.mode === 'login-failed') throw new LoginFailedError('bad code')
      if (idp.mode === 'unavailable') throw new IdpUnavailableError('down')
      return { name: 'Ada <b>', email: 'ada@example.com' }
    },
    async logoutUrl() {
      idp.calls.logoutUrl++
      if (idp.logoutMode === 'unavailable') throw new IdpUnavailableError('down')
      return `${FAKE_LOGOUT_URL}?client_id=portal&post_logout_redirect_uri=http%3A%2F%2Fportal.test%2F`
    },
  }
  return idp
}
