import type { PortalApp } from '@/api/portal'
import { buttonVariants } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { cn } from '@/lib/utils'

export function AppCard({ app }: { app: PortalApp }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{app.name}</CardTitle>
        <CardDescription>{app.description}</CardDescription>
      </CardHeader>
      <CardContent />
      <CardFooter>
        <a href={app.url} className={cn(buttonVariants())}>
          開啟
        </a>
      </CardFooter>
    </Card>
  )
}
