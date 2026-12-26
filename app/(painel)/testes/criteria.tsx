'use client'

import { useEffect, useState } from 'react'
import { Field } from '../../components/ui/ui'

type Criteria = { matureDays: number; pauseBelow: number; scaleAbove: number; cpvShare: number; checkoutShare: number }
type Draft = Record<keyof Criteria, string>

const txt = (v: number) => String(v).replace('.', ',')
const pc = (v: number) => txt(Math.round(v * 1000) / 10)
const toDraft = (c: Criteria): Draft => ({ matureDays: String(c.matureDays), pauseBelow: txt(c.pauseBelow), scaleAbove: txt(c.scaleAbove), cpvShare: pc(c.cpvShare), checkoutShare: pc(c.checkoutShare) })
const n = (s: string) => Number(s.replace(',', '.'))

/** Painel recolhivel com os criterios do veredito. Salvou, a pagina recarrega os testes. */
export default function Criteria({ dashboardId, onSaved }: { dashboardId: string; onSaved: () => void }) {
  const [open, setOpen] = useState(false)
  const [base, setBase] = useState<Criteria | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ bad?: boolean; text: string } | null>(null)

  useEffect(() => {
    if (!dashboardId) return
    let active = true
    fetch(`/api/testes/settings?dashboardId=${dashboardId}`).then((r) => r.json()).then((j) => { if (active && j.base) { setBase(j.base); setDraft(toDraft(j.base)) } }).catch(() => {})
    return () => { active = false }
  }, [dashboardId])

  async function save() {
    if (!draft) return
    setBusy(true); setMsg(null)
    const body = { base: { matureDays: n(draft.matureDays), pauseBelow: n(draft.pauseBelow), scaleAbove: n(draft.scaleAbove), cpvShare: n(draft.cpvShare) / 100, checkoutShare: n(draft.checkoutShare) / 100 } }
    const r = await fetch(`/api/testes/settings?dashboardId=${dashboardId}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
    const j = await r?.json().catch(() => null)
    setBusy(false)
    if (!r?.ok || !j?.base) return setMsg({ bad: true, text: j?.error || 'Não foi possível salvar.' })
    setBase(j.base); setDraft(toDraft(j.base)); setMsg({ text: 'Critérios salvos.' }); onSaved()
  }

  const set = (k: keyof Criteria) => (e: React.ChangeEvent<HTMLInputElement>) => setDraft((d) => (d ? { ...d, [k]: e.target.value } : d))
  const field = (k: keyof Criteria, label: string, hint?: string) => (
    <Field label={label} hint={hint}><input inputMode="decimal" value={draft?.[k] ?? ''} onChange={set(k)} className="field w-full" /></Field>
  )

  return (
    <div className="card px-4 py-3 md:px-5">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full flex-wrap items-baseline gap-x-3 text-left">
        <span className="font-medium">Critérios {open ? '▾' : '▸'}</span>
        {base && (
          <span className="text-sm text-muted">
            {base.matureDays} dias de maturação · sem venda ou ROAS &lt; {txt(base.pauseBelow)} pausa · {txt(base.pauseBelow)} a {txt(base.scaleAbove)} observa · acima de {txt(base.scaleAbove)} escala se vendeu em 2+ conjuntos, com CPV ≤ {pc(base.cpvShare)}% e checkout ≤ {pc(base.checkoutShare)}% do ticket médio da oferta (30 dias).
          </span>
        )}
      </button>
      {open && draft && (
        <div className="mt-3 space-y-3">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            {field('matureDays', 'Dias de maturação')}
            {field('pauseBelow', 'Pausar se ROAS abaixo de')}
            {field('scaleAbove', 'Escalar se ROAS acima de')}
            {field('cpvShare', 'CPV máx. (% do ticket)')}
            {field('checkoutShare', 'Checkout máx. (% do ticket)')}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={save} disabled={busy} className="btn">{busy ? 'Salvando…' : 'Salvar critérios'}</button>
            <button type="button" onClick={() => base && setDraft(toDraft(base))} className="btn">Desfazer</button>
            {msg && <span role="status" className={`text-sm ${msg.bad ? 'text-bad' : 'text-good'}`}>{msg.text}</span>}
          </div>
        </div>
      )}
    </div>
  )
}
