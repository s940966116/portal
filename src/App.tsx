import { useEffect, useState } from 'react'
import { fetchApps, fetchMe, UnauthorizedError, type Me, type PortalApp } from '@/api/portal'
import { AppCard } from '@/components/AppCard'
import { PlaceholderCard } from '@/components/PlaceholderCard'
import { TopBar } from '@/components/TopBar'
import { redirectTo } from '@/lib/browser'

type State =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; me: Me; apps: PortalApp[] }

export default function App() {
  const [state, setState] = useState<State>({ status: 'loading' })

  useEffect(() => {
    let active = true
    Promise.all([fetchMe(), fetchApps()]).then(
      ([me, apps]) => {
        if (active) setState({ status: 'ready', me, apps })
      },
      (error: unknown) => {
        if (!active) return
        if (error instanceof UnauthorizedError) redirectTo('/auth/login')
        else setState({ status: 'error' })
      },
    )
    return () => {
      active = false
    }
  }, [])

  return (
    <div className="min-h-svh">
      <TopBar name={state.status === 'ready' ? state.me.name : undefined} />
      <main className="mx-auto max-w-5xl px-4 py-8">
        {state.status === 'error' && (
          <p role="alert" className="text-sm text-destructive">
            無法載入，請稍後再試
          </p>
        )}
        {state.status === 'ready' && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {state.apps.map((app) => (
              <AppCard key={app.id} app={app} />
            ))}
            <PlaceholderCard />
          </div>
        )}
      </main>
    </div>
  )
}
