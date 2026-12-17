'use client'

import Link from 'next/link'
import { cachedJson } from '../../components/cached-json'
import Thumb, { type Media } from '../../components/ad-thumb'
import Icon from '../../components/icons'
import MetricGuide from '../../components/metric-guide'
import { matchesMetricFilter, metricClass, metricValue, type MetricFilter } from '../../../lib/metric-thresholds'
import { useEffect, useMemo, useRef, useState } from 'react'
import AdPreview, { type PreviewTarget } from './preview'
import { decimal, Empty, Loading, Modal, money, num, ratio, usePanel, useQuery } from '../../components/ui'

type LevelId = 'account' | 'campaign' | 'adset' | 'ad'

const LEVELS = [
  { id: 'account', label: 'Contas', title: 'Contas' },
  { id: 'campaign', label: 'Campanhas', title: 'Campanhas' },
  { id: 'adset', label: 'Conjuntos', title: 'Conjuntos' },
  { id: 'ad', label: 'Anúncios', title: 'Anúncios' },
] satisfies { id: LevelId; label: string; title: string }[]

const STATUS_OPTIONS = [
  { id: '', label: 'Todos' },
  { id: 'ACTIVE', label: 'Ativos' },
  { id: 'PAUSED', label: 'Pausados' },
  { id: 'red', label: 'No vermelho' },
  { id: 'sales', label: 'Com venda' },
  { id: 'spend', label: 'Com gasto no período' },
]

type ColumnKey =
  | 'bid'
  | 'spend'
  | 'sales'
  | 'pendingSales'
  | 'revenue'
  | 'profit'
  | 'roas'
  | 'margin'
  | 'cpa'
  | 'arpu'
  | 'costPerIc'
  | 'cpc'
  | 'ctr'
  | 'connect'
  | 'conversion'
  | 'cpm'
  | 'impressions'
  | 'clicks'
  | 'visits'
  | 'ic'
  | 'icRate'
  | 'id'
  | 'campaignId'
  | 'adsetId'
  | 'adId'
  | 'verdict'

interface ColumnDef {
  key: ColumnKey
  label: string
  defaultVisible: boolean
}

const ALL_COLUMNS: ColumnDef[] = [
  { key: 'bid', label: 'Lance', defaultVisible: true },
  { key: 'spend', label: 'Gasto', defaultVisible: true },
  { key: 'sales', label: 'Vendas', defaultVisible: true },
  { key: 'pendingSales', label: 'Vendas Pendentes', defaultVisible: true },
  { key: 'revenue', label: 'Faturamento', defaultVisible: true },
  { key: 'profit', label: 'Lucro', defaultVisible: true },
  { key: 'roas', label: 'ROAS', defaultVisible: true },
  { key: 'margin', label: 'Margem', defaultVisible: false },
  { key: 'cpa', label: 'CPA', defaultVisible: true },
  { key: 'arpu', label: 'ARPU', defaultVisible: true },
  { key: 'costPerIc', label: 'Custo por IC', defaultVisible: false },
  { key: 'cpc', label: 'CPC', defaultVisible: true },
  { key: 'ctr', label: 'CTR', defaultVisible: false },
  { key: 'cpm', label: 'CPM', defaultVisible: true },
  { key: 'impressions', label: 'Impressões', defaultVisible: true },
  { key: 'clicks', label: 'Cliques no link', defaultVisible: true },
  { key: 'visits', label: 'Visitas', defaultVisible: true },
  { key: 'ic', label: 'IC', defaultVisible: false },
  { key: 'connect', label: 'Connect', defaultVisible: false },
  { key: 'conversion', label: 'Conv.', defaultVisible: false },
  { key: 'icRate', label: 'IC.Check', defaultVisible: false },
  { key: 'id', label: 'ID', defaultVisible: false },
  { key: 'campaignId', label: 'ID Campanha', defaultVisible: false },
  { key: 'adsetId', label: 'ID Conjunto', defaultVisible: false },
  { key: 'adId', label: 'ID Anúncio', defaultVisible: false },
  { key: 'verdict', label: 'Veredito', defaultVisible: true },
]

