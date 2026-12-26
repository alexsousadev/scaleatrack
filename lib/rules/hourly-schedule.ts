import type { Level, RuleConfig } from './rule-config'

export type RawHourRow = {
  hour: number
  sales?: number
  pending?: number
  refused?: number
  revenue?: number
  spend?: number
  cost?: number
  profit?: number
}

export type HourBucket = {
  hour: number
  sales: number
  pending: number
  refused: number
  revenue: number
  spend: number
  cost: number
  profit: number
  roas: number | null
  shareSales: number
}

export type DaypartId = 'dawn' | 'morning' | 'afternoon' | 'night'
export type DaypartVerdict = 'keep' | 'watch' | 'pause' | 'idle'

export type DaypartSummary = {
  id: DaypartId
  label: string
  hoursLabel: string
  startHour: number
  endHour: number
  sales: number
  pending: number
  refused: number
  revenue: number
  spend: number
  cost: number
  profit: number
  roas: number | null
  shareSales: number
  shareSpend: number
  verdict: DaypartVerdict
}

export type ScheduleAnalysis = {
  hours: HourBucket[]
  dayparts: DaypartSummary[]
  totalSales: number
  totalRevenue: number
  totalSpend: number
  totalProfit: number
  bestDaypart: DaypartSummary | null
  worstDaypart: DaypartSummary | null
  peakHours: HourBucket[]
  keepRanges: string[]
  pauseRanges: string[]
}

export type ScheduleRuleSuggestion = {
  windowStart: number
  windowEnd: number
  windowLength: number
  windowLabel: string
  activateHour: number
  pauseHour: number
  inSales: number
  totalSales: number
  inSalesShare: number
  inRevenue: number
  inSpend: number
  inProfit: number
  inRoas: number | null
  outSales: number
  outSpend: number
  outProfit: number
  savedLoss: number
  hasSpendData: boolean
}

export const DAYPARTS: { id: DaypartId; label: string; hoursLabel: string; startHour: number; endHour: number }[] = [
  { id: 'dawn', label: 'Madrugada', hoursLabel: '00h–05h', startHour: 0, endHour: 5 },
  { id: 'morning', label: 'Manhã', hoursLabel: '06h–11h', startHour: 6, endHour: 11 },
  { id: 'afternoon', label: 'Tarde', hoursLabel: '12h–17h', startHour: 12, endHour: 17 },
  { id: 'night', label: 'Noite', hoursLabel: '18h–23h', startHour: 18, endHour: 23 },
]

const padHour = (h: number) => `${String(h).padStart(2, '0')}h`

/** Agrupa horas contiguas em faixas curtas: [6,7,8,9,14] -> ["06h–09h", "14h"]. */
export function formatHourRanges(hours: number[]): string[] {
  const unique = [...new Set(hours.map((h) => Math.trunc(h)).filter((h) => h >= 0 && h <= 23))].sort((a, b) => a - b)
  if (!unique.length) return []
  const ranges: string[] = []
  let start = unique[0]
  let end = unique[0]
  for (let i = 1; i < unique.length; i++) {
    const cur = unique[i]
    if (cur === end + 1) {
      end = cur
      continue
    }
    ranges.push(start === end ? padHour(start) : `${padHour(start)}–${padHour(end)}`)
    start = cur
    end = cur
  }
  ranges.push(start === end ? padHour(start) : `${padHour(start)}–${padHour(end)}`)
  return ranges
}

