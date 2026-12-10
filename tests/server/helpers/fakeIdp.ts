import {
  IdpUnavailableError,
  LoginFailedError,
  type IdpClient,
} from '../../../server/idp.ts'
import type { Pending, SignedIn } from '../../../server/sessions.ts'

export const FAKE_ID_TOKEN = 'fake.id.token-SECRET'
export const FAKE_AUTHORIZE_URL = 'http://idp.test/auth'
export const FAKE_LOGOUT_URL = 'http://idp.test/session/end'

export type FakeIdp = IdpClient & {
  mode: 'ok' | 'login-failed' | 'unavailable'
  logoutMode: 'ok' | 'unavailable'
  calls: { startLogin: number; finishLogin: number; logoutUrl: number }
  lastLogoutHint?: string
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
      return { idToken: FAKE_ID_TOKEN, name: 'Ada <b>', email: 'ada@example.com' }
    },
    async logoutUrl(idToken: string) {
      idp.calls.logoutUrl++
      idp.lastLogoutHint = idToken
      if (idp.logoutMode === 'unavailable') throw new IdpUnavailableError('down')
      return `${FAKE_LOGOUT_URL}?id_token_hint=${idToken}`
    },
  }
  return idp
}
