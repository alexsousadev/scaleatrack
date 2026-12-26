'use client'

import { useEffect, useState } from 'react'
import { Field, Modal, money, usePanel } from '../../components/ui/ui'

type Data = { cap: { total: number; accounts: Record<string, number> }; active: number; currency: string; accounts: { id: string; name: string; currency: string; active: number }[] }
const toText = (cents: number) => (cents ? (cents / 100).toFixed(2).replace('.', ',') : '')
const toCents = (t: string) => { const v = t.trim(); const n = v ? Number(v.includes(',') ? v.replace(/\./g, '').replace(',', '.') : v) : 0; return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0 }

/** Teto da soma dos orcamentos diarios no ar, da operacao e (opcional) de cada conta. */
export default function BudgetCap({ onClose }: { onClose: () => void }) {
  const { dashboardId } = usePanel()
  const [data, setData] = useState<Data | null>(null)
  const [total, setTotal] = useState('')
  const [accounts, setAccounts] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    fetch(`/api/rules/cap?dashboardId=${dashboardId}`).then(async (r) => {
      const j: Data = await r.json()
      if (!r.ok) throw new Error()
      setData(j); setTotal(toText(j.cap.total)); setAccounts(Object.fromEntries(Object.entries(j.cap.accounts).map(([k, v]) => [k, toText(v)])))
    }).catch(() => setError('Não foi possível carregar o teto.'))
  }, [dashboardId])

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setError('')
    const cap = { total: toCents(total), accounts: Object.fromEntries(Object.entries(accounts).map(([k, v]) => [k, toCents(v)])) }
    const res = await fetch('/api/rules/cap', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dashboardId, cap }) }).catch(() => null)
    setBusy(false)
    if (!res?.ok) return setError('Não foi possível salvar. Tente novamente.')
    onClose()
  }

  return (
    <Modal title="Teto diário de verba" onClose={onClose} description="Aumentos de orçamento (regras, edição rápida e sugestões da IA) não passam deste teto. Vazio: sem teto."
           footer={<><button type="button" onClick={onClose} className="btn">Cancelar</button><button form="cap-form" disabled={busy || !data} className="btn btn-primary">{busy ? 'Salvando...' : 'Salvar teto'}</button></>}>
      <form id="cap-form" onSubmit={save} className="space-y-4">
        {data && <>
          <p className="text-sm text-muted">No ar agora: <span className="text-fg">{money(data.active, data.currency)}</span> por dia.</p>
          <Field label={`Teto da operação (${data.currency})`}><input inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} placeholder="Sem teto" className="field w-full" /></Field>
          {data.accounts.map((a) => (
            <Field key={a.id} label={`${a.name} (${a.currency}), opcional`} hint={`No ar: ${money(a.active, a.currency)} por dia.`}>
              <input inputMode="decimal" value={accounts[a.id] ?? ''} onChange={(e) => setAccounts({ ...accounts, [a.id]: e.target.value })} placeholder="Sem teto" className="field w-full" />
            </Field>
          ))}
        </>}
        {error && <p role="alert" className="text-sm text-bad">{error}</p>}
      </form>
    </Modal>
  )
}
