import type { RawHourRow } from '@/lib/rules/hourly-schedule'
import { buildHourlySchedule, suggestScheduleRule, type DaypartId, type HourBucket } from '@/lib/rules/hourly-schedule'
import { useEffect, useMemo, useState } from 'react'
import { cachedJson } from '../../../components/ui/cached-json'
import { useQuery } from '../../../components/ui/ui'
import type { ViewMode } from './constants'

export type HeatCell = { dow: number; hour: number; profit?: number; sales?: number; revenue?: number; spend?: number }
export type ScheduleData = {
  currency?: string
  hours?: RawHourRow[]
  offers?: { id: string; name: string }[]
  summary?: { spend?: number }
  hourlySpend?: number
  tzOffset?: number
}

export function useSchedule({ data, offer }: { data: ScheduleData; offer: string }) {
  const query = useQuery()
  const currency = data.currency || 'BRL'
  const analysis = useMemo(() => buildHourlySchedule(data.hours || []), [data.hours])
  const suggestion = useMemo(() => suggestScheduleRule(analysis), [analysis])
  const selectedOfferId = useMemo(
    () => (offer ? (data.offers || []).find((o) => o.name === offer)?.id ?? null : null),
    [data.offers, offer],
  )
  const [userMode, setUserMode] = useState<ViewMode | null>(null)
  const [selectedShift, setSelectedShift] = useState<DaypartId | null>(null)
  const [activeHour, setActiveHour] = useState<number | null>(null)
  const [ruleModalOpen, setRuleModalOpen] = useState(false)

  const mode: ViewMode = userMode ?? (analysis.totalSpend > 0 ? 'profit' : 'sales')
  const missing = Number(data.summary?.spend || 0) - Number(data.hourlySpend || 0)

  const [heatCells, setHeatCells] = useState<{ key: string; cells: HeatCell[] } | null>(null)
  const [heatError, setHeatError] = useState('')
  const [activeCell, setActiveCell] = useState<{ name: string; dow: number; hour: number; cell?: HeatCell } | null>(null)
  const heatKey = `${query}|${offer}`

  useEffect(() => {
    if (mode !== 'heatmap' || !query) return
    let active = true
    const url = `/api/metrics/heatmap?${query}${offer ? `&offer=${encodeURIComponent(offer)}` : ''}`
    cachedJson(url, (j: { cells?: HeatCell[] }) => {
      if (!active) return
      setHeatCells({ key: heatKey, cells: j.cells || [] })
      setHeatError('')
    }).catch((e) => {
      if (active) setHeatError(e?.message || 'Não foi possível carregar o mapa semanal.')
    })
    return () => { active = false }
  }, [mode, query, offer, heatKey])

  const selectedDef = selectedShift ? analysis.dayparts.find((d) => d.id === selectedShift) ?? null : null
  const inSelectedShift = (h: number) => !selectedDef || (h >= selectedDef.startHour && h <= selectedDef.endHour)
  const focusedHour: HourBucket | null = activeHour != null ? analysis.hours[activeHour] ?? null : analysis.peakHours[0] ?? null

  const maxPosProfit = Math.max(0, ...analysis.hours.map((h) => Math.max(0, h.profit)))
  const maxNegProfit = Math.max(0, ...analysis.hours.map((h) => Math.max(0, -h.profit)))
  const maxRevenue = Math.max(0, ...analysis.hours.map((h) => h.revenue))
  const maxSpend = Math.max(0, ...analysis.hours.map((h) => h.spend))
  const maxSales = Math.max(0, ...analysis.hours.map((h) => h.sales))
  const hasAnyActivity = analysis.totalSales > 0 || analysis.totalRevenue > 0 || analysis.totalSpend > 0

  const heatMap = useMemo(
    () => new Map((heatCells?.key === heatKey ? heatCells.cells : []).map((c) => [`${c.dow}:${c.hour}`, c])),
    [heatCells, heatKey],
  )
  const heatMax = useMemo(
    () => Math.max(1, ...(heatCells?.key === heatKey ? heatCells.cells : []).map((c) => Math.abs(Number(c.profit || 0)))),
    [heatCells, heatKey],
  )
  return { data, offer, query, currency, analysis, suggestion, selectedOfferId, userMode, setUserMode, selectedShift, setSelectedShift, activeHour, setActiveHour, ruleModalOpen, setRuleModalOpen, mode, missing, heatCells, setHeatCells, heatError, setHeatError, activeCell, setActiveCell, heatKey, selectedDef, inSelectedShift, focusedHour, maxPosProfit, maxNegProfit, maxRevenue, maxSpend, maxSales, hasAnyActivity, heatMap, heatMax }
}
export type ScheduleCtx = ReturnType<typeof useSchedule>