const STORAGE_KEY = 'scaletrack_ad_columns_v2'

function getInitialColumns(): ColumnKey[] {
  if (typeof window === 'undefined') {
    return ALL_COLUMNS.filter((c) => c.defaultVisible).map((c) => c.key)
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed) && parsed.length > 0) return parsed
    }
  } catch {}
  return ALL_COLUMNS.filter((c) => c.defaultVisible).map((c) => c.key)
}

function pct(v: number | null | undefined) {
  if (v == null) return '-'
  return `${decimal(v * 100, 2)}%`
}

function verdict(r: any) {
  if (r.decision) {
    const d = String(r.decision).toLowerCase()
    let cls = 'text-muted'
    if (d.includes('pausar') || d.includes('matar') || d.includes('vermelho')) cls = 'text-bad'
    else if (d.includes('manter') || d.includes('escalar')) cls = 'text-good'
    else if (d.includes('teste') || d.includes('observar')) cls = 'text-warn'
    return { label: r.decision, cls }
  }
  if (r.approvedOrders > 0 && r.profit > 0) return { label: 'Escalar', cls: 'text-good' }
  if (r.spend > 0 && r.approvedOrders === 0) return { label: 'Matar', cls: 'text-bad' }
  if (r.profit < 0) return { label: 'No vermelho', cls: 'text-bad' }
  return { label: 'Segurar', cls: 'text-muted' }
}

function childLevel(level: LevelId): LevelId | null {
  if (level === 'account') return 'campaign'
  if (level === 'campaign') return 'adset'
  if (level === 'adset') return 'ad'
  return null
}

function bidOrBudgetLabel(r: any, currency: string) {
  const budget = Number(r.budget || r.dailyBudget || r.lifetimeBudget || 0)
  if (budget > 0) {
    const kind = Number(r.lifetimeBudget || 0) > 0 ? 'Total' : 'Diário'
    return (
      <div>
        <div>{money(budget, currency)}</div>
        <div className="text-xs text-muted">{kind}</div>
      </div>
    )
  }
  if (r.bidAmount && r.bidAmount > 0) {
    const strat = r.bidStrategy ? r.bidStrategy.replace(/_/g, ' ').toLowerCase() : 'Lance'
    return (
      <div>
        <div>{money(r.bidAmount, currency)}</div>
        <div className="text-xs text-muted">{strat}</div>
      </div>
    )
  }
  return <span className="text-muted">-</span>
}

