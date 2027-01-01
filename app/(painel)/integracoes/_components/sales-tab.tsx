import { useEffect, useState } from 'react'
import { Loading } from '../../../components/ui/ui'
import { SALES_PLATFORMS, type HookEvent, type Connection } from './sales-data'
import { PlatformCard } from './platform-card'

export function SalesTab({ dashboardId }: { dashboardId: string }) {
  const [connections, setConnections] = useState<Connection[] | null>(null)
  const [events, setEvents] = useState<HookEvent[]>([])
  const [open, setOpen] = useState('')
  const [error, setError] = useState('')

  const load = async () => {
    try {
      const [t, w] = await Promise.all(['api-tokens', 'webhooks'].map(async (path) => {
        const res = await fetch(`/api/integrations/${path}?dashboardId=${dashboardId}`)
        if (!res.ok) throw new Error()
        return res.json()
      }))
      setEvents(w.events || [])
      setConnections([
        ...(t.tokens || []).map((x: any) => ({ id: x.id, kind: 'token', name: x.name, platform: x.platform, currency: x.currency || 'BRL', urls: [{ title: 'URL do webhook', url: x.url }], lastUsed: x.last_used_at })),
        ...(w.webhooks || []).map((x: any) => ({ id: x.id, kind: 'webhook', name: x.name, platform: x.platform, currency: x.currency || 'BRL', urls: x.integrationUrls || [] })),
      ])
      setError('')
    } catch {
      setConnections((c) => c ?? [])
      setError('Não foi possível carregar as integrações. Recarregue a página.')
    }
  }
  useEffect(() => { load() }, [dashboardId])

  if (!connections) return <Loading rows={4} />
  return (
    <div className="space-y-4">
      {error && <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 px-4 py-3 text-sm text-bad">{error}</p>}
      <div className="grid grid-cols-1 items-start gap-3 md:gap-4 lg:grid-cols-2">
        {SALES_PLATFORMS.map((p) => (
          <PlatformCard key={p.id} platform={p} dashboardId={dashboardId} reload={load}
            connections={connections.filter((c) => c.platform === p.id)} events={events.filter((e) => e.platform === p.id)}
            open={open === p.id} onToggle={() => setOpen(open === p.id ? '' : p.id)} />
        ))}
      </div>
      <p className="text-xs text-muted">Cotações: Banco Central Europeu e <a href="https://www.exchangerate-api.com" target="_blank" rel="noreferrer" className="underline">Exchange Rate API</a>.</p>
    </div>
  )
}
