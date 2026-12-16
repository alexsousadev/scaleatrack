'use client'

import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { cachedJson } from '../../components/cached-json'
import Icon from '../../components/icons'
import { Loading, money, num, pct, ratio, usePanel, useQuery } from '../../components/ui'
import Detail from './detail'
import Picker, { type Option } from './picker'

type Totals = { spend: number; revenue: number; cost: number; sales: number; impressions: number; clicks: number; ic: number; video3s: number; thruplays: number; videoImpressions: number }
type Media = { kind: 'video' | 'image' | null; key: string | null; image: string | null; title: string | null; body: string | null }
type Ad = Omit<Totals, 'videoImpressions'> & { id: string; name: string; status: string | null; campaignId: string | null; adsetId: string | null; campaign: string | null; adset: string | null; media: Media | null; stale: boolean; days: number[] | null }
type Creative = ReturnType<typeof measure> & { key: string; name: string; ads: Ad[]; media: Media | null; days: number[] | null }

const FIELDS = ['spend', 'revenue', 'cost', 'sales', 'impressions', 'clicks', 'ic', 'video3s', 'thruplays'] as const

function measure(rows: any[]) {
  const t = { spend: 0, revenue: 0, cost: 0, sales: 0, impressions: 0, clicks: 0, ic: 0, video3s: 0, thruplays: 0, videoImpressions: 0 } as Totals
  for (const r of rows) {
    for (const f of FIELDS) t[f] += r[f]
    // Imagem nao tem os 3 segundos de video e derrubaria o Hook medio.
    if (r.video3s > 0) t.videoImpressions += r.impressions
  }
  return {
    ...t,
    profit: t.revenue - t.cost - t.spend,
    roas: t.spend ? t.revenue / t.spend : null,
    cpa: t.sales && t.spend ? Math.round(t.spend / t.sales) : null,
    ctr: t.impressions ? t.clicks / t.impressions : null,
    cpc: t.clicks ? Math.round(t.spend / t.clicks) : null,
    cpm: t.impressions ? Math.round((t.spend / t.impressions) * 1000) : null,
    costPerIc: t.ic ? Math.round(t.spend / t.ic) : null,
    hook: t.videoImpressions ? t.video3s / t.videoImpressions : null,
    retention: t.video3s ? t.thruplays / t.video3s : null,
  }
}
type Metric = Exclude<keyof ReturnType<typeof measure>, 'videoImpressions'>

const METRICS: Partial<Record<Metric, { label: string; kind: 'money' | 'ratio' | 'pct' | 'num'; hint?: string; low?: boolean }>> = {
  profit: { label: 'Lucro', kind: 'money' }, roas: { label: 'ROAS', kind: 'ratio' }, cpa: { label: 'CPA', kind: 'money', low: true }, sales: { label: 'Vendas', kind: 'num' },
  spend: { label: 'Investimento', kind: 'money' }, revenue: { label: 'Receita', kind: 'money' },
  hook: { label: 'Hook', kind: 'pct', hint: 'De cada 100 exibições do vídeo, quantas passaram de 3 segundos' },
  retention: { label: 'Retenção', kind: 'pct', hint: 'De quem passou de 3 segundos, quantos viram 15 segundos ou o vídeo inteiro' },
  ctr: { label: 'CTR', kind: 'pct', hint: 'Cliques no link por exibição' }, cpc: { label: 'CPC', kind: 'money', low: true }, cpm: { label: 'CPM', kind: 'money', low: true },
  clicks: { label: 'Cliques', kind: 'num' }, costPerIc: { label: 'Custo por checkout', kind: 'money', low: true },
}
const MODES: Record<'offer' | 'traffic', { label: string; cards: Metric[]; columns: Metric[]; small: Metric[] }> = {
  offer: { label: 'Gestão de oferta', cards: ['profit', 'roas', 'cpa', 'sales', 'spend', 'revenue', 'hook', 'retention'], columns: ['profit', 'roas', 'cpa', 'sales', 'hook', 'retention', 'ctr', 'spend'], small: ['spend', 'sales', 'cpa'] },
  traffic: { label: 'Gestão de tráfego', cards: ['spend', 'ctr', 'cpc', 'cpm', 'clicks', 'costPerIc', 'hook', 'retention'], columns: ['spend', 'ctr', 'cpc', 'cpm', 'clicks', 'costPerIc', 'hook', 'retention', 'profit'], small: ['ctr', 'cpc', 'hook'] },
}
const show = (metric: Metric, v: number | null, currency: string) => {
  if (v == null) return '—'
  const kind = METRICS[metric]!.kind
  return kind === 'money' ? money(v, currency) : kind === 'ratio' ? `${ratio(v)}x` : kind === 'pct' ? pct(v) : num(v)
}
const tone = (metric: Metric, v: number | null) => (metric === 'profit' && v ? (v > 0 ? 'text-good' : 'text-bad') : '')
const options = (rows: Ad[], id: (a: Ad) => string | null, name: (a: Ad) => string | null): Option[] =>
  [...new Map(rows.flatMap((a) => { const key = id(a); return key ? [[key, { id: key, name: name(a) || key }] as const] : [] })).values()].sort((a, b) => a.name.localeCompare(b.name))