export default function MetaTable({ offer }: { offer: string }) {
  const query = useQuery()
  const { currency, dashboardId } = usePanel()
  const [level, setLevel] = useState<LevelId>('campaign')
  const [trail, setTrail] = useState<{ level: LevelId; id: string; name: string }[]>([])
  const [status, setStatus] = useState('')
  const [search, setSearch] = useState('')
  const [metricFilter, setMetricFilter] = useState<MetricFilter>({ metric: '', band: '' })
  const [sortField, setSortField] = useState<string>('spend')
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc')
  const [rows, setRows] = useState<any[]>([])
  const [loading, setLoading] = useState(true)

  // Personalizacao de colunas
  const [visibleColumns, setVisibleColumns] = useState<ColumnKey[]>(getInitialColumns)
  const [modalOpen, setModalOpen] = useState(false)
  const [preview, setPreview] = useState<PreviewTarget | null>(null)
  const [media, setMedia] = useState<Record<string, Media>>({})
  const [tempColumns, setTempColumns] = useState<ColumnKey[]>(visibleColumns)

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(visibleColumns))
    } catch {}
  }, [visibleColumns])

  useEffect(() => {
    if (!query) return
    let latest = 0
    const load = () => {
      const request = ++latest
      setLoading(true)
      const parent = trail[trail.length - 1]
      const parentQuery = parent ? `&parentId=${encodeURIComponent(parent.id)}` : ''
      cachedJson(`/api/metrics/adobjects?${query}&level=${level}${parentQuery}${offer ? `&offer=${encodeURIComponent(offer)}` : ''}`, (j) => {
          if (request === latest) { setRows(j.results || []); setLoading(false) }
        })
        .catch((e) => console.error('Falha ao carregar anuncios', e))
        .finally(() => { if (request === latest) setLoading(false) })
    }
    load()
    window.addEventListener('scaletrack:meta-sync', load)
    return () => {
      latest = -1
      window.removeEventListener('scaletrack:meta-sync', load)
    }
  }, [query, level, trail, offer])

  const filtered = useMemo(() => {
    let list = rows.map((r) => ({ ...r, connect: metricValue(r, 'connect'), conversion: metricValue(r, 'conversion'), icRate: metricValue(r, 'icRate') })).filter((r) => matchesMetricFilter(r, metricFilter)).filter((r) => {
      if (status === 'red') return r.profit < 0 || (r.spend > 0 && r.approvedOrders === 0)
      if (status === 'sales') return r.approvedOrders > 0
      if (status === 'spend') return r.spend > 0
      if (status) return String(r.status || '').toUpperCase().includes(status)
      return true
    })

    if (search.trim()) {
      const q = search.trim().toLowerCase()
      list = list.filter((r) => {
        const name = String(r.name || '').toLowerCase()
        const id = String(r.id || '').toLowerCase()
        const campId = String(r.campaignId || '').toLowerCase()
        const adsetId = String(r.adsetId || '').toLowerCase()
        return name.includes(q) || id.includes(q) || campId.includes(q) || adsetId.includes(q)
      })
    }

    return [...list].sort((a, b) => {
      let va: any = a[sortField]
      let vb: any = b[sortField]

      if (sortField === 'name') {
        va = String(a.name || '')
        vb = String(b.name || '')
        return sortOrder === 'asc' ? va.localeCompare(vb) : vb.localeCompare(va)
      }

      if (sortField === 'bid') {
        va = Number(a.budget || a.bidAmount || 0)
        vb = Number(b.budget || b.bidAmount || 0)
      } else {
        va = Number(va || 0)
        vb = Number(vb || 0)
      }

      return sortOrder === 'asc' ? va - vb : vb - va
    })
  }, [rows, status, search, sortField, sortOrder, metricFilter])

  // Miniaturas das linhas na tela, uma vez cada. Campanha e conjunto mostram o primeiro anuncio.
  const asked = useRef(new Set<string>())
  useEffect(() => {
    const ids = level !== 'account' && !loading ? filtered.slice(0, 150).map((r) => String(r.id)).filter((id) => !asked.current.has(id)) : []
    if (!ids.length) return
    ids.forEach((id) => asked.current.add(id))
    for (let i = 0; i < ids.length; i += 50) {
      fetch('/api/creatives/media', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dashboardId, level, ads: ids.slice(i, i + 50) }) })
        .then((r) => (r.ok ? r.json() : null)).then((j) => { if (j) setMedia((m) => ({ ...m, ...j.media })) }).catch(() => {})
    }
  }, [level, loading, filtered, dashboardId])

  function handleSort(field: string) {
    if (sortField === field) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortField(field)
      setSortOrder('desc')
    }
  }

  const totals = useMemo(
    () =>
      filtered.reduce(
        (acc, r) => {
          acc.spend += Number(r.spend || 0)
          acc.revenue += Number(r.revenue || 0)
          acc.profit += Number(r.profit || 0)
          acc.sales += Number(r.approvedOrders || 0)
          acc.pending += Number(r.pendingOrders || 0)
          acc.impressions += Number(r.impressions || 0)
          acc.clicks += Number(r.clicks || 0)
          acc.visits += Number(r.visits || 0)
          acc.ic += Number(r.ic || 0)
          return acc
        },
        { spend: 0, revenue: 0, profit: 0, sales: 0, pending: 0, impressions: 0, clicks: 0, visits: 0, ic: 0 }
      ),
    [filtered]
  )

  const current = LEVELS.find((l) => l.id === level) || LEVELS[1]
  const parent = trail[trail.length - 1]

  function goToLevel(nextLevel: LevelId) {
    setLevel(nextLevel)
    setTrail([])
  }

  function drill(row: any) {
    const nextLevel = childLevel(level)
    if (!nextLevel) return
    setTrail([...trail, { level, id: row.id, name: row.name }])
    setLevel(nextLevel)
  }

  const open = (row: any) => { if (level !== 'account') setPreview({ id: String(row.id), level, name: row.name }) }

  function backTo(index: number) {
    const nextTrail = trail.slice(0, index + 1)
    setTrail(nextTrail)
    setLevel(childLevel(nextTrail[nextTrail.length - 1].level) || 'campaign')
  }

  function resetToCampaigns() {
    setTrail([])
    setLevel('campaign')
  }

  function openCustomizeModal() {
    setTempColumns([...visibleColumns])
    setModalOpen(true)
  }

  function toggleColumnTemp(key: ColumnKey) {
    setTempColumns((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]))
  }

  function saveCustomColumns() {
    setVisibleColumns(tempColumns)
    setModalOpen(false)
  }

  function exportCsv() {
    const headers = ['nome', 'status', ...visibleColumns]
    const body = filtered.map((r) => {
      const line: any[] = [r.name, r.status || '']
      visibleColumns.forEach((k) => {
        switch (k) {
          case 'bid':
            line.push(r.bidAmount ? (r.bidAmount / 100).toFixed(2) : (Number(r.budget || 0) / 100).toFixed(2))
            break
          case 'spend':
            line.push((Number(r.spend || 0) / 100).toFixed(2))
            break
          case 'sales':
            line.push(r.approvedOrders || 0)
            break
          case 'pendingSales':
            line.push(r.pendingOrders || 0)
            break
          case 'revenue':
            line.push((Number(r.revenue || 0) / 100).toFixed(2))
            break
          case 'profit':
            line.push((Number(r.profit || 0) / 100).toFixed(2))
            break
          case 'roas':
            line.push(r.roas == null ? '' : r.roas.toFixed(2))
            break
          case 'margin':
            line.push(r.margin == null ? '' : (r.margin * 100).toFixed(2))
            break
          case 'cpa':
            line.push(r.cpa == null ? '' : (Number(r.cpa) / 100).toFixed(2))
            break
          case 'arpu':
            line.push(r.arpu == null ? '' : (Number(r.arpu) / 100).toFixed(2))
            break
          case 'costPerIc':
            line.push(r.costPerIc == null ? '' : (Number(r.costPerIc) / 100).toFixed(2))
            break
          case 'cpc':
            line.push(r.cpc == null ? '' : (Number(r.cpc) / 100).toFixed(2))
            break
          case 'ctr':
            line.push(r.ctr == null ? '' : (r.ctr * 100).toFixed(2))
            break
          case 'cpm':
            line.push(r.cpm == null ? '' : (Number(r.cpm) / 100).toFixed(2))
            break
          case 'impressions':
            line.push(r.impressions || 0)
            break
          case 'clicks':
            line.push(r.clicks || 0)
            break
          case 'visits':
            line.push(r.visits || 0)
            break
          case 'ic':
            line.push(r.ic || 0)
            break
          case 'connect':
          case 'conversion':
          case 'icRate':
            line.push(r[k] == null ? '' : (r[k] * 100).toFixed(2))
            break
          case 'id':
            line.push(r.id || '')
            break
          case 'campaignId':
            line.push(r.campaignId || '')
            break
          case 'adsetId':
            line.push(r.adsetId || '')
            break
          case 'adId':
            line.push(r.adId || '')
            break
          case 'verdict':
            line.push(verdict(r).label)
            break
          default:
            line.push('')
        }
      })
      return line
    })
    const csv = [headers, ...body].map((line) => line.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${level}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const isCol = (key: ColumnKey) => visibleColumns.includes(key)

  return (
    <div className="space-y-4">
      <div className="tabs" role="tablist" aria-label="Nível">
        {LEVELS.map((l) => (
          <button key={l.id} role="tab" aria-selected={level === l.id} onClick={() => goToLevel(l.id)} className="tab">
            {l.label}
          </button>
        ))}
      </div>

      {(trail.length > 0 || level !== 'campaign') && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <button onClick={resetToCampaigns} className="text-muted hover:text-fg">
            Campanhas
          </button>
          {trail.map((item, index) => (
            <span key={`${item.level}:${item.id}`} className="flex items-center gap-2">
              <span className="text-muted">/</span>
              <button onClick={() => backTo(index)} className="text-muted hover:text-fg max-w-[260px] truncate">
                {item.name}
              </button>
            </span>
          ))}
          <span className="text-muted">/</span>
          <span className="text-fg">{current.title}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-72">
          <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input type="search" aria-label="Buscar" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Nome, oferta ou ID" className="field w-full pl-9" />
        </div>
        <button onClick={openCustomizeModal} className="btn"><Icon name="columns" /> Colunas</button>
        <button onClick={exportCsv} className="btn"><Icon name="download" /> Exportar</button>
        <p role="status" className="text-sm text-muted sm:ml-auto">
          {filtered.length === rows.length ? num(rows.length) : `${num(filtered.length)} de ${num(rows.length)}`} {current.title.toLowerCase()}{parent ? ` em ${parent.name}` : ''}
        </p>
      </div>

      <div role="radiogroup" aria-label="Status" className="-mx-4 flex gap-2 overflow-x-auto px-4 py-0.5 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0">
        {STATUS_OPTIONS.map((o) => (
          <button key={o.id} role="radio" aria-checked={status === o.id} onClick={() => setStatus(o.id)}
                  className={`h-9 shrink-0 rounded-full border px-3 text-sm transition-colors md:h-8 ${status === o.id ? 'border-brand bg-brand/15 text-fg' : 'border-line text-muted hover:text-fg'}`}>{o.label}</button>
        ))}
      </div>

      <MetricGuide onApply={(filter) => {
        setMetricFilter(filter)
        setVisibleColumns((cols) => Array.from(new Set([...cols, 'ctr', 'cpc', 'connect', 'icRate', 'conversion', 'roas'])) as ColumnKey[])
      }} />

      {loading ? (
        <Loading rows={6} />
      ) : filtered.length === 0 ? (
        <Empty>{rows.length
          ? 'Nenhum resultado com esses filtros.'
          : <>Nenhum dado nesse período. Confira se as contas estão ativas em <Link href="/integracoes" className="text-brand hover:underline">Integrações</Link> e clique em Atualizar.</>}
        </Empty>
      ) : (
        <div className="card max-h-[75dvh] overflow-auto">
          <table className="w-full border-separate border-spacing-0 text-sm">
            <thead>
              <tr>
                <Th align="left" field="name" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>
                  {current.title.slice(0, -1) || 'Nome'}
                </Th>
                {isCol('bid') && <Th field="bid" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>Orçamento / Lance</Th>}
                {isCol('spend') && <Th field="spend" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>Gasto</Th>}
                {isCol('sales') && <Th field="approvedOrders" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>Vendas</Th>}
                {isCol('pendingSales') && <Th field="pendingOrders" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>Vendas Pend.</Th>}
                {isCol('revenue') && <Th field="revenue" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>Faturamento</Th>}
                {isCol('profit') && <Th field="profit" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>Lucro</Th>}
                {isCol('roas') && <Th field="roas" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>ROAS</Th>}
                {isCol('margin') && <Th field="margin" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>Margem</Th>}
                {isCol('cpa') && <Th field="cpa" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>CPA</Th>}
                {isCol('arpu') && <Th field="arpu" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>ARPU</Th>}
                {isCol('costPerIc') && <Th field="costPerIc" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>Custo por IC</Th>}
                {isCol('cpc') && <Th field="cpc" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>CPC</Th>}
                {isCol('ctr') && <Th field="ctr" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>CTR</Th>}
                {isCol('cpm') && <Th field="cpm" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>CPM</Th>}
                {isCol('impressions') && <Th field="impressions" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>Impressões</Th>}
                {isCol('clicks') && <Th field="clicks" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>Cliques no link</Th>}
                {isCol('visits') && <Th field="visits" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>Visitas</Th>}
                {isCol('ic') && <Th field="ic" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>IC</Th>}
                {isCol('connect') && <Th field="connect" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>Connect</Th>}
                {isCol('conversion') && <Th field="conversion" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>Conv.</Th>}
                {isCol('icRate') && <Th field="icRate" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>IC.Check</Th>}
                {isCol('id') && <Th field="id" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>ID</Th>}
                {isCol('campaignId') && <Th field="campaignId" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>ID Campanha</Th>}
                {isCol('adsetId') && <Th field="adsetId" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>ID Conjunto</Th>}
                {isCol('adId') && <Th field="adId" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>ID Anúncio</Th>}
                {isCol('verdict') && <Th field="verdict">Veredito</Th>}
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => {
                const v = verdict(r)
                return (
                  <tr
                    key={r.id}
                    onClick={() => drill(r)}
                    className={`group ${childLevel(level) ? 'cursor-pointer' : ''}`}
                  >
                    <td className="sticky left-0 z-10 border-b border-line/60 bg-panel px-4 py-2.5 group-hover:bg-panel-2">
                      <div className="flex w-40 items-center gap-3 md:w-64">
                        <span className={`h-2 w-2 shrink-0 rounded-full ${r.status === 'ACTIVE' ? 'bg-good' : 'bg-line'}`} />
                        <div className="min-w-0 flex-1">
                          {childLevel(level)
                            ? <button className="block max-w-full truncate text-left font-medium hover:underline" title={r.name}>{r.name}</button>
                            : <button type="button" onClick={() => open(r)} className="block max-w-full truncate text-left font-medium hover:underline" title={r.name}>{r.name}</button>}
                          <div className="text-xs text-muted">{statusLabel(r.status)}</div>
                        </div>
                        {level !== 'account' && (
                          <button type="button" onClick={(e) => { e.stopPropagation(); open(r) }} aria-label={`Ver criativo de ${r.name}`} title={Number(media[r.id]?.total) > 1 ? `${media[r.id].total} anúncios. Clique para ver` : 'Ver criativo'} className="relative shrink-0">
                            <Thumb media={media[r.id] ?? null} small className="h-10 w-10 rounded-md border border-line" />
                            {Number(media[r.id]?.total) > 1 && <span className="absolute -bottom-1 -right-1.5 rounded-full bg-accent px-1.5 text-[11px] font-medium leading-4 tabular-nums text-white">{media[r.id].total}</span>}
                          </button>
                        )}
                        {level !== 'account' && <button type="button" onClick={(e) => { e.stopPropagation(); open(r) }} aria-label={`Ver anúncio de ${r.name}`} title="Ver anúncio" className="-my-1 hidden h-9 w-9 shrink-0 place-items-center rounded-md text-muted hover:bg-ink hover:text-fg md:grid"><Icon name="eye" /></button>}
                      </div>
                    </td>
                    {isCol('bid') && <Td muted={Number(r.bidAmount || r.budget || 0) <= 0}>{bidOrBudgetLabel(r, r.accountCurrency || currency)}</Td>}
                    {isCol('spend') && <Td>{money(r.spend, currency)}</Td>}
                    {isCol('sales') && <Td>{num(r.approvedOrders)}</Td>}
                    {isCol('pendingSales') && <Td>{num(r.pendingOrders)}</Td>}
                    {isCol('revenue') && <Td>{money(r.revenue, currency)}</Td>}
                    {isCol('profit') && <Td cls={r.profit >= 0 ? 'text-good' : 'text-bad'}>{money(r.profit, currency)}</Td>}
                    {isCol('roas') && <Td cls={metricClass('roas', r.roas)}>{ratio(r.roas)}</Td>}
                    {isCol('margin') && <Td cls={r.margin != null && r.margin >= 0 ? 'text-good' : 'text-bad'}>{pct(r.margin)}</Td>}
                    {isCol('cpa') && <Td>{r.cpa == null ? '-' : money(r.cpa, currency)}</Td>}
                    {isCol('arpu') && <Td>{r.arpu == null ? '-' : money(r.arpu, currency)}</Td>}
                    {isCol('costPerIc') && <Td>{r.costPerIc == null ? '-' : money(r.costPerIc, currency)}</Td>}
                    {isCol('cpc') && <Td cls={metricClass('cpc', r.cpc)}>{r.cpc == null ? '-' : money(r.cpc, currency)}</Td>}
                    {isCol('ctr') && <Td cls={metricClass('ctr', r.ctr)}>{pct(r.ctr)}</Td>}
                    {isCol('cpm') && <Td>{r.cpm == null ? '-' : money(r.cpm, currency)}</Td>}
                    {isCol('impressions') && <Td>{num(r.impressions)}</Td>}
                    {isCol('clicks') && <Td>{num(r.clicks)}</Td>}
                    {isCol('visits') && <Td>{num(r.visits)}</Td>}
                    {isCol('ic') && <Td>{num(r.ic)}</Td>}
                    {isCol('connect') && <Td cls={metricClass('connect', r.connect)}>{pct(r.connect)}</Td>}
                    {isCol('conversion') && <Td cls={metricClass('conversion', r.conversion)}>{pct(r.conversion)}</Td>}
                    {isCol('icRate') && <Td cls={metricClass('icRate', r.icRate)}>{pct(r.icRate)}</Td>}
                    {isCol('id') && <Td muted><span className="font-mono text-xs">{r.id}</span></Td>}
                    {isCol('campaignId') && <Td muted><span className="font-mono text-xs">{r.campaignId || '-'}</span></Td>}
                    {isCol('adsetId') && <Td muted><span className="font-mono text-xs">{r.adsetId || '-'}</span></Td>}
                    {isCol('adId') && <Td muted><span className="font-mono text-xs">{r.adId || '-'}</span></Td>}
                    {isCol('verdict') && <Td cls={v.cls}>{v.label}</Td>}
                  </tr>
                )
              })}
            </tbody>
            <tfoot className="sticky bottom-0 z-20 font-semibold">
              <tr className="[&>td]:border-b-0 [&>td]:border-t [&>td]:border-line [&>td]:bg-panel-2">
                <td className="sticky left-0 z-10 px-4 py-2.5">Total</td>
                {isCol('bid') && <Td muted>-</Td>}
                {isCol('spend') && <Td>{money(totals.spend, currency)}</Td>}
                {isCol('sales') && <Td>{num(totals.sales)}</Td>}
                {isCol('pendingSales') && <Td>{num(totals.pending)}</Td>}
                {isCol('revenue') && <Td>{money(totals.revenue, currency)}</Td>}
                {isCol('profit') && <Td cls={totals.profit >= 0 ? 'text-good' : 'text-bad'}>{money(totals.profit, currency)}</Td>}
                {isCol('roas') && <Td cls={metricClass('roas', totals.spend > 0 ? totals.revenue / totals.spend : null)}>{totals.spend > 0 ? ratio(totals.revenue / totals.spend) : '-'}</Td>}
                {isCol('margin') && <Td>{totals.revenue > 0 ? pct(totals.profit / totals.revenue) : '-'}</Td>}
                {isCol('cpa') && <Td>{totals.sales > 0 ? money(Math.round(totals.spend / totals.sales), currency) : '-'}</Td>}
                {isCol('arpu') && <Td>{totals.visits > 0 ? money(Math.round(totals.revenue / totals.visits), currency) : totals.sales > 0 ? money(Math.round(totals.revenue / totals.sales), currency) : '-'}</Td>}
                {isCol('costPerIc') && <Td>{totals.ic > 0 ? money(Math.round(totals.spend / totals.ic), currency) : '-'}</Td>}
                {isCol('cpc') && <Td cls={metricClass('cpc', totals.clicks > 0 ? Math.round(totals.spend / totals.clicks) : null)}>{totals.clicks > 0 ? money(Math.round(totals.spend / totals.clicks), currency) : '-'}</Td>}
                {isCol('ctr') && <Td cls={metricClass('ctr', totals.impressions > 0 ? totals.clicks / totals.impressions : null)}>{totals.impressions > 0 ? pct(totals.clicks / totals.impressions) : '-'}</Td>}
                {isCol('cpm') && <Td>{totals.impressions > 0 ? money(Math.round((totals.spend / totals.impressions) * 1000), currency) : '-'}</Td>}
                {isCol('impressions') && <Td>{num(totals.impressions)}</Td>}
                {isCol('clicks') && <Td>{num(totals.clicks)}</Td>}
                {isCol('visits') && <Td>{num(totals.visits)}</Td>}
                {isCol('ic') && <Td>{num(totals.ic)}</Td>}
                {isCol('connect') && <Td cls={metricClass('connect', totals.clicks > 0 ? totals.visits / totals.clicks : null)}>{totals.clicks > 0 ? pct(totals.visits / totals.clicks) : '-'}</Td>}
                {isCol('conversion') && <Td cls={metricClass('conversion', totals.ic > 0 ? totals.sales / totals.ic : null)}>{totals.ic > 0 ? pct(totals.sales / totals.ic) : '-'}</Td>}
                {isCol('icRate') && <Td cls={metricClass('icRate', totals.visits > 0 ? totals.ic / totals.visits : null)}>{totals.visits > 0 ? pct(totals.ic / totals.visits) : '-'}</Td>}
                {isCol('id') && <Td muted>-</Td>}
                {isCol('campaignId') && <Td muted>-</Td>}
                {isCol('adsetId') && <Td muted>-</Td>}
                {isCol('adId') && <Td muted>-</Td>}
                {isCol('verdict') && <Td muted>-</Td>}
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {preview && <AdPreview key={preview.id} target={preview} onClose={() => setPreview(null)} />}
      {modalOpen && (
        <Modal title="Personalizar colunas" description="Escolha quais métricas aparecem na tabela." onClose={() => setModalOpen(false)}
               footer={<>
                 <button type="button" onClick={() => setModalOpen(false)} className="btn">Cancelar</button>
                 <button type="button" onClick={saveCustomColumns} className="btn btn-primary">Salvar</button>
               </>}>
          <div className="grid grid-cols-2 gap-x-4">
            {ALL_COLUMNS.map((col) => (
              <label key={col.key} className="flex min-h-10 cursor-pointer items-center gap-3 text-sm">
                <input type="checkbox" checked={tempColumns.includes(col.key)} onChange={() => toggleColumnTemp(col.key)} className="h-4 w-4 shrink-0" />
                {col.label}
              </label>
            ))}
          </div>
        </Modal>
      )}
    </div>
  )
}

const STATUS_LABELS: Record<string, string> = {
  ACTIVE: 'Ativo', PAUSED: 'Pausado', CAMPAIGN_PAUSED: 'Campanha pausada', ADSET_PAUSED: 'Conjunto pausado', ARCHIVED: 'Arquivado',
  DELETED: 'Excluído', IN_PROCESS: 'Em processamento', WITH_ISSUES: 'Com problemas', PENDING_REVIEW: 'Em análise', DISAPPROVED: 'Reprovado',
  PREAPPROVED: 'Pré-aprovado', PENDING_BILLING_INFO: 'Cobrança pendente',
}
const statusLabel = (status?: string | null) => (status ? STATUS_LABELS[status] || status : 'Sem status')

function Th({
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

function Td({ children, cls = '', muted }: { children: React.ReactNode; cls?: string; muted?: boolean }) {
  return <td className={`whitespace-nowrap border-b border-line/60 px-4 py-2.5 text-right group-hover:bg-panel-2 ${muted ? 'text-muted' : ''} ${cls}`}>{children}</td>
}
