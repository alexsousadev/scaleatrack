import { describe, expect, it } from 'vitest'
import { db, newId } from '@/lib/db'
import { findVisit } from '@/lib/orders/orders'
import type { NormalizedOrder } from '@/lib/orders/adapters'
import { freshDashboard } from './helpers'

const at = '2026-09-02T15:00:00.000Z'
const order = (o: Partial<NormalizedOrder>) => ({ createdAt: at, items: [], ...o }) as unknown as NormalizedOrder

async function visit(d: string, v: Record<string, string | null>) {
  const row = { id: newId(), session_id: 's', created_at: '2026-09-02T14:50:00.000Z', ...v }
  const cols = Object.keys(row)
  await db.execute({ sql: `INSERT INTO visits (dashboard_id, ${cols.join(',')}) VALUES (?, ${cols.map(() => '?').join(',')})`, args: [d, ...Object.values(row)] })
}

describe('findVisit', () => {
  it('mantem a prioridade: visitor_id vence IP, mesmo a visita do IP sendo mais forte', async () => {
    const d = await freshDashboard()
    await visit(d, { visitor_id: 'v1', city: 'Recife' })
    await visit(d, { visitor_id: 'v2', ip: '9.9.9.9', utm_campaign: 'camp' })
    const hit = await findVisit(d, order({ visitorId: 'v1', customerIp: '9.9.9.9' } as Partial<NormalizedOrder>))
    expect(hit?.visitor_id).toBe('v1')
    expect(hit?.city).toBe('Recife')
  })

  it('cai para o proximo criterio quando o anterior nao acha, e escolhe a visita com UTM', async () => {
    const d = await freshDashboard()
    await visit(d, { visitor_id: 'v2', ip: '9.9.9.9', created_at: '2026-09-02T14:59:00.000Z' })
    await visit(d, { visitor_id: 'v3', ip: '9.9.9.9', utm_campaign: 'camp' })
    const hit = await findVisit(d, order({ visitorId: 'nope', customerIp: '9.9.9.9' } as Partial<NormalizedOrder>))
    expect(hit?.visitor_id).toBe('v3')
    expect(hit && 'created_at' in hit).toBe(false)
  })

  it('sem identificadores devolve null', async () => {
    const d = await freshDashboard()
    expect(await findVisit(d, order({}))).toBeNull()
  })
})
