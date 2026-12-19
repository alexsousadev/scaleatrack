'use client'

import { createContext, useContext, useEffect, useRef, useState } from 'react'
import Icon from './icons'

/* ---------------- formatacao ---------------- */

export function money(cents: number | null | undefined, currency = 'BRL') {
  const v = (Number(cents) || 0) / 100
  return v.toLocaleString(currency === 'BRL' ? 'pt-BR' : 'en-US', { style: 'currency', currency })
}

export const decimal = (v: number, digits: number) =>
  v.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits })

export function pct(v: number | null | undefined, digits = 1) {
  if (v == null) return '—'
  return `${decimal(v * 100, digits)}%`
}

export function num(v: number | null | undefined) {
  return (Number(v) || 0).toLocaleString('pt-BR')
}

export function ratio(v: number | null | undefined) {
  if (v == null) return '—'
  return decimal(v, 2)
}

/* ---------------- contexto de periodo + dashboard ---------------- */

type Ctx = {
  dashboardId: string
  setDashboardId: (id: string) => void
  dashboardError: string
  from: string
  to: string
  setRange: (from: string, to: string) => void
  dashboards: any[]
  reloadDashboards: () => Promise<void>
  currency: string
}

const PanelContext = createContext<Ctx | null>(null)
export const usePanel = () => {
  const c = useContext(PanelContext)
  if (!c) throw new Error('usePanel fora do provider')
  return c
}

export const todayLocal = (tz = -3) => new Date(Date.now() + tz * 3600 * 1000).toISOString().slice(0, 10)

export function PanelProvider({ children }: { children: React.ReactNode }) {
  const [dashboards, setDashboards] = useState<any[]>([])
  const [dashboardId, setDashboardId] = useState('')
  const [dashboardError, setDashboardError] = useState('')
  const [from, setFrom] = useState(todayLocal())
  const [to, setTo] = useState(todayLocal())

  const reloadDashboards = () =>
    fetch('/api/dashboards')
      .then(async (r) => {
        if (r.status === 401) {
          window.location.href = `/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`
          return null
        }
        const json = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(json.error || 'Não foi possível carregar as operações.')
        return json
      })
      .then((j) => {
        if (!j) return
        setDashboards(j.dashboards || [])
        try { localStorage.setItem('rt_dashboards', JSON.stringify(j.dashboards || [])) } catch {}
        const saved = localStorage.getItem('rt_dashboard')
        const first = j.dashboards?.[0]?.id
        const has = (id: string | null) => !!id && j.dashboards?.some((d: any) => d.id === id)
        setDashboardId((current) => (has(current) ? current : has(saved) ? saved! : first || ''))
      })
      .catch((e) => setDashboardError(e?.message || 'Não foi possível carregar as operações.'))

  useEffect(() => {
    // Abre com a lista da ultima visita, sem esperar o banco para comecar a carregar a tela.
    try {
      const list = JSON.parse(localStorage.getItem('rt_dashboards') || '[]')
      const saved = localStorage.getItem('rt_dashboard')
      if (list.some((d: any) => d.id === saved)) { setDashboards(list); setDashboardId(saved!) }
    } catch {}
    void reloadDashboards()
  }, [])

  useEffect(() => {
    if (dashboardId) localStorage.setItem('rt_dashboard', dashboardId)
  }, [dashboardId])

  const currency = dashboards.find((d) => d.id === dashboardId)?.currency || 'BRL'

  return (
    <PanelContext.Provider
      value={{ dashboardId, setDashboardId, dashboardError, from, to, setRange: (f, t) => { setFrom(f); setTo(t) }, dashboards, reloadDashboards, currency }}
    >
      {children}
    </PanelContext.Provider>
  )
}

/** Monta a querystring padrao das rotas de metrica. */
export function useQuery() {
  const { dashboardId, from, to } = usePanel()
  return dashboardId ? `dashboardId=${dashboardId}&from=${from}&to=${to}` : ''
}

/* ---------------- componentes ---------------- */

export function Card({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: 'good' | 'bad' | 'neutral' }) {
  const color = tone === 'good' ? 'text-good' : tone === 'bad' ? 'text-bad' : 'text-fg'
  return (
    <div className="bg-panel p-4">
      <div className="text-sm text-muted">{label}</div>
      <div className={`mt-1 text-xl font-semibold tabular-nums ${color}`}>{value}</div>
      {hint && <div className="mt-1 text-xs text-muted">{hint}</div>}
    </div>
  )
}

/** Agrupa metricas num painel so, separadas por linhas finas. */
export function CardGroup({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <div className={`grid gap-px overflow-hidden rounded-lg border border-line bg-line ${className}`}>{children}</div>
}

export function Loading({ rows = 4, label = 'Carregando' }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-3">
      {Array.from({ length: rows }, (_, i) => <div key={i} className={`skeleton ${i ? 'h-12' : 'h-24'}`} />)}
    </div>
  )
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="card px-6 py-12 text-center text-sm text-muted">{children}</div>
}

