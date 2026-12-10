import { describe, expect, it } from 'vitest'
import { PORTAL_APPS } from '../../server/apps.ts'

describe('PORTAL_APPS', () => {
  it('id 不重複', () => {
    const ids = PORTAL_APPS.map((app) => app.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('url 都是絕對的 http(s) 網址', () => {
    for (const app of PORTAL_APPS) {
      expect(['http:', 'https:']).toContain(new URL(app.url).protocol)
    }
  })
})
