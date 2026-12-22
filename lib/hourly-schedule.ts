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