export default function CreativesPage() {
  const query = useQuery()
  const { dashboardId } = usePanel()
  const [data, setData] = useState<{ currency: string; offers: string[]; length: number; ads: Ad[]; previous: any[] } | null>(null)
  const [error, setError] = useState('')
  const [mediaError, setMediaError] = useState(false)
  const [loading, setLoading] = useState(false)
  const [offer, setOffer] = useState('')
  const [campaign, setCampaign] = useState('')
  const [adset, setAdset] = useState('')
  const [ad, setAd] = useState('')
  const [mode, setMode] = useState<'offer' | 'traffic'>('offer')
  const [sort, setSort] = useState<Metric>('profit')
  const [view, setView] = useState<'grid' | 'list'>('grid')
  const [kind, setKind] = useState<'' | 'video' | 'image'>('')
  const [open, setOpen] = useState('')
  const [limit, setLimit] = useState(24)
  const panel = useRef<HTMLElement>(null)

  useEffect(() => { setOffer(''); setCampaign(''); setAdset(''); setAd(''); setData(null) }, [dashboardId])
  useEffect(() => {
    if (!query) return
    let run = 0
    const load = async () => {
      const mine = ++run
      setLoading(true)
      try {
        let j: any
        await cachedJson(`/api/metrics/creatives?${query}${offer ? `&offer=${encodeURIComponent(offer)}` : ''}`, (data) => {
          j = data
          if (mine === run) { setData(data); setError(''); setLoading(false); setMediaError(false) }
        })
        if (mine !== run) return
        const missing = (j.ads as Ad[]).filter((a) => a.stale).sort((a, b) => b.spend - a.spend).map((a) => a.id)
        for (let i = 0; i < missing.length && i < 300; i += 50) {
          const r = await fetch('/api/creatives/media', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dashboardId, ads: missing.slice(i, i + 50) }) }).catch(() => null)
          const m = r?.ok ? await r.json() : null
          if (mine !== run) return
          if (m) setData((d) => d && { ...d, ads: d.ads.map((a) => (m.media[a.id] ? { ...a, media: m.media[a.id] } : a)) })
          if (!m || m.failed) { setMediaError(true); break }
        }
      } catch (e: any) {
        if (mine === run) { setError(e?.message || 'Não foi possível carregar os criativos.'); setLoading(false) }
      }
    }
    void load()
    window.addEventListener('scaletrack:meta-sync', load)
    return () => { run = -1; window.removeEventListener('scaletrack:meta-sync', load) }
  }, [query, offer, dashboardId])
  useEffect(() => { setOpen(''); setLimit(24) }, [query, offer, campaign, adset, ad, kind])
  useEffect(() => { if (open && view === 'grid') panel.current?.scrollIntoView({ block: 'nearest' }) }, [open, view])

  const all = data?.ads ?? []
  const match = (a: { campaignId: string | null; adsetId: string | null; id: string }) => (!campaign || a.campaignId === campaign) && (!adset || a.adsetId === adset) && (!ad || a.id === ad)
  const scoped = all.filter(match)
  const creatives = useMemo(() => {
    const groups = new Map<string, Ad[]>()
    for (const a of scoped) { const key = a.media?.key || a.id; groups.set(key, [...(groups.get(key) ?? []), a]) }
    return [...groups].map(([key, ads]): Creative => {
      const main = [...ads].sort((a, b) => b.spend - a.spend)[0]
      return { ...measure(ads), key, name: main.name, ads, media: main.media, days: main.days && main.days.map((_, i) => ads.reduce((s, a) => s + (a.days?.[i] ?? 0), 0)) }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, campaign, adset, ad])

  if (!data) return error ? <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 px-4 py-3 text-sm text-bad">{error}</p> : <Loading rows={5} />
  const { currency } = data
  const { cards, columns, small } = MODES[mode]
  const totals = measure(scoped), before = measure(data.previous.filter(match))
  const low = METRICS[sort]!.low
  const rows = creatives.filter((c) => !kind || c.media?.kind === kind)
    .sort((a, b) => { const x = a[sort], y = b[sort]; return x == null ? (y == null ? b.spend - a.spend : 1) : y == null ? -1 : low ? x - y : y - x })
  const shown = rows.slice(0, limit)
  const opened = rows.find((c) => c.key === open)
  const toggle = (key: string) => setOpen(open === key ? '' : key)
  const changeMode = (m: typeof mode) => { setMode(m); setSort(m === 'offer' ? 'profit' : 'spend') }
  const summary = (c: Creative) => {
    const sets = new Set(c.ads.map((a) => a.adsetId)).size
    return `${num(c.ads.length)} ${c.ads.length === 1 ? 'anúncio' : 'anúncios'} · ${num(sets)} ${sets === 1 ? 'conjunto' : 'conjuntos'}${c.media?.kind ? ` · ${c.media.kind === 'video' ? 'vídeo' : 'imagem'}` : ''}`
  }
  const detail = (c: Creative) => <Detail ads={c.ads.map((a) => a.id)} currency={currency} title={c.media?.title} body={c.media?.body} />

  return (
    <div className="space-y-5" aria-busy={loading}>
      {error && <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 px-4 py-3 text-sm text-bad">{error}</p>}
      <section className="card grid gap-3 p-4 md:grid-cols-3 md:px-5">
        <div className="md:col-span-2 xl:col-span-1"><Picker label="Oferta:" all="Todas" value={offer} options={data.offers.map((o) => ({ id: o, name: o }))} onChange={(v) => { setOffer(v); setCampaign(''); setAdset(''); setAd('') }} /></div>
        <div className="segmented md:ml-auto xl:col-span-2" role="group" aria-label="Métricas">
          {(['offer', 'traffic'] as const).map((m) => <button key={m} aria-pressed={mode === m} onClick={() => changeMode(m)} className={`segment ${mode === m ? 'bg-accent font-medium text-white hover:text-white' : ''}`}><Icon name={m === 'offer' ? 'offers' : 'up'} className="hidden h-4 w-4 sm:block" />{MODES[m].label}</button>)}
        </div>
        <Picker label="Campanhas:" all="Todas" value={campaign} options={options(all, (a) => a.campaignId, (a) => a.campaign)} onChange={(v) => { setCampaign(v); setAdset(''); setAd('') }} />
        <Picker label="Conjuntos:" all="Todos" value={adset} options={options(all.filter((a) => !campaign || a.campaignId === campaign), (a) => a.adsetId, (a) => a.adset)} onChange={(v) => { setAdset(v); setAd('') }} />
        <Picker label="Anúncios:" all="Todos" value={ad} options={options(all.filter((a) => (!campaign || a.campaignId === campaign) && (!adset || a.adsetId === adset)), (a) => a.id, (a) => a.name)} onChange={setAd} />
      </section>

      <dl className={`grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-4 2xl:grid-cols-8 ${loading ? 'opacity-50' : ''}`}>
        {cards.map((m) => (
          <div key={m} className="min-w-0 bg-panel px-4 py-3" title={METRICS[m]!.hint}>
            <dt className="truncate text-sm text-muted">{METRICS[m]!.label}{m === 'hook' ? ' médio' : m === 'retention' ? ' média' : ''}</dt>
            <dd className={`mt-0.5 truncate text-lg font-semibold tabular-nums ${tone(m, totals[m])}`}>{show(m, totals[m], currency)}</dd>
            <dd className="truncate text-xs tabular-nums text-muted">{data.length === 1 ? 'Dia anterior' : `${data.length} dias antes`}: {data.previous.length ? show(m, before[m], currency) : '—'}</dd>
          </div>
        ))}
      </dl>

      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto font-semibold">{offer ? 'Melhores criativos da oferta' : 'Melhores criativos'} <span className="font-normal text-muted">{num(rows.length)}</span></h2>
        <select aria-label="Ordenar criativos" value={sort} onChange={(e) => setSort(e.target.value as Metric)} className="field">{[...new Set([...columns, ...cards])].map((m) => <option key={m} value={m}>Ordenar por {METRICS[m]!.label}</option>)}</select>
        <Toggle label="Exibição" value={view} onChange={(v) => setView(v as typeof view)} items={[['grid', 'Grade', 'grid'], ['list', 'Lista', 'list']]} />
        <Toggle label="Tipo" value={kind} onChange={(v) => setKind(v as typeof kind)} items={[['', 'Todos'], ['video', 'Vídeo'], ['image', 'Imagem']]} />
      </div>
      {mediaError && <p className="text-sm text-warn">A Meta limitou as consultas e algumas imagens não carregaram. Os números estão corretos. Abra a tela de novo em alguns minutos.</p>}

      {rows.length === 0 ? <div className="card px-6 py-12 text-center text-sm text-muted">{all.length ? 'Nenhum criativo com esses filtros.' : 'Nenhum anúncio com gasto ou venda no período.'}</div>
        : view === 'grid' ? (
          <>
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
              {shown.map((c) => (
                <li key={c.key}>
                  <button aria-expanded={open === c.key} onClick={() => toggle(c.key)} className={`card block h-full w-full overflow-hidden text-left transition-colors hover:border-brand ${open === c.key ? 'border-brand' : ''}`}>
                    <Thumb media={c.media} className="aspect-square w-full" />
                    <span className="block p-4">
                      <span className="block truncate font-medium" title={c.name}>{c.name}</span>
                      <span className="mt-1 flex items-baseline justify-between gap-3 tabular-nums"><span className={`text-lg font-semibold ${tone('profit', c.profit)}`}>{money(c.profit, currency)}</span><span className="text-sm text-muted">{show('roas', c.roas, currency)}</span></span>
                      <span className="mt-3 grid grid-cols-3 gap-2 text-sm tabular-nums">{small.map((m) => <span key={m} className="min-w-0"><span className="block truncate text-xs text-muted">{METRICS[m]!.label}</span><span className="block truncate">{show(m, c[m], currency)}</span></span>)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {opened && (
              <section ref={panel} className="card sticky bottom-20 z-10 max-h-[70dvh] overflow-y-auto p-4 shadow-2xl md:bottom-4 md:p-5" aria-label={opened.name}>
                <div className="mb-4 flex items-start gap-3"><div className="min-w-0 flex-1"><h3 className="truncate font-semibold">{opened.name}</h3><p className="text-sm text-muted">{summary(opened)}</p></div><button onClick={() => setOpen('')} aria-label="Fechar" className="btn px-2.5"><Icon name="close" /></button></div>
                {detail(opened)}
              </section>
            )}
          </>
        ) : (
          <div className="card overflow-x-auto [container-type:inline-size]">
            <table className="w-full min-w-[1080px] text-sm tabular-nums">
              <thead className="text-xs text-muted"><tr className="border-b border-line">
                <th className="px-4 py-3 text-left font-normal">Criativo</th>
                {columns.map((m) => <th key={m} aria-sort={sort === m ? (low ? 'ascending' : 'descending') : undefined} className="px-3 py-3 text-right font-normal"><button title={METRICS[m]!.hint} onClick={() => setSort(m)} className={`hover:text-fg ${sort === m ? 'font-semibold text-fg' : ''}`}>{METRICS[m]!.label}</button></th>)}
                <th className="px-3 py-3 text-left font-normal">Tendência</th><th className="px-4 py-3 text-left font-normal">Texto</th>
              </tr></thead>
              <tbody>
                {shown.map((c, i) => (
                  <Fragment key={c.key}>
                    <tr onClick={() => toggle(c.key)} className={`cursor-pointer border-b border-line/60 hover:bg-panel-2 ${open === c.key ? 'bg-panel-2' : ''}`}>
                      <td className="px-4 py-2.5"><button aria-expanded={open === c.key} onClick={(e) => { e.stopPropagation(); toggle(c.key) }} className="flex w-64 items-center gap-3 text-left">
                        <Icon name="chevron" className={`h-4 w-4 text-muted transition-transform ${open === c.key ? 'rotate-180' : ''}`} /><span className="w-5 text-muted">{i + 1}</span>
                        <Thumb media={c.media} small className="h-10 w-10 shrink-0 rounded-md" />
                        <span className="min-w-0"><span className="block truncate font-medium" title={c.name}>{c.name}</span><span className="block truncate text-xs text-muted">{summary(c)}</span></span>
                      </button></td>
                      {columns.map((m) => <td key={m} className={`whitespace-nowrap px-3 text-right ${m === 'profit' ? 'font-semibold' : ''} ${tone(m, c[m])}`}>{show(m, c[m], currency)}</td>)}
                      <td className="px-3"><Trend days={c.days} /></td>
                      <td className="px-4 py-2"><span className="block w-56 text-xs">{c.media?.title && <span className="block truncate font-medium">{c.media.title}</span>}<span className="line-clamp-2 text-muted">{c.media?.body || (c.media?.title ? '' : '—')}</span></span></td>
                    </tr>
                    {open === c.key && <tr className="border-b border-line"><td colSpan={columns.length + 3} className="p-0"><div className="sticky left-0 w-[100cqw] bg-ink p-4 md:p-5">{detail(c)}</div></td></tr>}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      {rows.length > limit && <button onClick={() => setLimit(limit + 24)} className="btn mx-auto flex">Mostrar mais {num(Math.min(24, rows.length - limit))}</button>}
      <p className="text-xs text-muted">Toque em um criativo para ver a evolução e as alterações. Anúncios com a mesma imagem ou vídeo aparecem juntos. Vendas sem anúncio identificado não entram nesta tela.</p>
    </div>
  )
}

function Toggle({ label, value, items, onChange }: { label: string; value: string; items: [string, string, ('grid' | 'list')?][]; onChange: (v: string) => void }) {
  return (
    <div role="group" aria-label={label} className="segmented">
      {items.map(([id, name, icon]) => <button key={id} aria-pressed={value === id} onClick={() => onChange(id)} className={`segment ${value === id ? 'bg-panel-2 font-medium text-fg' : ''}`}>{icon && <Icon name={icon} />}{name}</button>)}
    </div>
  )
}

function Thumb({ media, className, small }: { media: Media | null; className: string; small?: boolean }) {
  const [broken, setBroken] = useState('')
  const src = media?.image && media.image !== broken ? media.image : null
  return (
    <span className={`relative grid place-items-center overflow-hidden bg-ink text-muted ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {src ? <img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(src)} className="absolute inset-0 h-full w-full object-cover" /> : <Icon name="creatives" className={small ? 'h-4 w-4' : 'h-8 w-8'} />}
      {media?.kind === 'video' && !small && <span className="absolute bottom-3 left-3 flex items-center gap-1 rounded-md bg-ink/80 px-2 py-1 text-xs text-fg"><Icon name="play" className="h-3 w-3" />Vídeo</span>}
    </span>
  )
}

function Trend({ days }: { days: number[] | null }) {
  if (!days || !days.some(Boolean)) return <span className="text-muted">—</span>
  const max = Math.max(...days, 0), min = Math.min(...days, 0), span = max - min || 1
  const y = (v: number) => 2 + (1 - (v - min) / span) * 24
  return (
    <svg viewBox="0 0 88 28" className="h-7 w-[88px]" role="img" aria-label="Lucro por dia no período">
      <line x1="0" x2="88" y1={y(0)} y2={y(0)} stroke="var(--line)" />
      <polyline fill="none" stroke="var(--brand)" strokeWidth="1.5" strokeLinejoin="round" points={days.map((v, i) => `${(i / Math.max(1, days.length - 1)) * 86 + 1},${y(v)}`).join(' ')} />
    </svg>
  )
}
