import { afterEach, describe, expect, it, vi } from 'vitest'
import { db, newId } from '@/lib/db'
import { MetaApiError } from '@/lib/meta/client'
import { graph, graphAll, syncMetaInsights } from '@/lib/meta/meta'
import { syncEnabledMetaAccounts } from '@/lib/meta/meta-sync'
import { batchReply, freshDashboard, rejection, stubFetch } from './helpers'

afterEach(() => vi.unstubAllGlobals())

const insight = (over: Record<string, unknown> = {}) => ({
  date_start: '2026-09-02', account_id: '111', campaign_id: 'c1', campaign_name: 'Camp', adset_id: 's1', adset_name: 'Set',
  ad_id: 'a1', ad_name: 'Ad', spend: '12.34', impressions: '1000', clicks: '50', inline_link_clicks: '40', reach: '900',
  actions: [
    { action_type: 'omni_landing_page_view', value: '30' },
    { action_type: 'landing_page_view', value: '99' },
    { action_type: 'initiate_checkout', value: '5' },
    { action_type: 'video_view', value: '200' },
  ],
  video_thruplay_watched_actions: [{ action_type: 'video_view', value: '20' }],
  ...over,
})

describe('graph / graphAll', () => {
  it('graphAll segue paging.next ate acabar', async () => {
    const f = stubFetch((url) => url.includes('page=2')
      ? Response.json({ data: [{ id: 3 }] })
      : Response.json({ data: [{ id: 1 }, { id: 2 }], paging: { next: 'https://graph.facebook.com/v21.0/x?page=2' } }))
    expect(await graphAll('https://graph.facebook.com/v21.0/x')).toEqual([{ id: 1 }, { id: 2 }, { id: 3 }])
    expect(f).toHaveBeenCalledTimes(2)
  })

  it('graph prefixa a mensagem do MetaApiError e preserva o status', async () => {
    stubFetch(() => Response.json({ error: { message: 'Invalid token', code: 190 } }, { status: 400 }))
    const e = await rejection(graph('https://graph.facebook.com/v21.0/x'))
    expect(e).toBeInstanceOf(MetaApiError)
    expect(e.message).toBe('Meta API: Invalid token')
    expect(e.code).toBe(190)
  })

  it('graph marca falha de rede', async () => {
    stubFetch(() => { throw new Error('ECONNRESET') })
    vi.useFakeTimers()
    const p = rejection(graph('https://graph.facebook.com/v21.0/x'))
    await vi.runAllTimersAsync()
    vi.useRealTimers()
    const e = await p
    expect(e.message).toContain('Meta API sem resposta')
  })
})

