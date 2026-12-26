'use client'

import { useEffect, useState, useRef } from 'react'
import { cachedJson, clearCachedJson } from '../../components/ui/cached-json'
import Icon from '../../components/ui/icons'
import { Loading, money, num, RangePicker, ratio, usePanel, useQuery } from '../../components/ui/ui'
import LinkLoose from '../../components/features/link-loose'
import { isPrivate } from '../../components/features/private-mode'
import LinkSale, { type Sale } from '../../components/features/link-sale'
import LinkOffer from '../../components/features/link-offer'
import PageLink from '../../components/ui/page-link'
import LinkCampaigns from './links'
import Summary from './summary'
import MetaTable from './table'

type Offer = {
  id: string | null
  name: string
  revenue: number
  spend: number
  profit: number
  sales: number
  pending?: number
  refused?: number
  roas: number | null
  accounts?: string[]
  active?: boolean
  paused?: boolean
  activeCampaigns?: number
  stage?: string | null
  stageSince?: string | null
}

const STAGES: Record<string, { label: string; tone: string }> = {
  test: { label: 'Em teste', tone: 'bg-sky-500/15 text-sky-300' },
  analysis: { label: 'Análise p/ pré-escala', tone: 'bg-warn/15 text-warn' },
  prescale: { label: 'Pré-escala', tone: 'bg-violet-500/15 text-violet-300' },
  scale: { label: 'Escala', tone: 'bg-good/15 text-good' },
}
/** "Em teste · dia 3": conta o dia em que entrou na fase como dia 1. */
function stageText(o: Offer) {
  const s = o.stage ? STAGES[o.stage] : null
  if (!s) return null
  if (!o.stageSince) return s.label
  const days = Math.floor((Date.parse(new Date().toISOString().slice(0, 10)) - Date.parse(o.stageSince)) / 86400000) + 1
  return `${s.label} · dia ${Math.max(1, days)}`
}

function StageBadge({ offer }: { offer: Offer }) {
  const text = stageText(offer)
  if (!text) return null
  return <span className={`inline-flex items-center rounded px-1.5 py-0.5 text-[11px] font-semibold ${STAGES[offer.stage!].tone}`}>{text}</span>
}

function StagePicker({ offer, onChange }: { offer: Offer; onChange: () => void }) {
  const { dashboardId } = usePanel()
  const [saving, setSaving] = useState(false)
  async function save(stage: string) {
    setSaving(true)
    await fetch('/api/offers', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dashboardId, id: offer.id, stage: stage || null }) }).catch(() => null)
    clearCachedJson()
    setSaving(false)
    onChange()
  }
  return (
    <select aria-label="Fase da oferta" value={offer.stage ?? ''} disabled={saving} onChange={(e) => save(e.target.value)} className="field shrink-0">
      <option value="">Sem fase</option>
      {Object.entries(STAGES).map(([id, s]) => <option key={id} value={id}>{s.label}</option>)}
    </select>
  )
}
const TABS = [['resumo', 'Resumo'], ['meta', 'Meta'], ['vincular', 'Vincular campanhas']] as const

export default function CampaignsPage() {
  const query = useQuery()
  const { dashboardId } = usePanel()
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('resumo')
  const [offer, setOffer] = useState('')
  const [data, setData] = useState<any>(null)
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)

  // Vindo de Ofertas (?oferta=), ja abre filtrado. A oferta pertence a operacao: ao trocar, volta para todas.
  const first = useRef('')
  useEffect(() => {
    if (!dashboardId) return
    first.current ||= dashboardId
    const asked = first.current === dashboardId ? new URLSearchParams(window.location.search).get('oferta') ?? '' : ''
    setOffer(asked)
    const view = TABS.find(([id]) => id === new URLSearchParams(window.location.search).get('aba'))
    if (first.current === dashboardId && view) setTab(view[0])
    // Com os nomes escondidos, o endereco do navegador tambem nao pode mostrar a oferta.
    if (asked && isPrivate()) window.history.replaceState(window.history.state, '', window.location.pathname)
    setData(null)
  }, [dashboardId])
  useEffect(() => {
    if (!query) return
    let latest = 0
    const load = (force = false) => {
      const request = ++latest
      cachedJson(`/api/metrics/campaigns?${query}${offer ? `&offer=${encodeURIComponent(offer)}` : ''}`, (j) => {
          if (request === latest) { setData({ ...j, key: query + offer }); setError('') }
        }, { force })
        .catch((e) => { if (request === latest) setError(e?.message || 'Não foi possível carregar as campanhas.') })
    }
    load()
    const sync = () => load(true)
    window.addEventListener('scaletrack:meta-sync', sync)
    return () => { latest = -1; window.removeEventListener('scaletrack:meta-sync', sync) }
  }, [query, offer, version])

  const stale = !data || data.key !== query + offer
  return (
    <div className="space-y-5">
      {error && <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 px-4 py-3 text-sm text-bad">{error}</p>}
      {data ? <OfferStrip offers={data.offers} selected={offer} onSelect={setOffer} currency={data.currency} onChanged={() => setVersion((v) => v + 1)} /> : !error && <Loading rows={1} />}

      <div className="sticky top-2 z-20 flex flex-wrap items-center gap-3">
        <div className="segmented" role="tablist" aria-label="Campanhas">
          {TABS.map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className="segment">{label}</button>)}
        </div>
        {tab !== 'vincular' && <div className="card flex items-center bg-panel/95 p-1.5 shadow-sm backdrop-blur"><RangePicker /></div>}
      </div>

      {tab !== 'vincular' && data?.noAd.length > 0 && !stale && <NoAd rows={data.noAd} currency={data.currency} />}
      {tab === 'resumo' && (data ? <div aria-busy={stale} className={stale ? 'opacity-50 transition-opacity' : ''}><Summary data={data} offer={offer} /></div> : !error && <Loading rows={4} />)}
      {tab === 'meta' && <MetaTable key={offer} offer={offer} onStatusChange={() => setVersion((v) => v + 1)} />}
      {tab === 'vincular' && <LinkCampaigns offer={data?.offers.find((o: Offer) => o.name === offer) ?? null} onChange={() => setVersion((v) => v + 1)} />}
    </div>
  )
}

