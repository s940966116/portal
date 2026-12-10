import { createHash, createSign, generateKeyPairSync } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { IdpUnavailableError, LoginFailedError, createOidcIdpClient } from '../../server/idp.ts'

const REDIRECT_URI = 'http://localhost:5174/auth/callback'

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url')
}

let server: Server | undefined

afterEach(async () => {
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()))
  server = undefined
})

async function startStubIdp(nonce: string) {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' }
  const tokenBodies: URLSearchParams[] = []
  const tokenAuth: (string | undefined)[] = []
  let expectedChallenge: string | undefined
  let issuer = ''

  function idToken(): string {
    const now = Math.floor(Date.now() / 1000)
    const header = b64url(JSON.stringify({ alg: 'RS256', kid: 'k1', typ: 'JWT' }))
    const payload = b64url(
      JSON.stringify({ iss: issuer, aud: 'portal', sub: 'user-1', nonce, iat: now, exp: now + 300 }),
    )
    const signature = createSign('RSA-SHA256').update(`${header}.${payload}`).sign(privateKey)
    return `${header}.${payload}.${b64url(signature)}`
  }

  server = createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => {
      const send = (body: unknown) => {
        res.setHeader('content-type', 'application/json')
        res.end(JSON.stringify(body))
      }
      if (req.url === '/.well-known/openid-configuration') {
        send({
          issuer,
          authorization_endpoint: `${issuer}/auth`,
          token_endpoint: `${issuer}/token`,
          userinfo_endpoint: `${issuer}/me`,
          jwks_uri: `${issuer}/jwks`,
          end_session_endpoint: `${issuer}/session/end`,
          id_token_signing_alg_values_supported: ['RS256'],
        })
      } else if (req.url === '/jwks') {
        send({ keys: [jwk] })
      } else if (req.url === '/token') {
        const body = new URLSearchParams(Buffer.concat(chunks).toString())
        tokenBodies.push(body)
        tokenAuth.push(req.headers.authorization)
        const verifier = body.get('code_verifier') ?? ''
        const challenge = createHash('sha256').update(verifier).digest('base64url')
        if (req.headers.authorization !== `Basic ${Buffer.from('portal:secret').toString('base64')}` ||
          challenge !== expectedChallenge) {
          res.statusCode = 400
          send({ error: 'invalid_grant' })
          return
        }
        send({ access_token: 'at', token_type: 'Bearer', id_token: idToken(), expires_in: 300 })
      } else if (req.url === '/me') {
        send({ sub: 'user-1', name: 'Ada', email: 'ada@example.com' })
      } else {
        res.statusCode = 404
        res.end()
      }
    })
  })
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve))
  issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return {
    issuer,
    tokenBodies,
    tokenAuth,
    expectChallenge(challenge: string) {
      expectedChallenge = challenge
    },
    close: () => new Promise<void>((resolve) => server!.close(() => resolve())),
  }
}

describe('createOidcIdpClient', () => {
  it('換 token 時送出設定的 redirect_uri，並只回傳 { name, email }', async () => {
    const nonce = 'nonce-1'
    const stub = await startStubIdp(nonce)
    const idp = createOidcIdpClient({
      issuer: stub.issuer,
      clientId: 'portal',
      clientSecret: 'secret',
      redirectUri: REDIRECT_URI,
      postLogoutRedirectUri: 'http://localhost:5174/',
    })
    const pending = { state: 'state-1', nonce, codeVerifier: 'v'.repeat(43) }
    stub.expectChallenge(createHash('sha256').update(pending.codeVerifier).digest('base64url'))

    const result = await idp.finishLogin(
      new URL('http://portal.invalid/auth/callback?code=abc&state=state-1&iss=' + encodeURIComponent(stub.issuer)),
      pending,
    )

    expect(stub.tokenBodies).toHaveLength(1)
    expect(stub.tokenBodies[0].get('redirect_uri')).toBe(REDIRECT_URI)
    expect(stub.tokenBodies[0].get('code')).toBe('abc')
    expect(stub.tokenAuth[0]).toMatch(/^Basic /)
    expect(result).toEqual({ name: 'Ada', email: 'ada@example.com' })
  })

  it('登出網址含 client_id 與 post_logout_redirect_uri，不含 id_token_hint', async () => {
    const stub = await startStubIdp('n')
    const idp = createOidcIdpClient({
      issuer: stub.issuer,
      clientId: 'portal',
      clientSecret: 'secret',
      redirectUri: REDIRECT_URI,
      postLogoutRedirectUri: 'http://localhost:5174/',
    })

    const url = new URL(await idp.logoutUrl())

    expect(url.searchParams.get('client_id')).toBe('portal')
    expect(url.searchParams.get('post_logout_redirect_uri')).toBe('http://localhost:5174/')
    expect(url.searchParams.has('id_token_hint')).toBe(false)
  })

  it('startLogin 的授權網址帶 PKCE S256、scope、redirect_uri，state/nonce 與 pending 一致', async () => {
    const stub = await startStubIdp('n')
    const idp = createOidcIdpClient({
      issuer: stub.issuer,
      clientId: 'portal',
      clientSecret: 'secret',
      redirectUri: REDIRECT_URI,
      postLogoutRedirectUri: 'http://localhost:5174/',
    })

    const { url, pending } = await idp.startLogin()

    const params = new URL(url).searchParams
    expect(url.startsWith(`${stub.issuer}/auth?`)).toBe(true)
    expect(params.get('response_type')).toBe('code')
    expect(params.get('client_id')).toBe('portal')
    expect(params.get('scope')).toBe('openid email profile')
    expect(params.get('redirect_uri')).toBe(REDIRECT_URI)
    expect(params.get('code_challenge_method')).toBe('S256')
    expect(params.get('code_challenge')).toBe(createHash('sha256').update(pending.codeVerifier).digest('base64url'))
    expect(params.get('state')).toBe(pending.state)
    expect(params.get('nonce')).toBe(pending.nonce)
  })

  it('換 token 時連不上 IdP → IdpUnavailableError', async () => {
    const stub = await startStubIdp('n')
    const idp = createOidcIdpClient({
      issuer: stub.issuer,
      clientId: 'portal',
      clientSecret: 'secret',
      redirectUri: REDIRECT_URI,
      postLogoutRedirectUri: 'http://localhost:5174/',
    })
    await idp.logoutUrl()
    await stub.close()

    await expect(
      idp.finishLogin(new URL('http://portal.invalid/auth/callback?code=abc&state=s'), {
        state: 's',
        nonce: 'n',
        codeVerifier: 'v'.repeat(43),
      }),
    ).rejects.toBeInstanceOf(IdpUnavailableError)
  })

  it('IdP 拒絕授權碼 → LoginFailedError', async () => {
    const stub = await startStubIdp('n')
    const idp = createOidcIdpClient({
      issuer: stub.issuer,
      clientId: 'portal',
      clientSecret: 'secret',
      redirectUri: REDIRECT_URI,
      postLogoutRedirectUri: 'http://localhost:5174/',
    })
    stub.expectChallenge('something-else')

    await expect(
      idp.finishLogin(new URL('http://portal.invalid/auth/callback?code=abc&state=s'), {
        state: 's',
        nonce: 'n',
        codeVerifier: 'v'.repeat(43),
      }),
    ).rejects.toBeInstanceOf(LoginFailedError)
  })
})
