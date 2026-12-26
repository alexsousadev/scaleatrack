import type { AdRow, AdRowPatch } from './types'
import { cachedJson } from '../../../components/ui/cached-json'
import type { Media } from '../../../components/features/ad-thumb'
import { matchesMetricFilter, metricValue, type MetricFilter } from '../../../../lib/metric-thresholds'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '../../../components/ui/ui'
import { LevelId, LEVELS } from './columns'
import { childLevel } from './helpers'

export function useTableData({ offer, dashboardId }: { offer: string; dashboardId: string }) {
  const query = useQuery()
  const [level, setLevel] = useState<LevelId>('campaign')
  const [trail, setTrail] = useState<{ level: LevelId; id: string; name: string }[]>([])
  const [status, setStatus] = useState('')
  const [search, setSearch] = useState('')
  const [metricFilter, setMetricFilter] = useState<MetricFilter>({ metric: '', band: '' })
  const [sortField, setSortField] = useState<string>('spend')
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc')
  const [rows, setRows] = useState<AdRow[]>([])
  const [loading, setLoading] = useState(true)
  const [media, setMedia] = useState<Record<string, Media>>({})
  /** Trocas feitas aqui, ate a lista vir de novo do servidor. */
  const [changed, setChanged] = useState<Record<string, AdRowPatch>>({})
  const [selected, setSelected] = useState<Set<string>>(new Set())

  useEffect(() => {
    if (!query) return
    let latest = 0
    const load = (force = false) => {
      const request = ++latest
      setLoading(true)
      const parent = trail[trail.length - 1]
      const parentQuery = parent ? `&parentId=${encodeURIComponent(parent.id)}` : ''
      cachedJson(`/api/metrics/adobjects?${query}&level=${level}${parentQuery}${offer ? `&offer=${encodeURIComponent(offer)}` : ''}`, (j, fresh) => {
          if (request === latest) { setRows(j.results || []); setLoading(false); if (fresh) setChanged({}) }
        }, { force })
        .catch((e) => console.error('Falha ao carregar anuncios', e))
        .finally(() => { if (request === latest) setLoading(false) })
    }
    load()
    const sync = () => load(true)
    window.addEventListener('scaletrack:meta-sync', sync)
    return () => {
      latest = -1
      window.removeEventListener('scaletrack:meta-sync', sync)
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
      if (sortField === 'name') {
        const na = String(a.name || '')
        const nb = String(b.name || '')
        return sortOrder === 'asc' ? na.localeCompare(nb) : nb.localeCompare(na)
      }

      let va: number
      let vb: number
      if (sortField === 'bid') {
        va = Number(a.budget || a.bidAmount || 0)
        vb = Number(b.budget || b.bidAmount || 0)
      } else {
        va = Number((a as Record<string, unknown>)[sortField] || 0)
        vb = Number((b as Record<string, unknown>)[sortField] || 0)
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

  function drill(row: AdRow) {
    const nextLevel = childLevel(level)
    if (!nextLevel) return
    setTrail([...trail, { level, id: row.id, name: row.name }])
    setLevel(nextLevel)
  }
  const picked = filtered.filter((r) => selected.has(r.id) && String(r.ownStatus || r.status) === 'ACTIVE')
  const savedBudget = picked.reduce((sum, r) => sum + Number(r.dailyBudget || 0), 0)
  const saved = savedBudget > 0 ? { value: savedBudget, label: 'em orçamento diário' } : { value: picked.reduce((sum, r) => sum + Number(r.spend || 0), 0), label: 'de gasto no período (o orçamento fica em outro nível)' }

  function backTo(index: number) {
    const nextTrail = trail.slice(0, index + 1)
    setTrail(nextTrail)
    setLevel(childLevel(nextTrail[nextTrail.length - 1].level) || 'campaign')
  }

  function resetToCampaigns() {
    setTrail([])
    setLevel('campaign')
  }
  return { level, setLevel, trail, setTrail, status, setStatus, search, setSearch, metricFilter, setMetricFilter, sortField, sortOrder, rows, loading, changed, setChanged, selected, setSelected, media, filtered, handleSort, totals, current, parent, goToLevel, drill, backTo, resetToCampaigns, picked, saved }
}
