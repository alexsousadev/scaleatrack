'use client'

import { useEffect, useRef, useState } from 'react'
import { cachedJson } from '../../components/cached-json'
import Icon from '../../components/icons'
import { Empty, Loading, Modal, Switch, usePanel } from '../../components/ui'
import { ACTIONS, actionText, conditionsText, LEVELS, PERIODS, ruleSentence, whenText, type Action } from '@/lib/rule-config'
import RuleForm, { Preview, usePreview } from './form'
import type { Offer, Rule } from './types'

const ago = (iso: string) => {
  const min = Math.floor((Date.now() - Date.parse(iso)) / 60e3)
  return min < 1 ? 'agora' : min < 60 ? `há ${min} min` : min < 1440 ? `há ${Math.floor(min / 60)}h` : `há ${Math.floor(min / 1440)}d`
}

export default function RulesPage() {
  const { dashboardId, currency } = usePanel()
  const [data, setData] = useState<{ rules: Rule[]; offers: Offer[] } | null>(null)
  const [error, setError] = useState('')
  const [filters, setFilters] = useState({ offer: '', level: '', status: '' })
  const [form, setForm] = useState<Partial<Rule> | null>(null)
  const [dialog, setDialog] = useState<{ kind: 'live' | 'delete' | 'history'; rule: Rule } | null>(null)

  const load = () => {
    if (!dashboardId) return
    cachedJson(`/api/rules?dashboardId=${dashboardId}`, (j) => { setData(j); setError('') }).catch((e) => setError(e.message))
  }
  useEffect(() => {
    load()
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') load() }, 30000)
    return () => window.clearInterval(timer)
  }, [dashboardId])

  async function change(method: 'PATCH' | 'DELETE', body: object) {
    const res = await fetch('/api/rules', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dashboardId, ...body }) }).catch(() => null)
    const j = await res?.json().catch(() => null)
    if (!res?.ok) { setError(j?.error || 'Não foi possível salvar. Tente novamente.'); return false }
    setError('')
    load()
    return true
  }

  if (!data) return error ? <p role="alert" className="card p-4 text-sm text-bad">{error}</p> : <Loading />
  const shown = data.rules.filter((r) => (!filters.offer || !r.offerId || r.offerIds.includes(filters.offer)) && (!filters.level || r.config.level === filters.level)
    && (!filters.status || (filters.status === 'off' ? !r.enabled : r.enabled && r.live === (filters.status === 'live'))))
  const filter = (key: keyof typeof filters, label: string, cls: string, options: [string, string][]) => (
    <select aria-label={label} value={filters[key]} onChange={(e) => setFilters({ ...filters, [key]: e.target.value })} className={`field ${cls}`}>
      {options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
    </select>
  )

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {filter('offer', 'Oferta', 'w-full min-w-0 sm:w-72', [['', 'Todas as ofertas'], ...data.offers.map((o) => [o.id, o.name] as [string, string])])}
        {filter('level', 'Nível', 'min-w-0 flex-1 sm:flex-none', [['', 'Níveis'], ...Object.entries(LEVELS)])}
        {filter('status', 'Status', 'min-w-0 flex-1 sm:flex-none', [['', 'Status'], ['live', 'Agindo'], ['sim', 'Simulando'], ['off', 'Desligadas']])}
        <button type="button" onClick={() => setForm({})} className="btn btn-primary w-full sm:ml-auto sm:w-auto"><Icon name="plus" /> Criar regra</button>
      </div>
      {error && <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 px-4 py-3 text-sm text-bad">{error}</p>}

      {shown.length === 0 ? (
        <Empty>{data.rules.length ? 'Nenhuma regra com estes filtros.' : <>Nenhuma regra ainda. Um bom começo: pausar a campanha que gastou e não vendeu.<br /><button type="button" onClick={() => setForm({})} className="btn mt-4"><Icon name="plus" /> Criar a primeira</button></>}</Empty>
      ) : (
        <div className="card">
          <div className="hidden grid-cols-[4rem_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,1fr)_2.5rem] gap-4 border-b border-line px-4 py-3 text-xs text-muted lg:grid">
            <span>Status</span><span>Nome e oferta</span><span>Aplicada a</span><span>Ação e condição</span><span>Frequência e período</span><span className="sr-only">Mais</span>
          </div>
          <ul className="divide-y divide-line/60">
            {shown.map((r) => {
              const c = r.config
              return (
                <li key={r.id} className={`grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-4 gap-y-3 p-4 text-sm lg:grid-cols-[4rem_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,1fr)_2.5rem] ${r.enabled ? '' : 'text-muted'}`}>
                  <Switch checked={r.enabled} label={`${r.enabled ? 'Desligar' : 'Ligar'} regra ${r.name}`} onChange={(enabled) => { void change('PATCH', { id: r.id, enabled }) }} />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="break-words font-medium">{r.name}</span><span className={`tag ${r.live ? 'bg-good/15 text-good' : 'bg-panel-2 text-muted'}`}>{r.live ? 'Agindo na Meta' : 'Simulando'}</span></div>
                    <div className="truncate text-xs text-muted" title={r.offerNames.length > 1 ? r.offerNames.join(', ') : undefined}>{!r.offerId ? 'Todas as ofertas' : r.offerNames.length > 1 ? `${r.offerNames.length} ofertas: ${r.offerNames.join(', ')}` : r.offerNames[0]}{r.removed > 0 && <span className="text-warn">{r.offerNames.length ? ' · ' : ''}{r.removed === 1 ? 'Oferta removida' : `${r.removed} ofertas removidas`}</span>}</div>
                    <div className="mt-1 text-xs text-muted">{r.enabled ? r.lastRunAt ? <>Conferida {ago(r.lastRunAt)}: <span className="text-fg">{r.lastResult ?? 'em andamento'}</span></> : c.when === 'daily' ? `Confere às ${c.hour}h` : 'Confere em instantes' : 'Desligada'}</div>
                  </div>
                  <div className="col-span-3 min-w-0 lg:col-span-1 lg:col-start-3"><div>{LEVELS[c.level]} {c.action === 'activate' ? 'que uma regra pausou' : 'no ar'}</div><div className="truncate text-xs text-muted">{c.nameFilter ? `Nome contém "${c.nameFilter}"` : 'Todos os nomes'}</div></div>
                  <div className="col-span-3 min-w-0 lg:col-span-1"><div>{actionText(c, currency)}</div><div className="text-xs text-muted">Se {conditionsText(c, currency)}</div></div>
                  <div className="col-span-3 min-w-0 lg:col-span-1"><div>{whenText(c)}</div><div className="text-xs text-muted">Período: {PERIODS[c.period].toLowerCase()} · até {c.maxPerDay}x por dia</div></div>
                  <div className="col-start-3 row-start-1 lg:col-start-6">
                    <Menu label={`Mais opções de ${r.name}`} items={[
                      r.live ? ['Voltar a simular', () => { void change('PATCH', { id: r.id, live: false }) }] : ['Agir de verdade', () => setDialog({ kind: 'live', rule: r })],
                      ['Histórico', () => setDialog({ kind: 'history', rule: r })], ['Editar', () => setForm(r)],
                      ['Duplicar', () => setForm({ ...r, id: undefined, live: false, name: `${r.name} (cópia)` })], ['Excluir', () => setDialog({ kind: 'delete', rule: r }), true],
                    ]} />
                  </div>
                </li>
              )
            })}
          </ul>
        </div>
      )}

      {form && <RuleForm rule={form} offers={data.offers} onClose={() => setForm(null)} onSaved={() => { setForm(null); load() }} />}
      {dialog?.kind === 'live' && <GoLive rule={dialog.rule} onClose={() => setDialog(null)} onConfirm={async () => { if (await change('PATCH', { id: dialog.rule.id, live: true })) setDialog(null) }} />}
      {dialog?.kind === 'history' && <History rule={dialog.rule} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'delete' && (
        <Modal title="Excluir regra" onClose={() => setDialog(null)} footer={<><button onClick={() => setDialog(null)} className="btn">Cancelar</button><button onClick={async () => { await change('DELETE', { id: dialog.rule.id }); setDialog(null) }} className="btn btn-danger">Excluir</button></>}>
          <p className="text-sm">A regra <b>{dialog.rule.name}</b> para de conferir. O que ela já mudou na Meta continua como está.</p>
        </Modal>
      )}
    </div>
  )
}