function OfferStrip({ offers, selected, onSelect, currency, onChanged }: { offers: Offer[]; selected: string; onSelect: (name: string) => void; currency: string; onChanged: () => void }) {
  const [search, setSearch] = useState('')
  const [only, setOnly] = useState('all')
  const [sort, setSort] = useState<'profit' | 'spend' | 'revenue' | 'sales'>('spend')
  const [open, setOpen] = useState(true)
  const [linking, setLinking] = useState(false)
  const loose = !!selected && offers.some((o) => o.name === selected && !o.id)
  // Pagina de vendas de cada oferta cadastrada, para abrir ou copiar o link daqui.
  const { dashboardId } = usePanel()
  const [pages, setPages] = useState<Record<string, { url: string; ad: string }>>({})
  useEffect(() => {
    if (!dashboardId) return
    let active = true
    cachedJson(`/api/offers?dashboardId=${dashboardId}`, (j: any) => { if (active) setPages(Object.fromEntries((j.offers ?? []).map((o: any) => [o.name, { url: o.pageUrl || '', ad: o.adLanding || '' }]))) }).catch(() => {})
    return () => { active = false }
  }, [dashboardId])
  // Orcamento diario por oferta (rodando e programado), em reais: comparar com o investido.
  const [budget, setBudget] = useState<Record<string, { now: number; later: number }>>({})
  useEffect(() => {
    if (!dashboardId) return
    let active = true
    fetch(`/api/budget?dashboardId=${dashboardId}`).then((r) => (r.ok ? r.json() : null)).then((j) => {
      if (!active || !j) return
      const out: Record<string, { now: number; later: number }> = {}
      const brl = (x: any) => (x.currency === 'BRL' ? x.cents : x.brlCents ?? 0)
      for (const r of j.running ?? []) (out[r.offer] ??= { now: 0, later: 0 }).now += brl(r)
      for (const r of j.scheduled ?? []) (out[r.offer] ??= { now: 0, later: 0 }).later += brl(r)
      setBudget(out)
    }).catch(() => {})
    return () => { active = false }
  }, [dashboardId])
  const selectedOffer = selected ? offers.find((o) => o.name === selected) ?? null : null
  const q = search.trim().toLowerCase()
  const rows = offers
    .filter((o) => {
      const matchesQuery = o.name.toLowerCase().includes(q) || (o.accounts ?? []).some((a) => a.toLowerCase().includes(q))
      if (!matchesQuery) return false
      if (only === 'all') return true
      if (only === 'active') return Boolean(o.active)
      if (only === 'inactive') return !o.active
      if (only === 'spend') return o.spend > 0
      if (only === 'refused') return Number(o.refused || 0) > 0
      if (only.startsWith('stage:')) return o.stage === only.slice(6)
      return o.sales > 0
    })
    .sort((a, b) => b[sort] - a[sort])
  return (
    <section className="card">
      <div className="flex items-center gap-3 p-4 md:px-5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="truncate font-semibold">{selected || 'Ofertas em movimento'}</h2>
            {selectedOffer && <StageBadge offer={selectedOffer} />}
            {selectedOffer && !selectedOffer.active && (
              <span className="tag shrink-0 bg-panel-2 text-muted">Desativada</span>
            )}
          </div>
          {selected && selected in pages && <PageLink url={pages[selected].url} fallback={pages[selected].ad} />}
        </div>
        {loose && <button onClick={() => setLinking(true)} className="btn btn-primary shrink-0">Vincular</button>}
        {selectedOffer?.id && <StagePicker offer={selectedOffer} onChange={onChanged} />}
        {selected && <button onClick={() => onSelect('')} className="btn shrink-0">Ver todas</button>}
        {linking && (selected === 'Sem oferta identificada' ? <LinkLoose onClose={() => setLinking(false)} /> : <LinkOffer product={selected} onClose={() => setLinking(false)} onDone={() => onSelect('')} />)}
        <button onClick={() => setOpen(!open)} aria-expanded={open} className="ml-auto flex shrink-0 items-center gap-1 text-sm text-muted hover:text-fg">
          {num(offers.length)} {offers.length === 1 ? 'oferta' : 'ofertas'} <Icon name="chevron" className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      </div>
      {open && (
        <div className="border-t border-line p-4 md:px-5">
          <div className="flex flex-wrap gap-2">
            <input type="search" aria-label="Buscar oferta" placeholder="Buscar oferta" value={search} onChange={(e) => setSearch(e.target.value)} className="field w-full sm:w-64" />
            <select aria-label="Filtrar ofertas" value={only} onChange={(e) => setOnly(e.target.value)} className="field w-full sm:w-auto">
              <option value="all">Com movimento</option>
              <option value="active">Ativas</option>
              <option value="inactive">Desativadas</option>
              <option value="spend">Com gasto</option>
              <option value="sales">Com venda</option>
              <option value="refused">Com recusa</option>
              {Object.entries(STAGES).map(([id, st]) => <option key={id} value={`stage:${id}`}>{st.label}</option>)}
            </select>
            <select aria-label="Ordenar ofertas" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} className="field w-full sm:w-auto"><option value="spend">Ordenar por gasto</option><option value="profit">Ordenar por lucro</option><option value="revenue">Ordenar por faturamento</option><option value="sales">Ordenar por vendas</option></select>
          </div>
          {rows.length === 0 ? <p className="py-8 text-center text-sm text-muted">{offers.length ? 'Nenhuma oferta com esses filtros.' : 'Nenhuma venda ou gasto no período.'}</p> : (
            <ul className="mt-4 grid max-h-[min(23rem,60vh)] snap-y snap-mandatory scroll-py-1 grid-cols-[repeat(auto-fill,minmax(min(100%,17.5rem),1fr))] gap-2 overflow-y-auto overscroll-contain p-0.5 pr-1">
              {rows.map((o) => {
                const on = o.name === selected
                const isActive = Boolean(o.active)
                const isPausedOffer = Boolean(o.paused)
                const activeCount = Number(o.activeCampaigns || 0)
                const isDeactivated = !isActive
                return (
                  <li key={o.name} className="snap-start">
                    <button
                      aria-pressed={on}
                      onClick={() => onSelect(on ? '' : o.name)}
                      className={`flex h-full w-full flex-col rounded-lg border p-3 text-left text-sm transition-colors ${
                        on && isActive
                          ? 'border-brand bg-brand/20'
                          : on && isDeactivated
                            ? 'border-brand bg-panel-2'
                            : isDeactivated
                              ? 'border-line/70 bg-ink/35 opacity-75 hover:bg-panel-2 hover:opacity-100'
                              : 'border-transparent bg-brand/15 hover:bg-brand/20'
                      }`}
                    >
                      <span className="block truncate font-medium" title={o.name}>{o.name}</span>
                      <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <StageBadge offer={o} />
                        {isPausedOffer && isActive ? (
                          <span
                            className="inline-flex items-center rounded bg-warn/15 px-1.5 py-0.5 text-[11px] font-medium text-warn"
                            title="Oferta marcada em pausa, mas ainda há campanha ativa na Meta"
                          >
                            Em pausa · {num(activeCount || 1)} {(activeCount || 1) === 1 ? 'ativa' : 'ativas'}
                          </span>
                        ) : isActive ? (
                          <span
                            className="inline-flex items-center rounded bg-ink/60 px-1.5 py-0.5 text-[11px] font-medium text-brand"
                            title={activeCount > 0 ? `${num(activeCount)} ${activeCount === 1 ? 'campanha ativa' : 'campanhas ativas'} na Meta` : 'Campanha ativa na Meta'}
                          >
                            {activeCount > 0 ? `${num(activeCount)} ${activeCount === 1 ? 'ativa' : 'ativas'}` : 'Ativa'}
                          </span>
                        ) : (
                          <span
                            className="inline-flex items-center rounded border border-line/80 bg-panel-2 px-1.5 py-0.5 text-[11px] font-medium text-muted"
                            title={isPausedOffer ? 'Oferta em pausa e sem campanhas ativas' : 'Todas as campanhas desta oferta estão desligadas'}
                          >
                            Desativada
                          </span>
                        )}
                        {o.accounts && o.accounts.length > 0 && (
                          <span className="inline-flex max-w-full items-center truncate rounded bg-ink/80 px-1.5 py-0.5 text-[11px] text-muted" title={`Conta(s): ${o.accounts.join(', ')}`}>
                            {o.accounts.join(' · ')}
                          </span>
                        )}
                        {Number(o.refused || 0) > 0 && (
                          <span className="inline-flex items-center rounded bg-warn/15 px-1.5 py-0.5 text-[11px] font-medium text-warn" title="Tentativas recusadas no checkout — indica interesse nesta oferta">
                            {num(o.refused)} {Number(o.refused) === 1 ? 'recusada' : 'recusadas'}
                          </span>
                        )}
                      </span>
                      <span className="mb-2 mt-2 flex items-center justify-between gap-2">
                        <span className={`font-semibold tabular-nums ${o.profit >= 0 ? 'text-good' : 'text-bad'}`}>{money(o.profit, currency)}</span>
                        <span className="text-xs tabular-nums text-muted">{o.roas == null ? 'Sem gasto' : `ROAS ${ratio(o.roas)}x`}</span>
                      </span>
                      <span className="mt-auto grid grid-cols-[repeat(auto-fit,minmax(8.5rem,1fr))] gap-x-4 gap-y-1 border-t border-line/50 pt-2 text-xs tabular-nums text-muted [&>span]:whitespace-nowrap">
                        <span className="flex min-w-0 items-center gap-1.5" title="Gasto no período"><Icon name="money" className="h-3.5 w-3.5 shrink-0" />Investido <span className="ml-auto text-fg">{money(o.spend, currency)}</span></span>
                        <span className="flex min-w-0 items-center gap-1.5" title="Faturamento no período"><Icon name="chart" className="h-3.5 w-3.5 shrink-0" />Faturado <span className="ml-auto text-fg">{money(o.revenue, currency)}</span></span>
                        <span className="flex min-w-0 items-center gap-1.5" title="Soma do orçamento diário das campanhas ativas (em reais)"><Icon name="clock" className="h-3.5 w-3.5 shrink-0" />Orçam./dia <span className={`ml-auto ${budget[o.name]?.now ? 'text-fg' : ''}`}>{money(budget[o.name]?.now ?? 0)}</span></span>
                        <span className="flex min-w-0 items-center gap-1.5" title="Orçamento diário das campanhas programadas para começar"><Icon name="calendar" className="h-3.5 w-3.5 shrink-0" />Programado <span className={`ml-auto ${budget[o.name]?.later ? 'text-brand' : ''}`}>{budget[o.name]?.later ? `+${money(budget[o.name].later)}` : '-'}</span></span>
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}

function NoAd({ rows, currency }: { rows: any[]; currency: string }) {
  const [sale, setSale] = useState<Sale | null>(null)
  return (
    <details className="card group">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm md:px-5 [&::-webkit-details-marker]:hidden">
        Vendas sem anúncio identificado <span className="text-muted">{rows.length === 50 ? '50 ou mais' : num(rows.length)}</span><Icon name="chevron" className="ml-auto h-4 w-4 text-muted transition-transform group-open:rotate-180" />
      </summary>
      <ul className="max-h-72 divide-y divide-line/60 overflow-y-auto border-t border-line px-4 text-sm md:px-5">
        {rows.map((r) => (
          <li key={r.id} className="flex items-center gap-4 py-2.5">
            <span className="min-w-0 flex-1"><span className="flex min-w-0 items-center gap-2"><span className="truncate">{r.product || 'Produto sem nome'}</span>{Number(r.pending) === 1 && <span className="tag shrink-0 bg-warn/15 text-warn">Pendente</span>}</span><span className="block text-xs text-muted">{r.source} · {new Date(r.created_at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span></span>
            <span className={`font-semibold tabular-nums ${Number(r.pending) ? 'text-warn' : ''}`}>{money(r.value, currency)}</span>
            <button type="button" onClick={() => setSale({ id: String(r.id), product: r.product || 'Produto sem nome', value: r.value })} className="btn shrink-0">Vincular</button>
          </li>
        ))}
      </ul>
      {sale && <LinkSale sale={sale} onClose={() => setSale(null)} />}
    </details>
  )
}
