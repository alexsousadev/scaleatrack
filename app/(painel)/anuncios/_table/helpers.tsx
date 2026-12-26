import type { AdRow } from './types'
import Icon from '../../../components/ui/icons'
import { useState } from 'react'
import { decimal, Modal, money } from '../../../components/ui/ui'
import { LevelId } from './columns'

export function pct(v: number | null | undefined) {
  if (v == null) return '-'
  return `${decimal(v * 100, 2)}%`
}

export function verdict(r: AdRow) {
  if (r.decision) {
    const d = String(r.decision).toLowerCase()
    let cls = 'text-muted'
    if (d.includes('pausar') || d.includes('matar') || d.includes('vermelho')) cls = 'text-bad'
    else if (d.includes('manter') || d.includes('escalar')) cls = 'text-good'
    else if (d.includes('teste') || d.includes('observar')) cls = 'text-warn'
    return { label: r.decision, cls }
  }
  if (r.approvedOrders > 0 && r.profit > 0) return { label: 'Escalar', cls: 'text-good' }
  if (r.spend > 0 && r.approvedOrders === 0) {
    if (Number(r.refusedOrders || 0) > 0) return { label: 'Teve recusa', cls: 'text-warn' }
    if (Number(r.pendingOrders || 0) > 0) return { label: 'Teve pendente', cls: 'text-warn' }
    return { label: 'Matar', cls: 'text-bad' }
  }
  if (r.profit < 0) return { label: 'No vermelho', cls: 'text-bad' }
  return { label: 'Segurar', cls: 'text-muted' }
}

export function childLevel(level: LevelId): LevelId | null {
  if (level === 'account') return 'campaign'
  if (level === 'campaign') return 'adset'
  if (level === 'adset') return 'ad'
  return null
}

export function bidOrBudgetLabel(r: AdRow, currency: string, edit?: (kind: 'budget' | 'bid') => void) {
  const budget = Number(r.budget || r.dailyBudget || r.lifetimeBudget || 0)
  const bid = Number(r.bidAmount || 0)
  const editable = (kind: 'budget' | 'bid', value: number, children: React.ReactNode) => edit
    ? <button type="button" onClick={(e) => { e.stopPropagation(); edit(kind) }} title={kind === 'bid' ? 'Editar lance' : 'Editar orçamento'} className="block w-full text-right underline decoration-dotted decoration-muted underline-offset-4 hover:text-brand">{children}</button>
    : <>{children}</>
  if (budget > 0) {
    const kind = Number(r.lifetimeBudget || 0) > 0 ? 'Total' : 'Diário'
    return (
      <div>
        {editable('budget', budget, <><div>{money(budget, currency)}</div><div className="text-xs text-muted">{kind}</div></>)}
        {bid > 0 && editable('bid', bid, <div className="mt-1 text-xs text-muted">Lance {money(bid, currency)}</div>)}
      </div>
    )
  }
  if (bid > 0) {
    const strat = r.bidStrategy ? r.bidStrategy.replace(/_/g, ' ').toLowerCase() : 'Lance'
    return editable('bid', bid, <><div>{money(bid, currency)}</div><div className="text-xs text-muted">{strat}</div></>)
  }
  return <span className="text-muted">-</span>
}

export const STATUS_LABELS: Record<string, string> = {
  ACTIVE: 'Ligado', PAUSED: 'Desligado', CAMPAIGN_PAUSED: 'Campanha desligada', ADSET_PAUSED: 'Conjunto desligado', ARCHIVED: 'Arquivado',
  DELETED: 'Excluído', IN_PROCESS: 'Em processamento', WITH_ISSUES: 'Com problemas', PENDING_REVIEW: 'Em análise', DISAPPROVED: 'Reprovado',
  PREAPPROVED: 'Pré-aprovado', PENDING_BILLING_INFO: 'Cobrança pendente',
}
/** Botao de ligar e desligar na Meta. Ligado sem veicular (campanha acima desligada, em analise) fica so com o contorno. */
export function Power({ on, live, busy, locked, name, onToggle }: { on: boolean; live: boolean; busy: boolean; locked: boolean; name: string; onToggle: () => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={`${on ? 'Desligar' : 'Ligar'} ${name}`} title={locked ? 'Arquivado na Meta' : on ? 'Desligar na Meta' : 'Ligar na Meta'} disabled={busy || locked}
            onClick={(e) => { e.stopPropagation(); onToggle() }} className="-m-2 shrink-0 p-2 disabled:cursor-not-allowed disabled:opacity-40">
      <span className={`block h-5 w-9 rounded-full border p-0.5 transition-colors ${on ? live ? 'border-good bg-good' : 'border-good/70 bg-good/20' : 'border-muted/50 bg-ink'}`}>
        <span className={`block h-3.5 w-3.5 rounded-full transition-transform ${on ? 'translate-x-4 bg-white' : 'bg-muted'} ${busy ? 'animate-pulse' : ''}`} />
      </span>
    </button>
  )
}

