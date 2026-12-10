import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

export function PlaceholderCard() {
  return (
    <Card className="border border-dashed bg-transparent opacity-70 ring-0">
      <CardHeader>
        <CardTitle>即將推出</CardTitle>
        <CardDescription>更多 app 敬請期待</CardDescription>
      </CardHeader>
    </Card>
  )
}