describe('syncMetaInsights', () => {
  it('pagina, converte o gasto e grava insights e objetos', async () => {
    const d = await freshDashboard()
    const f = stubFetch((url) => url.includes('after=1')
      ? Response.json({ data: [insight({ ad_id: 'a2', ad_name: 'Ad2', spend: '1.00', actions: [] })] })
      : Response.json({ data: [insight(), { date_start: '2026-09-02', spend: '5' }], paging: { next: 'https://graph.facebook.com/v21.0/act_111/insights?after=1' } }))

    const r = await syncMetaInsights({ dashboardId: d, accountId: '111', accessToken: 'tok', since: '2026-09-01', until: '2026-09-02', convert: (c) => c * 2 })
    expect(r).toEqual({ insightRows: 2, objects: 4 })
    expect(f).toHaveBeenCalledTimes(2)
    expect(String(f.mock.calls[0][0])).toContain('act_111/insights')

    const rows = (await db.execute({ sql: `SELECT * FROM ad_insights WHERE dashboard_id = ? ORDER BY ad_id`, args: [d] })).rows
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({ ad_id: 'a1', spend_cents: 2468, impressions: 1000, clicks: 50, link_clicks: 40, reach: 900, landing_page_views: 30, initiate_checkouts: 5, video_3s: 200, thruplays: 20 })
    expect(rows[1]).toMatchObject({ ad_id: 'a2', spend_cents: 200, landing_page_views: 0 })

    const objs = (await db.execute({ sql: `SELECT level, object_id, name FROM ad_objects WHERE dashboard_id = ?`, args: [d] })).rows
    expect(objs.map((o) => `${o.level}:${o.object_id}`).sort()).toEqual(['ad:a1', 'ad:a2', 'adset:s1', 'campaign:c1'])
  })

  it('reexecutar atualiza em vez de duplicar', async () => {
    const d = await freshDashboard()
    const run = (spend: string) => {
      stubFetch(() => Response.json({ data: [insight({ spend })] }))
      return syncMetaInsights({ dashboardId: d, accountId: '111', accessToken: 'tok', since: '2026-09-02', until: '2026-09-02', convert: (c) => c })
    }
    await run('10.00')
    await run('20.00')
    const rows = (await db.execute({ sql: `SELECT spend_cents FROM ad_insights WHERE dashboard_id = ?`, args: [d] })).rows
    expect(rows).toHaveLength(1)
    expect(rows[0].spend_cents).toBe(2000)
  })

  it('propaga MetaApiError sem gravar nada', async () => {
    const d = await freshDashboard()
    stubFetch(() => Response.json({ error: { message: 'Application request limit reached', code: 4 } }, { status: 400 }))
    vi.useFakeTimers()
    const p = rejection(syncMetaInsights({ dashboardId: d, accountId: '111', accessToken: 'tok', since: '2026-09-01', until: '2026-09-02', convert: (c) => c }))
    await vi.runAllTimersAsync()
    vi.useRealTimers()
    const e = await p
    expect(e).toBeInstanceOf(MetaApiError)
    expect(e.code).toBe(4)
    expect((await db.execute({ sql: `SELECT 1 FROM ad_insights WHERE dashboard_id = ?`, args: [d] })).rows).toHaveLength(0)
  })
})

describe('syncEnabledMetaAccounts', () => {
  async function account(d: string) {
    await db.execute({ sql: `INSERT INTO ad_accounts (id, dashboard_id, platform, account_id, name, currency, access_token, enabled) VALUES (?,?,?,?,?,?,?,1)`, args: [newId(), d, 'meta', '111', 'Conta', 'BRL', 'tok'] })
  }

  it('sincroniza saldo e gasto e marca insights_synced_at', async () => {
    const d = await freshDashboard()
    await account(d)
    stubFetch((url, init) => {
      if (url.includes('/insights')) return Response.json({ data: [insight()] })
      if (init?.method === 'POST') return Response.json(batchReply(init, (u) => u.includes('amount_spent') ? { is_prepay_account: false, balance: '4500', amount_spent: '100', spend_cap: '0' } : { data: [] }))
      return Response.json({ data: [] })
    })
    const r = await syncEnabledMetaAccounts(3, d)
    expect(r.ok).toBe(true)
    expect(r.accounts).toBe(1)
    const acc = (await db.execute({ sql: `SELECT balance_cents, insights_synced_at FROM ad_accounts WHERE dashboard_id = ?`, args: [d] })).rows[0]
    expect(acc.balance_cents).toBe(4500)
    expect(acc.insights_synced_at).toBeTruthy()
    expect((await db.execute({ sql: `SELECT COUNT(*) AS c FROM ad_insights WHERE dashboard_id = ?`, args: [d] })).rows[0].c).toBe(1)
  })

  it('erro da Meta no gasto vira erro do resultado e nao marca como sincronizado', async () => {
    const d = await freshDashboard()
    await account(d)
    stubFetch((url, init) => url.includes('/insights')
      ? Response.json({ error: { message: 'Unsupported get request', code: 100 } }, { status: 400 })
      : Response.json(batchReply(init, (u) => u.includes('amount_spent') ? { balance: '0' } : { data: [] })))
    const r = await syncEnabledMetaAccounts(3, d)
    expect(r.ok).toBe(false)
    expect(r.results[0].error).toContain('gasto: Meta API: Unsupported get request')
    const acc = (await db.execute({ sql: `SELECT insights_synced_at FROM ad_accounts WHERE dashboard_id = ?`, args: [d] })).rows[0]
    expect(acc.insights_synced_at).toBeNull()
  })
})
