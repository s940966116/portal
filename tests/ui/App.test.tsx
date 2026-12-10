import { render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '@/App'

const redirectTo = vi.hoisted(() => vi.fn())
vi.mock('@/lib/browser', () => ({ redirectTo }))

const apps = [
  {
    id: 'dev-client',
    name: 'Dev Client',
    description: '測試用 app，用來示範 SSO',
    url: 'http://localhost:4000/login',
  },
]

function json(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status }))
}

function stubFetch(meStatus = 200) {
  vi.stubGlobal(
    'fetch',
    vi.fn((input: string) =>
      input === '/api/me'
        ? json({ name: 'Demo', email: 'demo@example.com' }, meStatus)
        : json(apps),
    ),
  )
}

describe('App', () => {
  beforeEach(() => {
    redirectTo.mockReset()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('/api/me 回 401 時導向登入', async () => {
    stubFetch(401)
    render(<App />)
    await waitFor(() => expect(redirectTo).toHaveBeenCalledWith('/auth/login'))
  })

  it('登入後顯示使用者名稱與 Dev Client 卡片', async () => {
    stubFetch()
    render(<App />)
    expect(await screen.findByText('Demo')).toBeInTheDocument()
    expect(screen.getByText('Dev Client')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /開啟/ })).toHaveAttribute(
      'href',
      'http://localhost:4000/login',
    )
  })

  it('顯示沒有連結的「即將推出」佔位卡片', async () => {
    stubFetch()
    render(<App />)
    const placeholder = (await screen.findByText('即將推出')).closest('[data-slot="card"]')!
    expect(placeholder.querySelector('a')).toBeNull()
  })

  it('登出是 POST /auth/logout 的表單', async () => {
    stubFetch()
    render(<App />)
    const button = await screen.findByRole('button', { name: '登出' })
    const form = button.closest('form')!
    expect(form).toHaveAttribute('action', '/auth/logout')
    expect(form.method).toBe('post')
  })

  it('/api/me 回 500 時顯示錯誤且不導向', async () => {
    stubFetch(500)
    render(<App />)
    expect(await screen.findByText('無法載入，請稍後再試')).toBeInTheDocument()
    expect(redirectTo).not.toHaveBeenCalled()
  })

  it('載入中不顯示卡片也不導向', () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})))
    render(<App />)
    expect(screen.queryByText('Dev Client')).toBeNull()
    expect(screen.queryByText('即將推出')).toBeNull()
    expect(redirectTo).not.toHaveBeenCalled()
  })
})
