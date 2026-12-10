import type { PortalApp } from '../../server/apps'

export type { PortalApp }

export type Me = { name: string; email: string }

export class UnauthorizedError extends Error {
  constructor() {
    super('Unauthorized')
    this.name = 'UnauthorizedError'
  }
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url)
  if (res.status === 401) throw new UnauthorizedError()
  if (!res.ok) throw new Error(`Request failed: ${res.status}`)
  return (await res.json()) as T
}

export function fetchMe(): Promise<Me> {
  return getJson<Me>('/api/me')
}

export function fetchApps(): Promise<PortalApp[]> {
  return getJson<PortalApp[]>('/api/apps')
}
