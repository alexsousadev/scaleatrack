import { describe, expect, it } from 'vitest'
import { buildRange, getSummary } from '@/lib/metrics'
import { db } from '@/lib/db'
import { invalidateSummaries } from '@/lib/summary-cache'
import { freshDashboard, seedOrder } from './helpers'

const range = buildRange('2026-09-01', '2026-09-09', -3)
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const version = async () => String((await db.execute(`SELECT value FROM settings WHERE key = 'orders_version'`)).rows[0]?.value)

describe('versao dos dados do resumo', () => {
  it('invalidar incrementa orders_version no banco', async () => {
    await freshDashboard()
    invalidateSummaries()
    await wait(100)
    const v1 = Number(await version())
    invalidateSummaries()
    await wait(100)
    expect(Number(await version())).toBe(v1 + 1)
  })

  it('outro processo que muda a versao no banco derruba o cache local', async () => {
    const d = await freshDashboard()
    await seedOrder(d, { status: 'paid', net: 10000 })
    const first = await getSummary(d, range)
    await seedOrder(d, { status: 'paid', net: 5000 })
    expect(await getSummary(d, range)).toBe(first)

    // Simula a gravacao de outro processo: so o banco muda, o Map local fica intacto.
    await db.execute(`INSERT INTO settings (key, value) VALUES ('orders_version', '1') ON CONFLICT (key) DO UPDATE SET value = CAST(value AS INTEGER) + 1`)
    await wait(1100)
    expect((await getSummary(d, range)).revenue).toBe(15000)
  })
})