export function DuplicateModal({ row, level, currency, onClose, onSubmit }: { row: AdRow; level: string; currency: string; onClose: () => void; onSubmit: (row: AdRow, budget: string, mode: 'paused' | 'tomorrow') => void }) {
  const [budget, setBudget] = useState('')
  const [mode, setMode] = useState<'paused' | 'tomorrow'>('paused')
  return (
    <Modal title={`Duplicar ${level === 'campaign' ? 'campanha' : 'conjunto'}`} description={row.name} onClose={onClose}
           footer={<><button type="button" onClick={onClose} className="btn">Cancelar</button><button type="button" onClick={() => onSubmit(row, budget, mode)} className="btn btn-primary">Duplicar</button></>}>
      <label className="block space-y-2"><span className="block text-xs text-muted">Novo orçamento diário ({currency}, opcional)</span>
        <input inputMode="decimal" value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="Manter o mesmo" className="field w-full" />
        <span className="block text-xs text-muted">Só vale se o orçamento ficar neste nível.</span></label>
      <div role="radiogroup" aria-label="Início" className="grid gap-2">
        {([['paused', 'Iniciar pausado', 'A cópia fica desligada até você ligar.'], ['tomorrow', 'Agendar para 00:00 de amanhã', 'A cópia liga sozinha na virada do dia.']] as const).map(([id, label, hint]) => (
          <button key={id} type="button" role="radio" aria-checked={mode === id} onClick={() => setMode(id)} className={`rounded-lg border px-3 py-2.5 text-left transition-colors ${mode === id ? 'border-brand bg-brand/10' : 'border-line hover:bg-panel-2'}`}>
            <span className="block text-sm font-medium">{label}</span><span className="block text-xs text-muted">{hint}</span>
          </button>
        ))}
      </div>
    </Modal>
  )
}

export const statusLabel = (status?: string | null) => (status ? STATUS_LABELS[status] || status : 'Sem status')

export function Th({
  children,
  field,
  sortField,
  sortOrder,
  onSort,
  align = 'right',
}: {
  children: React.ReactNode
  field?: string
  sortField?: string
  sortOrder?: 'asc' | 'desc'
  onSort?: (field: string) => void
  align?: 'left' | 'right'
}) {
  const isSorted = Boolean(field && sortField === field)
  const sortable = Boolean(field && onSort)
  return (
    <th aria-sort={isSorted ? (sortOrder === 'asc' ? 'ascending' : 'descending') : undefined}
        className={`sticky top-0 whitespace-nowrap border-b border-line bg-panel px-4 py-2.5 text-xs font-medium text-muted ${align === 'left' ? 'left-0 z-30 text-left' : 'z-20 text-right'}`}>
      {sortable ? (
        <button onClick={() => onSort!(field!)} className={`inline-flex items-center gap-1 hover:text-fg ${isSorted ? 'text-fg' : ''}`}>
          {children}
          <Icon name="chevron" className={`h-3.5 w-3.5 ${isSorted ? 'text-brand' : 'opacity-0'} ${sortOrder === 'asc' ? 'rotate-180' : ''}`} />
        </button>
      ) : children}
    </th>
  )
}

export function Td({ children, cls = '', muted }: { children: React.ReactNode; cls?: string; muted?: boolean }) {
  return <td className={`whitespace-nowrap border-b border-line/60 px-4 py-2.5 text-right group-hover:bg-panel-2 ${muted ? 'text-muted' : ''} ${cls}`}>{children}</td>
}