/** <dialog> nativo: Esc fecha, o foco fica preso dentro e volta pro botao de origem. */
export function Modal({ title, description, onClose, children, footer, wide }: {
  wide?: boolean; title: string; description?: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current
    if (el && !el.open) el.showModal()
    return () => el?.close()
  }, [])
  return (
    <dialog ref={ref} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose() }}
            onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}
            className={`m-auto w-[calc(100%-2rem)] ${wide ? 'max-w-2xl' : 'max-w-md'} rounded-lg border border-line bg-panel p-0 text-fg shadow-[0_24px_64px_rgba(0,0,0,0.5)]`}>
      <div className="flex max-h-[85dvh] flex-col">
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <h2 className="font-semibold">{title}</h2>
            {description && <p className="mt-1 text-sm text-muted">{description}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Fechar" className="-m-2 rounded-md p-2 text-muted transition-colors hover:text-fg"><Icon name="close" /></button>
        </div>
        <div className="min-h-0 space-y-4 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-line px-5 py-4">{footer}</div>}
      </div>
    </dialog>
  )
}

const PRESETS: [label: string, daysAgo: number, length: number][] = [
  ['Hoje', 0, 1], ['Ontem', 1, 1], ['7 dias', 0, 7], ['15 dias', 0, 15], ['30 dias', 0, 30],
]

export function RangePicker() {
  const { from, to, setRange } = usePanel()
  const [custom, setCustom] = useState(false)
  // Conta a partir da data local: em UTC, depois das 21h "Hoje" ja seria amanha.
  const day = (ago: number) => new Date(Date.parse(todayLocal()) - ago * 864e5).toISOString().slice(0, 10)
  const ranges = PRESETS.map(([label, ago, length]) => ({ label, from: day(ago + length - 1), to: day(ago) }))
  const active = custom ? null : ranges.find((r) => r.from === from && r.to === to)
  const showDates = custom || !active

  return (
    <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
      <div className="flex max-w-full overflow-x-auto rounded-lg border border-line bg-ink p-0.5 [scrollbar-width:none]" role="group" aria-label="Período">
        {ranges.map((r) => (
          <button key={r.label} aria-pressed={active?.label === r.label} className="chip px-2 sm:px-3"
                  onClick={() => { setCustom(false); setRange(r.from, r.to) }}>{r.label.endsWith(' dias') ? <>{r.label.slice(0, -5)}<span className="sm:hidden">d</span><span className="hidden sm:inline">&nbsp;dias</span></> : r.label}</button>
        ))}
        <button aria-pressed={showDates} className="chip px-2 sm:px-3" onClick={() => setCustom(true)}>Personalizado</button>
      </div>
      {showDates && (
        <div className="flex w-full items-center gap-2 sm:w-auto">
          <input type="date" aria-label="Data inicial" value={from} max={to} onChange={(e) => e.target.value && setRange(e.target.value, to)} className="field min-w-0 flex-1 px-2 sm:px-3" />
          <span className="text-sm text-muted">até</span>
          <input type="date" aria-label="Data final" value={to} min={from} onChange={(e) => e.target.value && setRange(from, e.target.value)} className="field min-w-0 flex-1 px-2 sm:px-3" />
        </div>
      )}
    </div>
  )
}

export function Table({ columns, rows, empty }: { columns: { key: string; label: string; align?: 'right'; render?: (row: any) => React.ReactNode }[]; rows: any[]; empty?: string }) {
  if (!rows.length) return <Empty>{empty || 'Nenhum dado nesse período.'}</Empty>
  return (
    <div className="card overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-line">
            {columns.map((c) => (
              <th key={c.key} className={`whitespace-nowrap px-4 py-2.5 text-xs font-medium text-muted ${c.align === 'right' ? 'text-right' : 'text-left'}`}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={row.id ?? row.objectId ?? i} className="border-b border-line/60 last:border-0 hover:bg-panel-2/50">
              {columns.map((c) => (
                <td key={c.key} className={`px-4 py-2.5 ${c.align === 'right' ? 'whitespace-nowrap text-right' : ''}`}>
                  {c.render ? c.render(row) : String(row[c.key] ?? '—')}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (value: boolean) => void; label: string }) {
  return (
    <button role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)} className="-m-2 shrink-0 p-2">
      <span className={`block h-6 w-11 rounded-full p-0.5 transition-colors ${checked ? 'bg-accent' : 'bg-line'}`}>
        <span className={`block h-5 w-5 rounded-full bg-white transition-transform ${checked ? 'translate-x-5' : ''}`} />
      </span>
    </button>
  )
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return <label className="block space-y-2"><span className="block text-xs text-muted">{label}</span>{children}{hint && <span className="block text-xs text-muted">{hint}</span>}</label>
}

export function CopyBox({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="flex items-start gap-3 rounded-lg border border-line bg-ink p-3">
      <code className="min-w-0 flex-1 break-all text-xs leading-relaxed">{text}</code>
      <button type="button" className="btn" onClick={() => navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) })}>{copied ? 'Copiado' : 'Copiar'}</button>
    </div>
  )
}
