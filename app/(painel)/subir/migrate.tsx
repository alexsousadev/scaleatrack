'use client'

import { useEffect, useState } from 'react'
import { Field, Loading, Modal, money, usePanel } from '../../components/ui/ui'
import type { LaunchData } from './page'

type Winner = { id: string; name: string; accountId: string; profit: number; spend: number; sales: number }
type Options = { pages: { id: string; name: string; instagramId: string }[]; pixels: { id: string; name: string }[]; warnings: string[] }
type Result = { campaignId: string; name: string; launchId?: string; warning?: string; error?: string }

export default function Migrate({ accounts, onClose, onDone }: { accounts: LaunchData['accounts']; onClose: () => void; onDone: () => void }) {
  const { dashboardId, currency } = usePanel()
  const [winners, setWinners] = useState<Winner[] | null>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [accountId, setAccountId] = useState('')
  const [options, setOptions] = useState<Options | null>(null)
  const [pageId, setPageId] = useState('')
  const [pixelId, setPixelId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [results, setResults] = useState<Result[] | null>(null)

  useEffect(() => {
    fetch(`/api/launch/migrate?${new URLSearchParams({ dashboardId })}`).then((r) => r.json()).then((j) => {
      if (j.error) setError(j.error)
      setWinners(j.winners ?? [])
    }).catch(() => { setError('Não foi possível carregar as campanhas.'); setWinners([]) })
  }, [dashboardId])

  useEffect(() => {
    setOptions(null); setPageId(''); setPixelId('')
    if (!accountId) return
    let active = true
    fetch(`/api/launch/options?${new URLSearchParams({ dashboardId, accountId })}`).then((r) => r.json()).then((j) => {
      if (!active) return
      if (j.error) { setError(j.error); return }
      setError(''); setOptions(j); setPageId(j.pages?.[0]?.id ?? ''); setPixelId(j.pixels?.[0]?.id ?? '')
    }).catch(() => active && setError('Não foi possível ler páginas e pixels da conta.'))
    return () => { active = false }
  }, [dashboardId, accountId])

  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const destinations = accounts.filter((a) => a.usable)
  const ready = picked.size > 0 && accountId && pageId && pixelId

  const run = async () => {
    setBusy(true); setError('')
    const page = options?.pages.find((p) => p.id === pageId)
    const res = await fetch('/api/launch/migrate', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dashboardId, campaignIds: [...picked], accountId, pageId, instagramId: page?.instagramId, pixelId }),
    }).catch(() => null)
    const j = await res?.json().catch(() => null)
    setBusy(false)
    if (!res?.ok) { setError(j?.error || 'Não foi possível criar os rascunhos.'); return }
    setResults(j.results)
    onDone()
  }

  return (
    <Modal wide title="Migrar vencedoras para outra conta" onClose={onClose}
      description="Cria rascunhos na conta reserva com o melhor anúncio de cada campanha que deu lucro nos últimos 7 dias. Nada vai para a Meta até você publicar."
      footer={results
        ? <button className="btn" onClick={onClose}>Fechar</button>
        : <><button className="btn" onClick={onClose}>Cancelar</button><button className="btn btn-primary" disabled={!ready || busy} onClick={run}>{busy ? 'Criando...' : `Criar ${picked.size || ''} rascunho${picked.size === 1 ? '' : 's'}`}</button></>}>
      {error && <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 px-3 py-2 text-sm text-bad">{error}</p>}
      {results ? (
        <ul className="divide-y divide-line/60 text-sm">
          {results.map((r) => (
            <li key={r.campaignId} className="py-2">
              <p className="font-medium">{r.name}</p>
              {r.error ? <p className="text-bad">{r.error}</p> : <p className="text-good">Rascunho criado. Veja em Rascunhos e envios.</p>}
              {r.warning && <p className="text-warn">{r.warning}</p>}
            </li>
          ))}
        </ul>
      ) : !winners ? <Loading rows={3} /> : (
        <>
          {winners.length === 0 ? <p className="text-sm text-muted">Nenhuma campanha com lucro nos últimos 7 dias.</p> : (
            <ul className="divide-y divide-line/60">
              {winners.map((w) => (
                <li key={w.id}>
                  <label className="flex cursor-pointer items-center gap-3 py-2 text-sm">
                    <input type="checkbox" checked={picked.has(w.id)} onChange={() => toggle(w.id)} />
                    <span className="min-w-0 flex-1 truncate" title={w.name}>{w.name}</span>
                    <span className="shrink-0 tabular-nums text-good">{money(w.profit, currency)}</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          <Field label="Conta de destino">
            <select value={accountId} onChange={(e) => setAccountId(e.target.value)} className="field w-full">
              <option value="">Escolha a conta reserva</option>
              {destinations.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>)}
            </select>
          </Field>
          {accountId && !options && !error && <Loading rows={2} />}
          {options && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Página"><select value={pageId} onChange={(e) => setPageId(e.target.value)} className="field w-full">
                {options.pages.length === 0 && <option value="">Nenhuma página encontrada</option>}
                {options.pages.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select></Field>
              <Field label="Pixel"><select value={pixelId} onChange={(e) => setPixelId(e.target.value)} className="field w-full">
                {options.pixels.length === 0 && <option value="">Nenhum pixel encontrado</option>}
                {options.pixels.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select></Field>
            </div>
          )}
        </>
      )}
    </Modal>
  )
}
