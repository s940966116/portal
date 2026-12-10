import { describe, expect, it } from 'vitest'
import { SESSION_TTL_MS, SessionStore } from '../../server/sessions.ts'

const TTL = 1000

function makeStore() {
  const clock = { now: 10_000 }
  const store = new SessionStore({ ttlMs: TTL, now: () => clock.now })
  return { store, clock }
}

describe('SessionStore', () => {
  it('get 回傳 create 建立的 session', () => {
    const { store } = makeStore()
    const { id, session } = store.create()
    expect(store.get(id)).toBe(session)
  })

  it('id 至少 32 字元且彼此不同', () => {
    const { store } = makeStore()
    const ids = Array.from({ length: 50 }, () => store.create().id)
    for (const id of ids) expect(id.length).toBeGreaterThanOrEqual(32)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('到期後 get 回 undefined 且項目被移除', () => {
    const { store, clock } = makeStore()
    const { id } = store.create()
    clock.now += TTL
    expect(store.get(id)).toBeUndefined()
    expect(store.sweep()).toBe(0)
  })

  it('期限是絕對的：到期前讀取不會延長壽命', () => {
    const { store, clock } = makeStore()
    const { id } = store.create()
    clock.now += TTL - 1
    expect(store.get(id)).toBeDefined()
    clock.now += 2
    expect(store.get(id)).toBeUndefined()
  })

  it('destroy 後 get 回 undefined，get(undefined) 回 undefined', () => {
    const { store } = makeStore()
    const { id } = store.create()
    store.destroy(id)
    store.destroy(undefined)
    expect(store.get(id)).toBeUndefined()
    expect(store.get(undefined)).toBeUndefined()
  })

  it('sweep 移除過期項目並回傳移除數量', () => {
    const { store, clock } = makeStore()
    const old1 = store.create().id
    const old2 = store.create().id
    clock.now += TTL / 2
    const fresh = store.create().id
    clock.now += TTL / 2
    expect(store.sweep()).toBe(2)
    expect(store.get(old1)).toBeUndefined()
    expect(store.get(old2)).toBeUndefined()
    expect(store.get(fresh)).toBeDefined()
  })

  it('SESSION_TTL_MS 為 8 小時', () => {
    expect(SESSION_TTL_MS).toBe(8 * 60 * 60 * 1000)
  })
})
