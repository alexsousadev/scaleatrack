import { afterEach, describe, expect, it, vi } from 'vitest'
import { db, newId } from '@/lib/db'
import { syncEnabledMetaAccounts } from '@/lib/meta/meta-sync'
import { freshDashboard, stubFetch } from './helpers'

afterEach(() => vi.unstubAllGlobals())

describe('descoberta de contas', () => {
  it('roda no maximo 1x por dia por token, a menos que seja pedida', async () => {
    const d = await freshDashboard()
    await db.execute({ sql: `INSERT INTO ad_accounts (id, dashboard_id, platform, account_id, name, currency, access_token, enabled) VALUES (?,?,?,?,?,?,?,0)`, args: [newId(), d, 'meta', '111', 'Conta', 'BRL', 'tok'] })
    const f = stubFetch(() => Response.json({ data: [] }))
    const discoveries = () => f.mock.calls.filter((c) => String(c[0]).includes('/me/adaccounts')).length

    await syncEnabledMetaAccounts(1, d)
    await syncEnabledMetaAccounts(1, d)
    expect(discoveries()).toBe(1)

    await syncEnabledMetaAccounts(1, d, undefined, { discover: true })
    expect(discoveries()).toBe(2)
  })
})