function Menu({ label, items }: { label: string; items: [string, () => void, boolean?][] }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const out = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', out)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', esc) }
  }, [open])
  return (
    <div ref={box} className="relative">
      <button type="button" aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)} className="-m-2 grid h-10 w-10 place-items-center rounded-md text-muted hover:text-fg"><Icon name="more" className="h-5 w-5 [stroke-width:3]" /></button>
      {open && (
        <div className="absolute right-0 top-9 z-20 w-44 rounded-lg border border-line bg-panel-2 p-1 shadow-[0_12px_32px_rgba(0,0,0,0.45)]">
          {items.map(([text, run, danger]) => <button key={text} type="button" onClick={() => { setOpen(false); run() }} className={`flex h-10 w-full items-center rounded-md px-3 text-left text-sm hover:bg-line ${danger ? 'text-bad' : 'text-fg'}`}>{text}</button>)}
        </div>
      )}
    </div>
  )
}

function GoLive({ rule, onClose, onConfirm }: { rule: Rule; onClose: () => void; onConfirm: () => Promise<void> }) {
  const { currency } = usePanel()
  const preview = usePreview()
  const [busy, setBusy] = useState(false)
  useEffect(() => { void preview.run(rule.offerId, rule.config, rule.id) }, [])
  return (
    <Modal wide title="Agir de verdade na Meta" onClose={onClose} footer={<><button onClick={onClose} className="btn">Continuar simulando</button><button disabled={busy || preview.state === 'loading' || !!preview.error} onClick={async () => { setBusy(true); await onConfirm(); setBusy(false) }} className="btn btn-primary">{busy ? 'Ligando...' : 'Agir de verdade'}</button></>}>
      <p className="text-sm">{ruleSentence(rule.config, currency, rule.offerNames)}</p>
      <p className="text-sm text-muted">A partir daqui ela muda suas campanhas sozinha e avisa a cada mudança. {rule.config.when === 'interval' && 'A primeira conferência sai em instantes.'}</p>
      <Preview {...preview} currency={currency} />
    </Modal>
  )
}

