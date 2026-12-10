import { Button } from '@/components/ui/button'
import { ThemeToggle } from '@/theme/ThemeToggle'

export function TopBar({ name }: { name?: string }) {
  return (
    <header className="border-b bg-card">
      <div className="mx-auto flex h-14 max-w-5xl items-center gap-3 px-4">
        <div className="flex items-center gap-2">
          <div
            aria-hidden="true"
            className="flex size-8 items-center justify-center rounded-lg bg-foreground text-base font-bold text-background dark:bg-primary dark:text-primary-foreground"
          >
            S
          </div>
          <span className="font-bold tracking-tight">Star Portal</span>
        </div>
        <div className="ml-auto flex items-center gap-2">
          {name && <span className="text-sm text-muted-foreground">{name}</span>}
          <ThemeToggle />
          <form method="post" action="/auth/logout">
            <Button type="submit" variant="outline">
              登出
            </Button>
          </form>
        </div>
      </div>
    </header>
  )
}