export function buildHourlySchedule(raw: RawHourRow[]): ScheduleAnalysis {
  const n = (v: unknown) => {
    const x = Number(v)
    return Number.isFinite(x) ? x : 0
  }

  const acc = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    sales: 0,
    pending: 0,
    refused: 0,
    revenue: 0,
    spend: 0,
    cost: 0,
  }))

  for (const row of raw || []) {
    const hour = Math.min(23, Math.max(0, Math.trunc(n(row?.hour))))
    const slot = acc[hour]
    slot.sales += n(row?.sales)
    slot.pending += n(row?.pending)
    slot.refused += n(row?.refused)
    slot.revenue += n(row?.revenue)
    slot.spend += n(row?.spend)
    slot.cost += n(row?.cost)
  }

  const totalSales = acc.reduce((sum, h) => sum + h.sales, 0)
  const totalRevenue = acc.reduce((sum, h) => sum + h.revenue, 0)
  const totalSpend = acc.reduce((sum, h) => sum + h.spend, 0)
  const totalCost = acc.reduce((sum, h) => sum + h.cost, 0)
  const totalProfit = totalRevenue - totalSpend - totalCost

  const hours: HourBucket[] = acc.map((h) => {
    const profit = h.revenue - h.spend - h.cost
    return {
      ...h,
      profit,
      roas: h.spend > 0 ? h.revenue / h.spend : null,
      shareSales: totalSales > 0 ? h.sales / totalSales : 0,
    }
  })

  const dayparts: DaypartSummary[] = DAYPARTS.map((def) => {
    const slice = hours.slice(def.startHour, def.endHour + 1)
    const sales = slice.reduce((sum, h) => sum + h.sales, 0)
    const pending = slice.reduce((sum, h) => sum + h.pending, 0)
    const refused = slice.reduce((sum, h) => sum + h.refused, 0)
    const revenue = slice.reduce((sum, h) => sum + h.revenue, 0)
    const spend = slice.reduce((sum, h) => sum + h.spend, 0)
    const cost = slice.reduce((sum, h) => sum + h.cost, 0)
    const profit = revenue - spend - cost
    const roas = spend > 0 ? revenue / spend : null

    let verdict: DaypartVerdict
    if (sales === 0 && spend === 0 && pending === 0 && refused === 0) verdict = 'idle'
    else if (sales > 0 && (spend === 0 || profit >= 0)) verdict = 'keep'
    else if (spend > 0 && profit < 0 && (sales === 0 || (roas != null && roas < 0.7))) verdict = 'pause'
    else verdict = 'watch'

    return {
      ...def,
      sales,
      pending,
      refused,
      revenue,
      spend,
      cost,
      profit,
      roas,
      shareSales: totalSales > 0 ? sales / totalSales : 0,
      shareSpend: totalSpend > 0 ? spend / totalSpend : 0,
      verdict,
    }
  })

  const bestDaypart =
    [...dayparts]
      .filter((d) => d.sales > 0)
      .sort((a, b) => b.sales - a.sales || b.profit - a.profit || b.revenue - a.revenue)[0] ?? null

  const worstDaypart =
    [...dayparts]
      .filter((d) => d.spend > 0 && d.profit < 0)
      .sort((a, b) => a.profit - b.profit || a.sales - b.sales)[0] ?? null

  const peakHours = [...hours]
    .filter((h) => h.sales > 0)
    .sort((a, b) => b.sales - a.sales || b.profit - a.profit || b.revenue - a.revenue)
    .slice(0, 3)

  const keepRanges = formatHourRanges(hours.filter((h) => h.sales > 0 && (h.spend === 0 || h.profit >= 0)).map((h) => h.hour))
  const pauseRanges = formatHourRanges(hours.filter((h) => h.spend > 0 && h.profit < 0 && h.sales === 0).map((h) => h.hour))

  return {
    hours,
    dayparts,
    totalSales,
    totalRevenue,
    totalSpend,
    totalProfit,
    bestDaypart,
    worstDaypart,
    peakHours,
    keepRanges,
    pauseRanges,
  }
}

const clampHour = (h: number) => ((Math.trunc(h) % 24) + 24) % 24

/** Hora local atual (0..23) no fuso da operacao. */
export function localHourNow(tzOffset: number, now = Date.now()): number {
  return new Date(now + tzOffset * 36e5).getUTCHours()
}

/** True quando a hora local esta fora da janela ativa [activateHour, pauseHour). */
export function isOutsideActiveWindow(localHour: number, activateHour: number, pauseHour: number): boolean {
  const h = clampHour(localHour)
  const on = clampHour(activateHour)
  const off = clampHour(pauseHour)
  if (on === off) return false
  const inside = on < off ? h >= on && h < off : h >= on || h < off
  return !inside
}

