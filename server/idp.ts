import * as oidc from 'openid-client'
import type { Pending, SignedIn } from './sessions.ts'

export class IdpUnavailableError extends Error {}
export class LoginFailedError extends Error {}

export interface IdpClient {
  startLogin(): Promise<{ url: string; pending: Pending }>
  finishLogin(callbackUrl: URL, pending: Pending): Promise<SignedIn>
  logoutUrl(): Promise<string>
}

export type OidcIdpOptions = {
  issuer: string
  clientId: string
  clientSecret: string
  redirectUri: string
  postLogoutRedirectUri: string
}

const SCOPE = 'openid email profile'
const NETWORK_ERROR_CODES = new Set(['ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'EAI_AGAIN', 'ETIMEDOUT', 'EHOSTUNREACH', 'UND_ERR_CONNECT_TIMEOUT'])

function isNetworkFailure(error: unknown): boolean {
  for (let current = error, depth = 0; current && depth < 5; depth++) {
    if (current instanceof TypeError) return true
    const code = (current as { code?: unknown }).code
    if (typeof code === 'string' && NETWORK_ERROR_CODES.has(code)) return true
    current = (current as { cause?: unknown }).cause
  }
  return false
}

export function createOidcIdpClient(opts: OidcIdpOptions): IdpClient {
  let configuration: Promise<oidc.Configuration> | undefined

  function getConfiguration(): Promise<oidc.Configuration> {
    configuration ??= oidc
      .discovery(new URL(opts.issuer), opts.clientId, undefined, oidc.ClientSecretBasic(opts.clientSecret), {
        execute: [oidc.allowInsecureRequests],
      })
      .catch((error: unknown) => {
        configuration = undefined
        throw new IdpUnavailableError('discovery failed', { cause: error })
      })
    return configuration
  }

  return {
    async startLogin() {
      const config = await getConfiguration()
      const pending: Pending = {
        state: oidc.randomState(),
        nonce: oidc.randomNonce(),
        codeVerifier: oidc.randomPKCECodeVerifier(),
      }
      const url = oidc.buildAuthorizationUrl(config, {
        redirect_uri: opts.redirectUri,
        scope: SCOPE,
        state: pending.state,
        nonce: pending.nonce,
        code_challenge: await oidc.calculatePKCECodeChallenge(pending.codeVerifier),
        code_challenge_method: 'S256',
      })
      return { url: url.href, pending }
    },

    async finishLogin(callbackUrl, pending) {
      const config = await getConfiguration()
      const currentUrl = new URL(opts.redirectUri)
      currentUrl.search = callbackUrl.search
      try {
        const tokens = await oidc.authorizationCodeGrant(config, currentUrl, {
          pkceCodeVerifier: pending.codeVerifier,
          expectedState: pending.state,
          expectedNonce: pending.nonce,
          idTokenExpected: true,
        })
        const claims = tokens.claims()
        if (!tokens.id_token || !claims) throw new Error('Token response has no ID token')
        const userInfo = await oidc.fetchUserInfo(config, tokens.access_token, claims.sub)
        const email = typeof userInfo.email === 'string' ? userInfo.email : ''
        const name = typeof userInfo.name === 'string' && userInfo.name ? userInfo.name : email
        return { name, email }
      } catch (error) {
        if (isNetworkFailure(error)) throw new IdpUnavailableError('token exchange failed', { cause: error })
        throw new LoginFailedError(error instanceof Error ? error.message : 'unknown error', { cause: error })
      }
    },

    async logoutUrl() {
      const config = await getConfiguration()
      return oidc.buildEndSessionUrl(config, {
        client_id: opts.clientId,
        post_logout_redirect_uri: opts.postLogoutRedirectUri,
      }).href
    },
  }
}
