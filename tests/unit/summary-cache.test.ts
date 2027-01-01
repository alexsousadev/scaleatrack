import { describe, expect, it } from 'vitest'
import { buildRange, getSummary } from '@/lib/metrics'
import { invalidateSummaries } from '@/lib/summary-cache'
import { freshDashboard, seedOrder } from './helpers'

const range = buildRange('2026-09-01', '2026-09-09', -3)

describe('cache do getSummary', () => {
  it('repete o resultado ate invalidar, e separa por periodo e filtros', async () => {
    const d = await freshDashboard()
    await seedOrder(d, { status: 'paid', net: 10000 })
    const first = await getSummary(d, range)
    expect(first.revenue).toBe(10000)

    await seedOrder(d, { status: 'paid', net: 5000 })
    expect(await getSummary(d, range)).toBe(first)
    expect((await getSummary(d, range, { platforms: ['kirvano'] })).revenue).toBe(15000)
    expect((await getSummary(d, buildRange('2026-09-01', '2026-09-08', -3))).revenue).toBe(15000)

    invalidateSummaries()
    expect((await getSummary(d, range)).revenue).toBe(15000)
  })
})