/** Encontra a janela contigua de horas que concentra vendas e lucro para sugerir ligar/pausar. */
export function suggestScheduleRule(analysis: ScheduleAnalysis): ScheduleRuleSuggestion | null {
  const { hours, totalSales, totalRevenue, totalSpend, totalProfit } = analysis
  if (totalSales === 0) return null
  const hasSpendData = totalSpend > 0
  if (!hasSpendData && totalSales < 2) return null

  type Candidate = {
    start: number
    len: number
    inSales: number
    inRevenue: number
    inSpend: number
    inProfit: number
    inSalesShare: number
    outSales: number
    outSpend: number
    outProfit: number
  }

  let best: Candidate | null = null
  const maxLen = hasSpendData ? 16 : 12

  for (let start = 0; start < 24; start++) {
    if (hours[start].sales <= 0) continue
    let inSales = 0
    let inRevenue = 0
    let inSpend = 0
    let inProfit = 0

    for (let len = 1; len <= maxLen; len++) {
      const idx = (start + len - 1) % 24
      const h = hours[idx]
      inSales += h.sales
      inRevenue += h.revenue
      inSpend += h.spend
      inProfit += h.profit

      // Uma janela com ponta sem venda sempre perde para a versao mais enxuta.
      if (h.sales <= 0) continue

      const inSalesShare = inSales / totalSales
      const outSales = totalSales - inSales
      const outSpend = totalSpend - inSpend
      const outProfit = totalProfit - inProfit

      if (hasSpendData) {
        if (inSalesShare < 0.6 || outProfit >= 0) continue
        if (inSales < 2 && outProfit > -1000) continue
      } else {
        if (inSalesShare < 0.75) continue
      }

      const cand: Candidate = {
        start,
        len,
        inSales,
        inRevenue,
        inSpend,
        inProfit,
        inSalesShare,
        outSales,
        outSpend,
        outProfit,
      }

      if (!best) {
        best = cand
        continue
      }

      if (hasSpendData) {
        const better =
          cand.inProfit > best.inProfit ||
          (cand.inProfit === best.inProfit && cand.inSalesShare > best.inSalesShare) ||
          (cand.inProfit === best.inProfit && cand.inSalesShare === best.inSalesShare && cand.len < best.len) ||
          (cand.inProfit === best.inProfit && cand.inSalesShare === best.inSalesShare && cand.len === best.len && cand.inRevenue > best.inRevenue)
        if (better) best = cand
      } else {
        const score = cand.inSalesShare - 0.03 * cand.len
        const bestScore = best.inSalesShare - 0.03 * best.len
        const better =
          score > bestScore ||
          (score === bestScore && cand.inRevenue > best.inRevenue) ||
          (score === bestScore && cand.inRevenue === best.inRevenue && cand.len < best.len)
        if (better) best = cand
      }
    }
  }

  if (!best) return null

  const windowStart = best.start
  const windowEnd = (best.start + best.len - 1) % 24
  const activateHour = (windowStart + 23) % 24
  const pauseHour = (windowEnd + 1) % 24
  const windowLabel = windowStart === windowEnd ? padHour(windowStart) : `${padHour(windowStart)}–${padHour(windowEnd)}`

  return {
    windowStart,
    windowEnd,
    windowLength: best.len,
    windowLabel,
    activateHour,
    pauseHour,
    inSales: best.inSales,
    totalSales,
    inSalesShare: best.inSalesShare,
    inRevenue: best.inRevenue,
    inSpend: best.inSpend,
    inProfit: best.inProfit,
    inRoas: best.inSpend > 0 ? best.inRevenue / best.inSpend : null,
    outSales: best.outSales,
    outSpend: best.outSpend,
    outProfit: best.outProfit,
    savedLoss: Math.max(0, -best.outProfit),
    hasSpendData,
  }
}

/** Monta o par de regras diarias (pausar e religar) com a hora no inicio para nunca truncar. */
export function buildScheduleRules(input: {
  offerName?: string | null
  level?: Level
  activateHour: number
  pauseHour: number
}): { pauseRule: { name: string; config: RuleConfig }; activateRule: { name: string; config: RuleConfig } } {
  const level: Level = input.level === 'adset' || input.level === 'ad' ? input.level : 'campaign'
  const activateHour = clampHour(input.activateHour)
  const pauseHour = clampHour(input.pauseHour)
  const rawOffer = String(input.offerName ?? '').trim()

  const formatName = (prefix: string) => {
    if (!rawOffer) return prefix
    const maxOfferLen = Math.max(0, 80 - prefix.length - 3)
    if (maxOfferLen <= 0) return prefix.slice(0, 80)
    return `${prefix} · ${rawOffer.slice(0, maxOfferLen).trim()}`
  }

  const baseConfig = (action: 'pause' | 'activate', hour: number): RuleConfig => ({
    campaigns: [],
    level,
    nameFilter: '',
    action,
    percent: 0,
    limitCents: 0,
    conditions: [{ metric: 'spend', op: 'gte', value: 0 }],
    period: 'today',
    when: 'daily',
    everyMin: 60,
    hour,
    maxPerDay: 2,
    guard: false,
  })

  return {
    pauseRule: {
      name: formatName(`Pausar às ${padHour(pauseHour)}`),
      config: baseConfig('pause', pauseHour),
    },
    activateRule: {
      name: formatName(`Ligar às ${padHour(activateHour)}`),
      config: baseConfig('activate', activateHour),
    },
  }
}
