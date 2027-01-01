'use client'

import { useEffect, useRef, useState } from 'react'
import { cachedJson, clearCachedJson } from '../../components/ui/cached-json'
import Icon from '../../components/ui/icons'
import { Empty, Loading, Modal, Switch, usePanel } from '../../components/ui/ui'
import { actionText, conditionsText, LEVELS, PERIODS, ruleSentence, whenText } from '@/lib/rules/rule-config'
import BudgetCap from './cap'
import RuleForm, { Preview, usePreview } from './form'
import History from './history'
import StopLosses from './stop-loss'
import type { Offer, Rule } from './types'

const ago = (iso: string) => {
  const min = Math.floor((Date.now() - Date.parse(iso)) / 60e3)
  return min < 1 ? 'agora' : min < 60 ? `há ${min} min` : min < 1440 ? `há ${Math.floor(min / 60)}h` : `há ${Math.floor(min / 1440)}d`
}

export default function RulesPage() {
  const { dashboardId, currency } = usePanel()
  const [data, setData] = useState<{ rules: Rule[]; offers: Offer[] } | null>(null)
  const [error, setError] = useState('')
  const [tab, setTab] = useState<'rules' | 'history'>('rules')
  const [filters, setFilters] = useState({ offer: '', level: '', status: '' })
  useEffect(() => {
    const asked = new URLSearchParams(window.location.search).get('oferta')
    if (asked) setFilters((f) => (f.offer === asked ? f : { ...f, offer: asked }))
  }, [])
  const [capOpen, setCapOpen] = useState(false)
  const [form, setForm] = useState<Partial<Rule> | null>(null)
  const [notice, setNotice] = useState<{ text: string; bad?: boolean } | null>(null)
  const [dialog, setDialog] = useState<{ kind: 'live' | 'delete' | 'history' | 'run'; rule: Rule } | null>(null)

  const load = (force = false) => {
    if (!dashboardId) return
    cachedJson(`/api/rules?dashboardId=${dashboardId}`, (j) => { setData(j); setError('') }, { force }).catch((e) => setError(e.message))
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
    clearCachedJson()
    if (j?.immediate) {
      if (j.immediate.error) {
        setNotice({ bad: true, text: `Regra ativada, mas a pausa imediata falhou: ${j.immediate.error}` })
      } else {
        const pad = (h: number) => `${String(h).padStart(2, '0')}h`
        setNotice({ text: `Fora da janela (${pad(j.immediate.activateHour)}–${pad(j.immediate.pauseHour)}): "${j.immediate.ruleName}" executada agora (${j.immediate.summary}).` })
      }
      window.dispatchEvent(new Event('scaletrack:meta-sync'))
    }
    load(true)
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
      <div role="tablist" aria-label="Regras" className="segmented">
        <button type="button" role="tab" aria-selected={tab === 'rules'} onClick={() => setTab('rules')} className="segment">Regras</button>
        <button type="button" role="tab" aria-selected={tab === 'history'} onClick={() => setTab('history')} className="segment">Histórico</button>
      </div>
      {tab === 'history' ? <div className="card p-4 md:p-5"><History empty="Nenhuma regra agiu ou simulou ainda. Cada ação aparece aqui com a data e o lugar." /></div> : <>
      <div className="flex flex-wrap items-center gap-2">
        {filter('offer', 'Oferta', 'w-full min-w-0 sm:w-72', [['', 'Todas as ofertas'], ...data.offers.map((o) => [o.id, o.name] as [string, string])])}
        {filter('level', 'Nível', 'min-w-0 flex-1 sm:flex-none', [['', 'Níveis'], ...Object.entries(LEVELS)])}
        {filter('status', 'Status', 'min-w-0 flex-1 sm:flex-none', [['', 'Status'], ['live', 'Agindo'], ['sim', 'Simulando'], ['off', 'Desligadas']])}
        <button type="button" onClick={() => setCapOpen(true)} className="btn w-full sm:ml-auto sm:w-auto">Teto diário</button>
        <button type="button" onClick={() => setForm({})} className="btn btn-primary w-full sm:w-auto"><Icon name="plus" /> Criar regra</button>
      </div>
      {error && <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 px-4 py-3 text-sm text-bad">{error}</p>}
      {notice && (
        <div role={notice.bad ? 'alert' : 'status'} className={`flex flex-wrap items-center gap-3 rounded-lg border px-4 py-2.5 text-sm ${notice.bad ? 'border-bad/40 bg-bad/10 text-bad' : 'border-good/40 bg-good/10 text-good'}`}>
          <span className="min-w-0 flex-1">{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} aria-label="Fechar aviso" className="rounded-md p-1 text-muted hover:text-fg"><Icon name="close" className="h-4 w-4" /></button>
        </div>
      )}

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
                  <div className="col-span-3 min-w-0 lg:col-span-1 lg:col-start-3"><div>{LEVELS[c.level]} {c.action === 'activate' ? 'que uma regra pausou' : 'no ar'}</div><div className="truncate text-xs text-muted" title={c.campaigns?.map((x) => x.name).join(', ') || undefined}>{[c.campaigns?.length ? `Só em ${c.campaigns.map((x) => x.name).join(', ')}` : '', c.nameFilter ? `Nome contém "${c.nameFilter}"` : ''].filter(Boolean).join(' · ') || 'Todas as campanhas'}</div></div>
                  <div className="col-span-3 min-w-0 lg:col-span-1"><div>{actionText(c, currency)}</div><div className="text-xs text-muted">Se {conditionsText(c, currency)}</div></div>
                  <div className="col-span-3 min-w-0 lg:col-span-1"><div>{whenText(c)}</div><div className="text-xs text-muted">Período: {PERIODS[c.period].toLowerCase()} · até {c.maxPerDay}x por dia</div></div>
                  <div className="col-start-3 row-start-1 lg:col-start-6">
                    <Menu label={`Mais opções de ${r.name}`} items={[
                      ...(r.enabled ? [['Executar agora', () => setDialog({ kind: 'run', rule: r })] as [string, () => void]] : []),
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

      <StopLosses offers={data.offers} />
      </>}

      {capOpen && <BudgetCap onClose={() => setCapOpen(false)} />}
      {form && <RuleForm rule={form} offers={data.offers} onClose={() => setForm(null)} onSaved={() => { setForm(null); load(true) }} />}
      {dialog?.kind === 'live' && <GoLive rule={dialog.rule} onClose={() => setDialog(null)} onConfirm={async () => { if (await change('PATCH', { id: dialog.rule.id, live: true })) setDialog(null) }} />}
      {dialog?.kind === 'run' && (
        <RunNowDialog
          rule={dialog.rule}
          onClose={() => setDialog(null)}
          onDone={(summary, bad) => {
            setDialog(null)
            clearCachedJson()
            setNotice({ bad, text: `${dialog.rule.name}: ${summary}.` })
            window.dispatchEvent(new Event('scaletrack:meta-sync'))
            load(true)
          }}
        />
      )}
      {dialog?.kind === 'history' && (
        <Modal wide title={`Histórico de ${dialog.rule.name}`} onClose={() => setDialog(null)}>
          <History ruleId={dialog.rule.id} empty={dialog.rule.lastResult ? `Nada ainda. Última conferência: ${dialog.rule.lastResult.toLowerCase()}.` : 'Ela ainda não conferiu.'} />
        </Modal>
      )}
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

function RunNowDialog({ rule, onClose, onDone }: { rule: Rule; onClose: () => void; onDone: (summary: string, bad?: boolean) => void }) {
  const { dashboardId, currency } = usePanel()
  const preview = usePreview()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { void preview.run(rule.offerId, rule.config, rule.id) }, [])

  async function run() {
    setBusy(true)
    setError('')
    const res = await fetch('/api/rules/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dashboardId, id: rule.id }),
    }).catch(() => null)
    const j = await res?.json().catch(() => null)
    setBusy(false)
    if (!res?.ok || j?.error) {
      setError(j?.error || 'Não foi possível executar agora.')
      return
    }
    onDone(j.summary || 'Execução concluída', Number(j.failed || 0) > 0 && Number(j.acted || 0) === 0)
  }

  return (
    <Modal
      wide
      title={`Executar agora: ${rule.name}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className="btn">Cancelar</button>
          <button type="button" disabled={busy} onClick={() => void run()} className="btn btn-primary">
            {busy ? 'Executando...' : rule.live ? 'Executar agora na Meta' : 'Simular agora'}
          </button>
        </>
      }
    >
      <p className="text-sm">{ruleSentence(rule.config, currency, rule.offerNames)}</p>
      <p className="text-sm text-muted">
        {rule.live
          ? 'Executa esta regra agora na Meta, sem esperar o próximo horário agendado.'
          : 'Simula esta regra agora e registra o resultado no Histórico, sem mexer na Meta.'}{' '}
        A execução manual não consome o limite diário automático da regra.
      </p>
      <Preview {...preview} currency={currency} />
      {error && <p role="alert" className="text-sm text-bad">{error}</p>}
    </Modal>
  )
}
