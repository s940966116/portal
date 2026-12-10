export type PortalApp = { id: string; name: string; description: string; url: string }

export const PORTAL_APPS: PortalApp[] = [
  {
    id: 'dev-client',
    name: 'Dev Client',
    description: '測試用 app，用來示範 SSO',
    url: 'http://localhost:4000/login',
  },
]
