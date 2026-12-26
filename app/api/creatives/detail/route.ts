import { unseal } from '@/lib/auth/secret-box'
import { NextResponse } from 'next/server'
import { adDays, shiftDay } from '@/lib/creatives/creatives'
import { adLineageWithToken } from '@/lib/repo/creatives'
import { fetchAdChanges } from '@/lib/meta/meta'
import { buildRange } from '@/lib/metrics'
import { readContext } from '@/lib/request'
import { route } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** Dia a dia do criativo e o que foi alterado na Meta. Minimo de 14 dias, para existir um antes e um depois. */
export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const { dashboardId, range, tzOffset } = await readContext(req)
  const ids = (req.nextUrl.searchParams.get('ads') || '').split(',').filter(Boolean).slice(0, 200)
  const from = [range.fromLocal, shiftDay(range.toLocal, -13)].sort()[0]
  const wide = buildRange(from, range.toLocal, tzOffset)
  const [days, ads] = await Promise.all([
    adDays(dashboardId, wide, tzOffset, ids),
    adLineageWithToken(dashboardId, ids),
  ])
  const length = Math.round((Date.parse(range.toLocal) - Date.parse(from)) / 864e5) + 1
  const series = Array.from({ length }, (_, i) => {
    const date = shiftDay(from, i)
    const total = { date, spend: 0, revenue: 0, cost: 0, sales: 0 }
    for (const ad of days.values()) {
      const d = ad.get(date)
      if (d) { total.spend += d.spend; total.revenue += d.revenue; total.cost += d.cost; total.sales += d.sales }
    }
    return total
  })

  const accounts = new Map<string, { token: string; objects: Set<string> }>()
  for (const r of ads) {
    const entry = accounts.get(String(r.account_id)) ?? { token: unseal(r.access_token) || process.env.META_ACCESS_TOKEN || '', objects: new Set<string>() }
    for (const id of [r.object_id, r.adset_id, r.campaign_id]) if (id) entry.objects.add(String(id))
    accounts.set(String(r.account_id), entry)
  }
  const found = await Promise.allSettled([...accounts].map(([id, a]) => fetchAdChanges(id, a.token, a.objects, from, shiftDay(range.toLocal, 1))))
  const changes = found.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
    .map((c) => ({ ...c, date: new Date(Date.parse(c.at) + tzOffset * 36e5).toISOString().slice(0, 10) }))
    .filter((c) => c.date >= from && c.date <= range.toLocal)
    .sort((a, b) => b.at.localeCompare(a.at))
  return NextResponse.json({ days: series, changes, changesFailed: found.some((r) => r.status === 'rejected') })
})
