'use client'

import { useEffect, useState } from 'react'
import { isPrivate } from './private-mode'
import { CopyBox, Field, Modal, usePanel } from '../ui/ui'

const DAYS: [number, string][] = [[1, '1 dia'], [7, '7 dias'], [30, '30 dias']]
const KIND: Record<string, string> = { dre: 'Fechamento', offer: 'Oferta' }
const when = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })

/** Gera link somente-leitura (so o hash do token fica guardado) e lista/revoga os existentes. */
export default function ShareModal({ kind, month: initial, offerId, onClose }: { kind: 'dre' | 'offer'; month: string; offerId?: string; onClose: () => void }) {
  const { dashboardId } = usePanel()
  const [month, setMonth] = useState(initial)
  const [days, setDays] = useState(7)
  const [hideName, setHideName] = useState(() => isPrivate())
  const [url, setUrl] = useState('')
  const [links, setLinks] = useState<any[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const load = () => fetch(`/api/share?dashboardId=${dashboardId}`).then((r) => r.json()).then((j) => setLinks(j.links ?? [])).catch(() => {})
  useEffect(() => { if (dashboardId) void load() }, [dashboardId])

  async function create() {
    setBusy(true); setError(''); setUrl('')
    const res = await fetch(`/api/share?dashboardId=${dashboardId}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, month, offerId, days, hideName }) }).catch(() => null)
    const j = await res?.json().catch(() => ({}))
    setBusy(false)
    if (!res?.ok) return setError(j?.error || 'Não foi possível gerar o link.')
    setUrl(j.url); void load()
  }

  async function revoke(id: string) {
    await fetch(`/api/share?dashboardId=${dashboardId}`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) })
    void load()
  }

  return (
    <Modal title="Compartilhar somente leitura" description="Quem tem o link vê só os números, sem dados de clientes. Você pode revogar quando quiser." onClose={onClose} wide>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Mês"><input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="field w-full" /></Field>
        <Field label="Validade">
          <select value={days} onChange={(e) => setDays(Number(e.target.value))} className="field w-full">{DAYS.map(([d, l]) => <option key={d} value={d}>{l}</option>)}</select>
        </Field>
      </div>
      {kind === 'offer' && (
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={hideName} onChange={(e) => setHideName(e.target.checked)} /> Ocultar o nome da oferta</label>
      )}
      {error && <p role="alert" className="text-sm text-bad">{error}</p>}
      {url && <div className="space-y-2"><CopyBox text={url} /><p className="text-xs text-muted">Copie agora: por segurança o link não é mostrado de novo.</p></div>}
      <button onClick={create} disabled={busy || !month} className="btn btn-primary">Gerar link</button>

      {links.length > 0 && (
        <ul className="divide-y divide-line/60 border-t border-line text-sm">
          {links.map((l) => {
            const off = l.revoked || l.expired
            return (
              <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                <span className="min-w-0 flex-1 truncate">{KIND[l.kind] ?? l.kind} · {l.month}{l.offerName ? ` · ${l.offerName}` : ''}</span>
                <span className="text-xs text-muted">{l.revoked ? 'Revogado' : l.expired ? 'Expirado' : `até ${when(l.expiresAt)}`} · {l.views} acessos</span>
                {!off && <button onClick={() => revoke(l.id)} className="btn btn-danger">Revogar</button>}
              </li>
            )
          })}
        </ul>
      )}
    </Modal>
  )
}
