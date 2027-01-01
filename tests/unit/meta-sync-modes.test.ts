import { afterEach, describe, expect, it, vi } from 'vitest'
import { db, newId } from '@/lib/db'
import { syncEnabledMetaAccounts } from '@/lib/meta/meta-sync'
import { setSetting } from '@/lib/repo/settings'
import { batchReply, freshDashboard, stubFetch } from './helpers'

afterEach(() => vi.unstubAllGlobals())

async function account(d: string, id = '111') {
  const rowId = newId()
  await db.execute({ sql: `INSERT INTO ad_accounts (id, dashboard_id, platform, account_id, name, currency, access_token, enabled) VALUES (?,?,?,?,?,?,?,1)`, args: [rowId, d, 'meta', id, 'Conta', 'BRL', 'tok'] })
  return rowId
}

const stub = (extra?: (url: string, init?: RequestInit) => Response | undefined) => stubFetch((url, init) => {
  const custom = extra?.(url, init)
  if (custom) return custom
  if (init?.method === 'POST') return Response.json(batchReply(init, (u) => u.includes('amount_spent') ? { balance: '100' } : { data: u.includes('/campaigns') ? [{ id: 'c1', name: 'C', status: 'ACTIVE', effective_status: 'ACTIVE' }] : [] }))
  return Response.json({ data: [] })
})
const kinds = (f: ReturnType<typeof stub>) => ({
  posts: f.mock.calls.filter((c) => c[1]?.method === 'POST').length,
  gets: f.mock.calls.map((c) => String(c[0])).filter((u) => !u.endsWith('/v21.0')),
})

describe('modos do sync', () => {
  it('standard: um batch (saldo+campanhas+conjuntos+anuncios) filtrado, sem hora/pais/criativos', async () => {
    const d = await freshDashboard()
    const id = await account(d)
    await setSetting(`meta_full_sync:${id}`, String(Date.now()))
    const f = stub()
    const r = await syncEnabledMetaAccounts(1, d, '111', { mode: 'standard' })
    expect(r.ok).toBe(true)
    const { posts, gets } = kinds(f)
    expect(posts).toBe(1)
    expect(gets).toHaveLength(1)
    expect(gets[0]).toContain('/insights?level=ad')
    const batch = JSON.parse(new URLSearchParams(String(f.mock.calls.find((c) => c[1]?.method === 'POST')![1]!.body)).get('batch')!)
    expect(batch).toHaveLength(4)
    expect(batch[1].relative_url).toContain(encodeURIComponent('campaign.effective_status'))
    expect(batch[1].relative_url).not.toContain('ARCHIVED')
    expect(r.results[0].statuses).toBe(1)
  })

  it('heavy: sem filtro, com gasto por hora e por pais, e marca o sync completo', async () => {
    const d = await freshDashboard()
    const id = await account(d)
    const f = stub()
    await syncEnabledMetaAccounts(1, d, '111', { mode: 'heavy' })
    const { gets } = kinds(f)
    expect(gets.some((u) => u.includes('hourly_stats'))).toBe(true)
    expect(gets.some((u) => u.includes('breakdowns=country'))).toBe(true)
    const batch = JSON.parse(new URLSearchParams(String(f.mock.calls.find((c) => c[1]?.method === 'POST')![1]!.body)).get('batch')!)
    expect(batch[1].relative_url).not.toContain('filtering')
    expect((await db.execute({ sql: `SELECT value FROM settings WHERE key = ?`, args: [`meta_full_sync:${id}`] })).rows).toHaveLength(1)
  })

  it('standard vira heavy quando o ultimo completo passou de META_FULL_SYNC_HOURS', async () => {
    const d = await freshDashboard()
    const id = await account(d)
    await setSetting(`meta_full_sync:${id}`, String(Date.now() - 7 * 3600_000))
    const f = stub()
    const r = await syncEnabledMetaAccounts(1, d, '111')
    expect(r.results[0].mode).toBe('heavy')
    expect(kinds(f).gets.some((u) => u.includes('hourly_stats'))).toBe(true)
  })

  it('light: so insights, sem batch, hora, pais nem criativos', async () => {
    const d = await freshDashboard()
    await account(d)
    const f = stub()
    const r = await syncEnabledMetaAccounts(1, d, '111', { mode: 'light' })
    expect(r.ok).toBe(true)
    const { posts, gets } = kinds(f)
    expect(posts).toBe(0)
    expect(gets).toHaveLength(1)
    expect(gets[0]).toContain('/insights?level=ad')
    expect((await db.execute({ sql: `SELECT insights_synced_at FROM ad_accounts WHERE dashboard_id = ?`, args: [d] })).rows[0].insights_synced_at).toBeTruthy()
  })

  it('syncs simultaneos da mesma conta viram um so', async () => {
    const d = await freshDashboard()
    await account(d)
    const f = stub()
    await Promise.all([syncEnabledMetaAccounts(1, d, '111', { mode: 'light' }), syncEnabledMetaAccounts(1, d, '111', { mode: 'light' })])
    expect(kinds(f).gets.filter((u) => u.includes('/insights?level=ad'))).toHaveLength(1)
  })

  it('lock no banco de outro processo e respeitado ate expirar', async () => {
    const d = await freshDashboard()
    await account(d)
    await setSetting(`meta_sync_lock:${d}:111`, String(Date.now() - 1))
    const f = stub()
    const r = await syncEnabledMetaAccounts(1, d, '111', { mode: 'light' })
    expect(r.ok).toBe(true)
    expect(kinds(f).gets).toHaveLength(1)
    expect((await db.execute(`SELECT 1 FROM settings WHERE key = 'meta_sync_lock:${d}:111'`)).rows).toHaveLength(0)
  })
})

describe('limite de uso da Meta', () => {
  it('guarda o estimated_time_to_regain_access da conta e pula os syncs ate la', async () => {
    const d = await freshDashboard()
    await account(d, '222')
    const buc = JSON.stringify({ 99: [{ type: 'ads_insights', call_count: 100, total_cputime: 5, total_time: 5, estimated_time_to_regain_access: 10 }] })
    stub((url) => url.includes('act_222/insights') ? Response.json({ error: { message: 'limit', code: 80000 } }, { status: 400, headers: { 'x-business-use-case-usage': buc } }) : undefined)
    const first = await syncEnabledMetaAccounts(1, d, '222', { mode: 'light' })
    expect(first.ok).toBe(false)
    const until = Number((await db.execute(`SELECT value FROM settings WHERE key = 'meta_regain:222'`)).rows[0].value)
    expect(until).toBeGreaterThan(Date.now() + 9 * 60_000)

    const f = stub()
    const second = await syncEnabledMetaAccounts(1, d, '222', { mode: 'light' })
    expect(second.results[0].skipped).toBe('rate-limit')
    expect(f).not.toHaveBeenCalled()
  }, 15000)
})
