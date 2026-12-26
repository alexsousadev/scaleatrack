'use client'

import { useEffect, useState } from 'react'
import { errMessage } from '@/lib/errors'
import Logo from '../../components/ui/logo'

/** Tela "Permitir" do OAuth do MCP. O proxy ja exigiu o login do painel antes de chegar aqui. */
export default function AuthorizePage() {
  const [query, setQuery] = useState('')
  const [client, setClient] = useState<{ name: string; host: string } | null>(null)
  const [dashboards, setDashboards] = useState<{ id: string; name: string }[]>([])
  const [dashboardId, setDashboardId] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const q = window.location.search.slice(1)
    setQuery(q)
    Promise.all([
      fetch(`/api/integrations/mcp/approve?${q}`).then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error); return j }),
      fetch('/api/dashboards').then((r) => r.json()),
    ]).then(([c, d]) => {
      setClient(c)
      const list = (d.dashboards ?? []) as { id: string; name: string }[]
      setDashboards(list)
      const saved = localStorage.getItem('rt_dashboard')
      setDashboardId(list.find((x) => x.id === saved)?.id ?? list[0]?.id ?? '')
    }).catch((e) => setError(e?.message || 'Não foi possível ler o pedido.'))
  }, [])

  async function answer(allow: boolean) {
    setBusy(true); setError('')
    try {
      const r = await fetch('/api/integrations/mcp/approve', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query, dashboardId, allow }) })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error)
      window.location.href = j.redirect
    } catch (e) {
      setError(errMessage(e) || 'Não foi possível concluir.')
      setBusy(false)
    }
  }

  return (
    <main className="grid min-h-screen place-items-center p-4">
      <section className="card w-full max-w-md space-y-5 p-6">
        <Logo />
        {!client && !error && <p className="text-sm text-muted">Carregando pedido…</p>}
        {client && (
          <>
            <div className="space-y-2">
              <h1 className="text-lg font-semibold">Permitir que o {client.name} acesse o ScaleTrack?</h1>
              <p className="text-sm text-muted">Pedido vindo de <span className="font-mono text-fg">{client.host}</span>.</p>
            </div>
            <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted">
              <li>Ler ofertas, funil, campanhas, resumo financeiro e pedidos.</li>
              <li>Sem dados pessoais dos compradores (nome, e-mail, telefone).</li>
              <li>Só leitura: não pausa campanha nem muda nada no painel.</li>
            </ul>
            {dashboards.length > 1 && (
              <label className="block text-sm">
                <span className="mb-2 block text-muted">Painel</span>
                <select value={dashboardId} onChange={(e) => setDashboardId(e.target.value)} className="field w-full">
                  {dashboards.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </label>
            )}
            <p className="text-xs text-muted">Você pode desconectar quando quiser em Conectar IA.</p>
          </>
        )}
        {error && <p role="alert" className="text-sm text-bad">{error}</p>}
        {client && (
          <div className="flex justify-end gap-2">
            <button onClick={() => answer(false)} disabled={busy} className="btn">Recusar</button>
            <button onClick={() => answer(true)} disabled={busy || !dashboardId} className="btn btn-primary">{busy ? 'Conectando…' : 'Permitir'}</button>
          </div>
        )}
      </section>
    </main>
  )
}
