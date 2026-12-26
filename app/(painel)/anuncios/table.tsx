'use client'

import { toCsv } from '@/lib/csv'
import Link from 'next/link'
import { cachedJson, clearCachedJson } from '../../components/ui/cached-json'
import Thumb, { type Media } from '../../components/features/ad-thumb'
import Icon from '../../components/ui/icons'
import MetricGuide from '../../components/ui/metric-guide'
import { matchesMetricFilter, metricClass, metricValue, type MetricFilter } from '../../../lib/metric-thresholds'
import { useEffect, useMemo, useRef, useState } from 'react'
import AdPreview, { type PreviewTarget } from './preview'
import { decimal, Empty, Loading, Modal, money, num, ratio, usePanel, useQuery } from '../../components/ui/ui'

type LevelId = 'account' | 'campaign' | 'adset' | 'ad'

const LEVELS = [
  { id: 'account', label: 'Contas', title: 'Contas' },
  { id: 'campaign', label: 'Campanhas', title: 'Campanhas' },
  { id: 'adset', label: 'Conjuntos', title: 'Conjuntos' },
  { id: 'ad', label: 'Anúncios', title: 'Anúncios' },
] satisfies { id: LevelId; label: string; title: string }[]

const STATUS_OPTIONS = [
  { id: '', label: 'Todos' },
  { id: 'ACTIVE', label: 'Ligados' },
  { id: 'PAUSED', label: 'Desligados' },
  { id: 'red', label: 'No vermelho' },
  { id: 'sales', label: 'Com venda' },
  { id: 'pending', label: 'Com pendente' },
  { id: 'refused', label: 'Com recusa' },
  { id: 'spend', label: 'Com gasto no período' },
]

type ColumnKey =
  | 'bid'
  | 'spend'
  | 'sales'
  | 'pendingSales'
  | 'refusedSales'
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
  | 'frequency'
  | 'assisted'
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
  { key: 'refusedSales', label: 'Recusadas', defaultVisible: true },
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
  { key: 'frequency', label: 'Frequência', defaultVisible: true },
  { key: 'assisted', label: 'Assistiu', defaultVisible: false },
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

const STORAGE_KEY = 'scaletrack_ad_columns_v3'
const PREV_STORAGE_KEY = 'scaletrack_ad_columns_v2'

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
    const prev = localStorage.getItem(PREV_STORAGE_KEY)
    if (prev) {
      const parsed = JSON.parse(prev)
      if (Array.isArray(parsed) && parsed.length > 0) {
        if (!parsed.includes('refusedSales')) {
          const next = [...parsed]
          const afterPending = next.indexOf('pendingSales')
          const afterSales = next.indexOf('sales')
          if (afterPending >= 0) next.splice(afterPending + 1, 0, 'refusedSales')
          else if (afterSales >= 0) next.splice(afterSales + 1, 0, 'refusedSales')
          else next.push('refusedSales')
          return next
        }
        return parsed
      }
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
  if (r.spend > 0 && r.approvedOrders === 0) {
    if (Number(r.refusedOrders || 0) > 0) return { label: 'Teve recusa', cls: 'text-warn' }
    if (Number(r.pendingOrders || 0) > 0) return { label: 'Teve pendente', cls: 'text-warn' }
    return { label: 'Matar', cls: 'text-bad' }
  }
  if (r.profit < 0) return { label: 'No vermelho', cls: 'text-bad' }
  return { label: 'Segurar', cls: 'text-muted' }
}

function childLevel(level: LevelId): LevelId | null {
  if (level === 'account') return 'campaign'
  if (level === 'campaign') return 'adset'
  if (level === 'adset') return 'ad'
  return null
}

