import { randomBytes } from 'node:crypto'

export type Pending = { state: string; nonce: string; codeVerifier: string }
export type SignedIn = { idToken: string; name: string; email: string }
export type Session = { pending?: Pending; signedIn?: SignedIn }

export const SESSION_TTL_MS = 8 * 60 * 60 * 1000

type Entry = { session: Session; expiresAt: number }

export class SessionStore {
  private readonly entries = new Map<string, Entry>()
  private readonly ttlMs: number
  private readonly now: () => number

  constructor(opts: { ttlMs: number; now?: () => number }) {
    this.ttlMs = opts.ttlMs
    this.now = opts.now ?? Date.now
  }

  create(): { id: string; session: Session } {
    const id = randomBytes(32).toString('base64url')
    const session: Session = {}
    this.entries.set(id, { session, expiresAt: this.now() + this.ttlMs })
    return { id, session }
  }

  get(id: string | undefined): Session | undefined {
    if (id === undefined) return undefined
    const entry = this.entries.get(id)
    if (!entry) return undefined
    if (this.now() >= entry.expiresAt) {
      this.entries.delete(id)
      return undefined
    }
    return entry.session
  }

  destroy(id: string | undefined): void {
    if (id !== undefined) this.entries.delete(id)
  }

  sweep(): number {
    const now = this.now()
    let removed = 0
    for (const [id, entry] of this.entries) {
      if (now >= entry.expiresAt) {
        this.entries.delete(id)
        removed++
      }
    }
    return removed
  }
}