const RESULTS: Record<string, [string, string]> = { done: ['Feito', 'bg-good/15 text-good'], simulated: ['Simulado', 'bg-brand/15 text-brand'], skipped: ['Sem mexer', 'bg-panel-2 text-muted'], failed: ['Falhou', 'bg-bad/15 text-bad'] }

function History({ rule, onClose }: { rule: Rule; onClose: () => void }) {
  const [runs, setRuns] = useState<any[] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    fetch(`/api/rules/runs?dashboardId=${rule.dashboardId}&id=${rule.id}`).then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error); setRuns(j.runs) }).catch(() => setError('Não foi possível carregar o histórico.'))
  }, [rule.id])
  return (
    <Modal wide title={`Histórico de ${rule.name}`} description="O que a regra fez, simulou ou deixou como estava. As 100 últimas." onClose={onClose}>
      {error ? <p role="alert" className="text-sm text-bad">{error}</p> : !runs ? <p className="text-sm text-muted">Carregando...</p> : !runs.length ? <p className="text-sm text-muted">Nada ainda. {rule.lastResult ? `Última conferência: ${rule.lastResult.toLowerCase()}.` : 'Ela ainda não conferiu.'}</p> : (
        <ul className="-my-3 divide-y divide-line/60 text-sm">
          {runs.map((r) => (
            <li key={r.id} className="py-3">
              <div className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate font-medium" title={r.object_name}>{r.object_name}</span><span className={`tag ${RESULTS[r.result]?.[1]}`}>{RESULTS[r.result]?.[0]}</span></div>
              <div className="text-xs text-muted">{new Date(r.created_at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} · {ACTIONS[r.action as Action]} · {r.detail}</div>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  )
}