function bidOrBudgetLabel(r: any, currency: string, edit?: (kind: 'budget' | 'bid') => void) {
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

export default function MetaTable({ offer, onStatusChange }: { offer: string; onStatusChange?: () => void }) {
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
  // Lista ou grade (cards com o criativo grande). Lembra a escolha.
  const [view, setView] = useState<'list' | 'grid'>('list')
  useEffect(() => { if (localStorage.getItem('scaletrack:meta-view') === 'grid') setView('grid') }, [])
  const pickView = (v: 'list' | 'grid') => { setView(v); try { localStorage.setItem('scaletrack:meta-view', v) } catch {} }

  // Personalizacao de colunas
  const [visibleColumns, setVisibleColumns] = useState<ColumnKey[]>(getInitialColumns)
  const [modalOpen, setModalOpen] = useState(false)
  const [preview, setPreview] = useState<PreviewTarget | null>(null)
  const [media, setMedia] = useState<Record<string, Media>>({})
  /** Trocas feitas aqui, ate a lista vir de novo do servidor. */
  const [changed, setChanged] = useState<Record<string, Record<string, any>>>({})
  const [switching, setSwitching] = useState<Set<string>>(new Set())
  const [asking, setAsking] = useState<any>(null)
  const [copying, setCopying] = useState<any>(null)
  const [notice, setNotice] = useState<{ text: string; bad?: boolean; undo?: any } | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [pausing, setPausing] = useState(false)
  const [editing, setEditing] = useState<{ row: any; kind: 'budget' | 'bid'; from: number; text: string; saving: boolean; error: string } | null>(null)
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
      cachedJson(`/api/metrics/adobjects?${query}&level=${level}${parentQuery}${offer ? `&offer=${encodeURIComponent(offer)}` : ''}`, (j, fresh) => {
          if (request === latest) { setRows(j.results || []); setLoading(false); if (fresh) setChanged({}) }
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
  useEffect(() => { setSelected(new Set()) }, [level, trail, offer, query])

  const filtered = useMemo(() => {
    let list = rows.map((r) => ({ ...r, ...changed[r.id], connect: metricValue(r, 'connect'), conversion: metricValue(r, 'conversion'), icRate: metricValue(r, 'icRate') })).filter((r) => matchesMetricFilter(r, metricFilter)).filter((r) => {
      if (status === 'red') return r.profit < 0 || (r.spend > 0 && r.approvedOrders === 0)
      if (status === 'sales') return r.approvedOrders > 0
      if (status === 'pending') return r.pendingOrders > 0
      if (status === 'refused') return Number(r.refusedOrders || 0) > 0
      if (status === 'spend') return r.spend > 0
      if (status) return String(r.status || '').toUpperCase().includes(status)
      return true
    })

    if (search.trim()) {
      const q = search.trim().toLowerCase()
      list = list.filter((r) => {
        const name = String(r.name || '').toLowerCase()
        const acc = String(r.accountName || '').toLowerCase()
        const id = String(r.id || '').toLowerCase()
        const campId = String(r.campaignId || '').toLowerCase()
        const adsetId = String(r.adsetId || '').toLowerCase()
        return name.includes(q) || acc.includes(q) || id.includes(q) || campId.includes(q) || adsetId.includes(q)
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
  }, [rows, changed, status, search, sortField, sortOrder, metricFilter])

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
          acc.refused += Number(r.refusedOrders || 0)
          acc.impressions += Number(r.impressions || 0)
          acc.reach += Number(r.reach || 0)
          acc.assisted += Number(r.assisted || 0)
          acc.clicks += Number(r.clicks || 0)
          acc.visits += Number(r.visits || 0)
          acc.ic += Number(r.ic || 0)
          return acc
        },
        { spend: 0, revenue: 0, profit: 0, sales: 0, pending: 0, refused: 0, impressions: 0, reach: 0, assisted: 0, clicks: 0, visits: 0, ic: 0 }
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

  function notifyStatusChange() {
    clearCachedJson('/api/metrics/campaigns')
    clearCachedJson('/api/metrics/summary')
    clearCachedJson('/api/offers/results')
    onStatusChange?.()
  }

  async function turn(row: any, on: boolean) {
    setAsking(null)
    setNotice(null)
    setSwitching((s) => new Set(s).add(row.id))
    const res = await fetch('/api/ads/status', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dashboardId, id: row.id, on }) }).catch(() => null)
    const j = await res?.json().catch(() => null)
    if (res?.ok && j) {
      setChanged((c) => ({ ...c, [row.id]: { ...c[row.id], ownStatus: j.status, status: j.effective } }))
      setNotice({ text: `${row.name}: ${on ? 'ligado' : 'desligado'} na Meta.`, undo: on ? undefined : row })
      notifyStatusChange()
    } else setNotice({ bad: true, text: `${row.name}: nada mudou. ${[j?.error || 'A Meta não respondeu.', j?.help].filter(Boolean).join(' ')}` })
    setSwitching((s) => { const next = new Set(s); next.delete(row.id); return next })
  }

  async function duplicate(row: any, budget: string, mode: 'paused' | 'tomorrow') {
    const cents = budget.trim() ? Math.round(Number(budget.replace(',', '.')) * 100) : null
    if (cents != null && !(cents > 0)) { setNotice({ bad: true, text: 'Orçamento inválido.' }); return }
    setCopying(null)
    setNotice({ text: `Duplicando ${row.name}...` })
    const res = await fetch('/api/ads/duplicate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dashboardId, id: row.id, budgetCents: cents, mode }) }).catch(() => null)
    const j = await res?.json().catch(() => null)
    if (res?.ok && j) setNotice({ text: `${row.name} duplicado${mode === 'tomorrow' ? ' e agendado para 00:00 de amanhã' : ' (pausado)'}.${j.budget === 'failed' ? ' A cópia foi criada, mas o orçamento não pôde ser alterado.' : ''} Aparece na tabela após a próxima sincronização.` })
    else setNotice({ bad: true, text: `${row.name}: não duplicou. ${[j?.error || 'A Meta não respondeu.', j?.help].filter(Boolean).join(' ')}` })
  }

  const parseCents = (text: string) => {
    const n = Number(text.trim().replace(/\./g, '').replace(',', '.'))
    return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0
  }

  function startEdit(row: any, kind: 'budget' | 'bid') {
    const from = kind === 'bid' ? Number(row.bidAmount) : Number(row.budget || row.dailyBudget || row.lifetimeBudget)
    setNotice(null)
    setEditing({ row, kind, from, text: decimal(from / 100, 2), saving: false, error: '' })
  }

  async function saveEdit() {
    if (!editing) return
    const to = parseCents(editing.text)
    if (!to) { setEditing({ ...editing, error: 'Informe um valor maior que zero.' }); return }
    if (to === editing.from) { setEditing(null); return }
    setEditing({ ...editing, saving: true, error: '' })
    const { row, kind } = editing
    const res = await fetch('/api/ads/amount', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dashboardId, id: row.id, kind, value: to }) }).catch(() => null)
    const j = await res?.json().catch(() => null)
    if (res?.ok && j) {
      const patch = kind === 'bid' ? { bidAmount: j.to } : { budget: j.to, ...(Number(row.lifetimeBudget) > 0 ? { lifetimeBudget: j.to } : { dailyBudget: j.to }) }
      setChanged((c) => ({ ...c, [row.id]: { ...c[row.id], ...patch } }))
      setEditing(null)
      setNotice({ text: `${row.name}: ${kind === 'bid' ? 'lance' : 'orçamento'} de ${money(j.from, row.accountCurrency || currency)} para ${money(j.to, row.accountCurrency || currency)} na Meta.` })
    } else setEditing({ ...editing, saving: false, error: [j?.error || 'A Meta não respondeu.', j?.help].filter(Boolean).join(' ') })
  }

  const picked = filtered.filter((r) => selected.has(r.id) && String(r.ownStatus || r.status) === 'ACTIVE')
  const savedBudget = picked.reduce((sum, r) => sum + Number(r.dailyBudget || 0), 0)
  const saved = savedBudget > 0 ? { value: savedBudget, label: 'em orçamento diário' } : { value: picked.reduce((sum, r) => sum + Number(r.spend || 0), 0), label: 'de gasto no período (o orçamento fica em outro nível)' }

  async function pauseSelected() {
    const ids = picked.map((r) => String(r.id)).slice(0, 50)
    setSwitching((s) => new Set([...s, ...ids]))
    setNotice(null)
    const res = await fetch('/api/ads/status', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dashboardId, ids, on: false }) }).catch(() => null)
    const j = await res?.json().catch(() => null)
    const results: { id: string; ok: boolean; status?: string; effective?: string; error?: string }[] = res?.ok && j?.results ? j.results : []
    setChanged((c) => ({ ...c, ...Object.fromEntries(results.filter((x) => x.ok).map((x) => [x.id, { ...c[x.id], ownStatus: x.status, status: x.effective }])) }))
    if (res?.ok && results.some((x) => x.ok)) notifyStatusChange()
    const failed = results.filter((x) => !x.ok)
    setNotice(res?.ok
      ? failed.length
        ? { bad: true, text: `${results.length - failed.length} de ${results.length} desligados. ${failed.length} não mudou: ${failed[0].error}` }
        : { text: `${results.length} ${results.length === 1 ? 'item desligado' : 'itens desligados'} na Meta.` }
      : { bad: true, text: `Nada mudou. ${[j?.error || 'A Meta não respondeu.', j?.help].filter(Boolean).join(' ')}` })
    setSwitching((s) => { const next = new Set(s); ids.forEach((id) => next.delete(id)); return next })
    setSelected(new Set())
    setPausing(false)
  }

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
    const headers = ['nome', ...(level !== 'account' ? ['conta'] : []), 'status', ...visibleColumns]
    const body = filtered.map((r) => {
      const line: any[] = [r.name, ...(level !== 'account' ? [r.accountName || ''] : []), r.status || '']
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
          case 'refusedSales':
            line.push(r.refusedOrders || 0)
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
          case 'frequency':
            line.push(r.frequency == null ? '' : r.frequency.toFixed(2))
            break
          case 'assisted':
            line.push(r.assisted || 0)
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
    const csv = toCsv([headers, ...body])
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
              <button onClick={() => backTo(index)} className="text-muted hover:text-fg max-w-md truncate" title={item.name}>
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
          <input type="search" aria-label="Buscar" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Nome, conta, oferta ou ID" className="field w-full pl-9" />
        </div>
        <button onClick={openCustomizeModal} className="btn"><Icon name="columns" /> Colunas</button>
        <button onClick={exportCsv} className="btn"><Icon name="download" /> Exportar</button>
        {level !== 'account' && (
          <div className="segmented" role="radiogroup" aria-label="Visualização">
            <button role="radio" aria-checked={view === 'list'} onClick={() => pickView('list')} className="segment"><Icon name="list" className="h-4 w-4" /> Lista</button>
            <button role="radio" aria-checked={view === 'grid'} onClick={() => pickView('grid')} className="segment"><Icon name="grid" className="h-4 w-4" /> Grade</button>
          </div>
        )}
        <p role="status" className="text-sm text-muted sm:ml-auto">
          {filtered.length === rows.length ? num(rows.length) : `${num(filtered.length)} de ${num(rows.length)}`} {current.title.toLowerCase()}{parent ? ` em ${parent.name}` : ''}
        </p>
      </div>

      <div role="radiogroup" aria-label="Status" className="scroll-fade -mx-4 flex gap-2 overflow-x-auto px-4 py-0.5 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0">
        {STATUS_OPTIONS.map((o) => (
          <button key={o.id} role="radio" aria-checked={status === o.id} onClick={() => setStatus(o.id)}
                  className={`h-9 shrink-0 rounded-full border px-3 text-sm transition-colors md:h-8 ${status === o.id ? 'border-brand bg-brand/15 text-fg' : 'border-line text-muted hover:text-fg'}`}>{o.label}</button>
        ))}
      </div>

      {notice && (
        <div role={notice.bad ? 'alert' : 'status'} className={`flex flex-wrap items-center gap-3 rounded-lg border px-4 py-2.5 text-sm ${notice.bad ? 'border-bad/40 bg-bad/10 text-bad' : 'border-line bg-panel-2'}`}>
          <span className="min-w-0 flex-1">{notice.text}</span>
          {notice.undo && <button type="button" onClick={() => turn(notice.undo, true)} className="btn">Desfazer</button>}
          <button type="button" onClick={() => setNotice(null)} aria-label="Fechar aviso" className="rounded-md p-1 text-muted hover:text-fg"><Icon name="close" className="h-4 w-4" /></button>
        </div>
      )}
      {picked.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-panel-2 px-4 py-2.5 text-sm">
          <span className="min-w-0 flex-1">{picked.length} {picked.length === 1 ? 'ligado selecionado' : 'ligados selecionados'}</span>
          <button type="button" onClick={() => setSelected(new Set())} className="btn">Limpar</button>
          <button type="button" onClick={() => setPausing(true)} disabled={picked.length > 50} title={picked.length > 50 ? 'Máximo de 50 por vez' : undefined} className="btn btn-danger">Pausar selecionados</button>
        </div>
      )}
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
      ) : view === 'grid' && level !== 'account' ? (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {filtered.map((r) => {
            const on = String(r.ownStatus || r.status) === 'ACTIVE'
            const live = r.status === 'ACTIVE'
            const m = media[r.id] ?? null
            const stat = (label: string, value: React.ReactNode, cls = '') => <div className="min-w-0"><div className="text-[11px] text-muted">{label}</div><div className={`truncate font-semibold tabular-nums ${cls}`}>{value}</div></div>
            return (
              <li key={r.id} className={`card flex flex-col overflow-hidden ${live ? '' : 'opacity-70'}`}>
                <button type="button" onClick={() => open(r)} aria-label={`Ver criativo de ${r.name}`} className="relative block aspect-square w-full bg-ink">
                  <Thumb media={m} className="h-full w-full object-contain" />
                  {Number(m?.total) > 1 && <span className="absolute right-2 top-2 rounded-full bg-accent px-2 text-xs font-medium leading-5 text-white">{m!.total} anúncios</span>}
                </button>
                <div className="flex flex-1 flex-col gap-3 p-3">
                  <div className="flex items-start gap-2">
                    <Power on={on} live={live} busy={switching.has(r.id)} locked={['ARCHIVED', 'DELETED'].includes(r.status) || !r.ownStatus} name={r.name} onToggle={() => (on ? void turn(r, false) : setAsking(r))} />
                    <div className="min-w-0 flex-1">
                      <button type="button" onClick={() => (childLevel(level) ? drill(r) : open(r))} className="block w-full break-words text-left text-sm font-medium leading-snug hover:underline" title={r.name}>{r.name}</button>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs">
                        <span className={live ? 'text-good' : 'text-muted'}>{switching.has(r.id) ? 'Salvando...' : statusLabel(r.status)}</span>
                        {r.accountName && <span className="truncate rounded bg-ink/80 px-1.5 py-0.5 text-[11px] text-muted">{r.accountName}</span>}
                        {Number(r.refusedOrders || 0) > 0 && <span className="rounded bg-warn/15 px-1.5 py-0.5 text-[11px] font-medium text-warn">{num(r.refusedOrders)} {Number(r.refusedOrders) === 1 ? 'recusada' : 'recusadas'}</span>}
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-x-3 gap-y-2 text-sm">
                    {stat('Gasto', money(r.spend, currency))}
                    {stat('Vendas', num(r.approvedOrders))}
                    {stat('Lucro', money(r.profit, currency), r.profit >= 0 ? 'text-good' : 'text-bad')}
                    {stat('Faturamento', money(r.revenue, currency))}
                    {stat('ROAS', ratio(r.roas), metricClass('roas', r.roas))}
                    {stat('CPA', r.cpa == null ? '-' : money(r.cpa, currency))}
                    {stat('CTR', pct(r.ctr), metricClass('ctr', r.ctr))}
                    {stat('CPC', r.cpc == null ? '-' : money(r.cpc, currency), metricClass('cpc', r.cpc))}
                    {stat('IC', num(r.ic))}
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
      ) : (
        <div tabIndex={0} role="region" aria-label={`Tabela de ${current.title.toLowerCase()}`} className="card max-h-[75dvh] overflow-auto">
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
                {isCol('refusedSales') && <Th field="refusedOrders" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>Recusadas</Th>}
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
                {isCol('frequency') && <Th field="frequency" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>Frequência</Th>}
                {isCol('assisted') && <Th field="assisted" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>Assistiu</Th>}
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
                const on = String(r.ownStatus || r.status) === 'ACTIVE'
                const live = level === 'account' || r.status === 'ACTIVE'
                return (
                  <tr
                    key={r.id}
                    onClick={() => drill(r)}
                    className={`group ${childLevel(level) ? 'cursor-pointer' : ''} ${live ? '' : 'text-muted [&>td:not(:first-child)]:opacity-60'}`}
                  >
                    <td className="sticky left-0 z-10 border-b border-line/60 bg-panel px-4 py-2.5 group-hover:bg-panel-2">
                      <div className="flex min-w-[220px] max-w-[260px] items-center gap-2 sm:min-w-[300px] sm:max-w-[360px] md:min-w-[420px] md:max-w-[520px] md:gap-2.5 lg:min-w-[460px] lg:max-w-[560px]">
                        {level !== 'account' && <input type="checkbox" checked={selected.has(r.id)} onClick={(e) => e.stopPropagation()} onChange={(e) => setSelected((s) => { const n = new Set(s); if (e.target.checked) n.add(r.id); else n.delete(r.id); return n })} aria-label={`Selecionar ${r.name}`} className="h-4 w-4 shrink-0" />}
                        {level === 'account' ? <span className={`h-2 w-2 shrink-0 rounded-full ${r.status === 'ACTIVE' ? 'bg-good' : 'bg-line'}`} /> : (
                          <Power on={on} live={live} busy={switching.has(r.id)} locked={['ARCHIVED', 'DELETED'].includes(r.status) || !r.ownStatus} name={r.name} onToggle={() => (on ? void turn(r, false) : setAsking(r))} />
                        )}
                        <div className="min-w-0 flex-1">
                          {childLevel(level)
                            ? <button type="button" className="block w-full whitespace-normal break-words [overflow-wrap:anywhere] text-left font-medium leading-snug hover:underline" title={r.name}>{r.name}</button>
                            : <button type="button" onClick={() => open(r)} className="block w-full whitespace-normal break-words [overflow-wrap:anywhere] text-left font-medium leading-snug hover:underline" title={r.name}>{r.name}</button>}
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs">
                            <span className={live && level !== 'account' ? 'text-good' : 'text-muted'}>{switching.has(r.id) ? 'Salvando...' : statusLabel(r.status)}</span>
                            {level !== 'account' && r.accountName && (
                              <span className="inline-flex max-w-[220px] items-center truncate rounded bg-ink/80 px-1.5 py-0.5 text-[11px] text-muted" title={`Conta: ${r.accountName}`}>
                                {r.accountName}
                              </span>
                            )}
                            {Number(r.refusedOrders || 0) > 0 && (
                              <span className="inline-flex items-center rounded bg-warn/15 px-1.5 py-0.5 text-[11px] font-medium text-warn" title={`Tentativas recusadas no checkout (${money(r.refusedRevenue, currency)}) — indica interesse no anúncio`}>
                                {num(r.refusedOrders)} {Number(r.refusedOrders) === 1 ? 'recusada' : 'recusadas'}
                              </span>
                            )}
                          </div>
                        </div>
                        {level !== 'account' && (
                          <button type="button" onClick={(e) => { e.stopPropagation(); open(r) }} aria-label={`Ver criativo de ${r.name}`} title={Number(media[r.id]?.total) > 1 ? `${media[r.id].total} anúncios. Clique para ver` : 'Ver criativo'} className="relative shrink-0">
                            <Thumb media={media[r.id] ?? null} small className="h-10 w-10 rounded-md border border-line" />
                            {Number(media[r.id]?.total) > 1 && <span className="absolute -bottom-1 -right-1.5 rounded-full bg-accent px-1.5 text-[11px] font-medium leading-4 tabular-nums text-white">{media[r.id].total}</span>}
                          </button>
                        )}
                        {level !== 'account' && (
                          <div className="hidden shrink-0 items-center gap-0.5 md:flex">
                            {(level === 'campaign' || level === 'adset') && <button type="button" onClick={(e) => { e.stopPropagation(); setCopying(r) }} aria-label={`Duplicar ${r.name}`} title="Duplicar" disabled={['ARCHIVED', 'DELETED'].includes(r.status)} className="grid h-8 w-8 place-items-center rounded-md text-muted hover:bg-ink hover:text-fg disabled:opacity-40"><Icon name="copy" /></button>}
                            <button type="button" onClick={(e) => { e.stopPropagation(); open(r) }} aria-label={`Ver anúncio de ${r.name}`} title="Ver anúncio" className="grid h-8 w-8 place-items-center rounded-md text-muted hover:bg-ink hover:text-fg"><Icon name="eye" /></button>
                          </div>
                        )}
                      </div>
                    </td>
                    {isCol('bid') && <Td muted={Number(r.bidAmount || r.budget || 0) <= 0}>{bidOrBudgetLabel(r, r.accountCurrency || currency, (level === 'campaign' || level === 'adset') && r.ownStatus ? (kind) => startEdit(r, kind) : undefined)}</Td>}
                    {isCol('spend') && <Td>{money(r.spend, currency)}</Td>}
                    {isCol('sales') && <Td>{num(r.approvedOrders)}</Td>}
                    {isCol('pendingSales') && <Td cls={r.pendingOrders > 0 ? 'text-warn' : ''}>{num(r.pendingOrders)}</Td>}
                    {isCol('refusedSales') && (
                      <td
                        className={`whitespace-nowrap border-b border-line/60 px-4 py-2.5 text-right group-hover:bg-panel-2 ${Number(r.refusedOrders || 0) > 0 ? 'font-medium text-warn' : ''}`}
                        title={Number(r.refusedOrders || 0) > 0 ? `Tentativas recusadas (${money(r.refusedRevenue, currency)}) — não entra no lucro` : undefined}
                      >
                        {num(r.refusedOrders)}
                      </td>
                    )}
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
                    {isCol('frequency') && <Td cls={r.frequency > 2.5 ? 'font-semibold text-bad' : ''}>{r.frequency == null ? '-' : decimal(r.frequency, 2)}</Td>}
                    {isCol('assisted') && <Td muted={!r.assisted}>{num(r.assisted)}</Td>}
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
                {isCol('refusedSales') && <Td cls={totals.refused > 0 ? 'text-warn' : ''}>{num(totals.refused)}</Td>}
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
                {isCol('frequency') && <Td cls={totals.reach > 0 && totals.impressions / totals.reach > 2.5 ? 'font-semibold text-bad' : ''}>{totals.reach > 0 ? decimal(totals.impressions / totals.reach, 2) : '-'}</Td>}
                {isCol('assisted') && <Td>{num(totals.assisted)}</Td>}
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

      {asking && (
        <Modal title={`Ligar ${level === 'campaign' ? 'a campanha' : level === 'adset' ? 'o conjunto' : 'o anúncio'}?`} description={asking.name} onClose={() => setAsking(null)}
               footer={<><button type="button" onClick={() => setAsking(null)} className="btn">Cancelar</button><button type="button" onClick={() => turn(asking, true)} className="btn btn-primary">Ligar agora</button></>}>
          <p className="text-sm text-muted">A Meta volta a gastar a verba na hora{Number(asking.budget) > 0 ? `: ${money(asking.budget, asking.accountCurrency || currency)}${Number(asking.dailyBudget) > 0 ? ' por dia' : ' no total'}` : ''}.</p>
        </Modal>
      )}
      {pausing && (
        <Modal title={`Pausar ${picked.length} ${picked.length === 1 ? 'item' : 'itens'}?`} onClose={() => setPausing(false)}
               footer={<><button type="button" onClick={() => setPausing(false)} className="btn">Cancelar</button><button type="button" onClick={() => void pauseSelected()} className="btn btn-danger">Pausar agora</button></>}>
          <p className="text-sm text-muted">Você economiza {money(saved.value, picked[0]?.accountCurrency || currency)} {saved.label}. A Meta para de gastar na hora.</p>
        </Modal>
      )}
      {editing && (
        <Modal title={editing.kind === 'bid' ? 'Mudar o lance' : 'Mudar o orçamento'} description={editing.row.name} onClose={() => !editing.saving && setEditing(null)}
               footer={<><button type="button" onClick={() => setEditing(null)} disabled={editing.saving} className="btn">Cancelar</button><button type="button" onClick={() => void saveEdit()} disabled={editing.saving || !parseCents(editing.text)} className="btn btn-primary">{editing.saving ? 'Enviando...' : 'Confirmar e enviar'}</button></>}>
          <form onSubmit={(e) => { e.preventDefault(); void saveEdit() }} className="space-y-3">
            <label className="block text-sm">Novo valor{editing.kind === 'budget' ? (Number(editing.row.lifetimeBudget) > 0 ? ' (total)' : ' (por dia)') : ''}
              <input autoFocus inputMode="decimal" value={editing.text} onChange={(e) => setEditing({ ...editing, text: e.target.value, error: '' })} className="field mt-1 w-full tabular-nums" />
            </label>
            <p className="text-sm tabular-nums">
              {money(editing.from, editing.row.accountCurrency || currency)} <span className="text-muted">→</span> <strong>{parseCents(editing.text) ? money(parseCents(editing.text), editing.row.accountCurrency || currency) : '-'}</strong>
            </p>
            {editing.error && <p role="alert" className="text-sm text-bad">{editing.error}</p>}
          </form>
        </Modal>
      )}
      {copying && <DuplicateModal key={copying.id} row={copying} level={level} currency={copying.accountCurrency || currency} onClose={() => setCopying(null)} onSubmit={duplicate} />}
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
  ACTIVE: 'Ligado', PAUSED: 'Desligado', CAMPAIGN_PAUSED: 'Campanha desligada', ADSET_PAUSED: 'Conjunto desligado', ARCHIVED: 'Arquivado',
  DELETED: 'Excluído', IN_PROCESS: 'Em processamento', WITH_ISSUES: 'Com problemas', PENDING_REVIEW: 'Em análise', DISAPPROVED: 'Reprovado',
  PREAPPROVED: 'Pré-aprovado', PENDING_BILLING_INFO: 'Cobrança pendente',
}
/** Botao de ligar e desligar na Meta. Ligado sem veicular (campanha acima desligada, em analise) fica so com o contorno. */
function Power({ on, live, busy, locked, name, onToggle }: { on: boolean; live: boolean; busy: boolean; locked: boolean; name: string; onToggle: () => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={`${on ? 'Desligar' : 'Ligar'} ${name}`} title={locked ? 'Arquivado na Meta' : on ? 'Desligar na Meta' : 'Ligar na Meta'} disabled={busy || locked}
            onClick={(e) => { e.stopPropagation(); onToggle() }} className="-m-2 shrink-0 p-2 disabled:cursor-not-allowed disabled:opacity-40">
      <span className={`block h-5 w-9 rounded-full border p-0.5 transition-colors ${on ? live ? 'border-good bg-good' : 'border-good/70 bg-good/20' : 'border-muted/50 bg-ink'}`}>
        <span className={`block h-3.5 w-3.5 rounded-full transition-transform ${on ? 'translate-x-4 bg-white' : 'bg-muted'} ${busy ? 'animate-pulse' : ''}`} />
      </span>
    </button>
  )
}

function DuplicateModal({ row, level, currency, onClose, onSubmit }: { row: any; level: string; currency: string; onClose: () => void; onSubmit: (row: any, budget: string, mode: 'paused' | 'tomorrow') => void }) {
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
