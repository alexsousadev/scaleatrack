import { NextRequest } from 'next/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('next/server', async (orig) => ({ ...(await orig<typeof import('next/server')>()), after: () => {} }))

import { POST } from '@/app/api/webhooks/[platform]/route'
import { db, initDb, newId } from '@/lib/db'
import { MIGRATIONS } from '@/lib/db/migrations'
import { freshDashboard } from './helpers'

async function setup(platform = 'kirvano') {
  const dashboardId = await freshDashboard()
  const hookId = newId()
  await db.execute({ sql: `INSERT INTO webhooks (id, dashboard_id, name, platform) VALUES (?,?,?,?)`, args: [hookId, dashboardId, 'W', platform] })
  const token = `lt_${newId()}`
  await db.execute({ sql: `INSERT INTO api_tokens (id, dashboard_id, name, token, platform) VALUES (?,?,?,?,?)`, args: [newId(), dashboardId, 'T', token, platform] })
  return { dashboardId, hookId, token }
}

const post = (platform: string, id: string, body: unknown) =>
  POST(new NextRequest(`http://localhost/api/webhooks/${platform}?id=${id}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), { params: Promise.resolve({ platform }) })

const recent = () => new Date(Date.now() - 3600e3).toISOString()
const kirvano = (event: string, over: Record<string, unknown> = {}) => ({
  event, sale_id: 'sale-1', checkout_id: 'chk-1', total_price: 'R$ 197,00', created_at: recent(),
  customer: { name: 'Ana', email: 'Ana@X.com', phone_number: '+55 11 99999-8888' }, products: [{ name: 'Curso', price: 'R$ 197,00' }], ...over,
})

const all = async (d: string) => (await db.execute({ sql: `SELECT platform, external_id, status, created_at, approved_at FROM orders WHERE dashboard_id = ? ORDER BY created_at`, args: [d] })).rows

describe('casamento de pedido pendente com pago', () => {
  it('a migracao 3 cria order_aliases', async () => {
    await initDb()
    expect(MIGRATIONS.map((m) => m.version)).toContain(3)
    expect((await db.execute(`PRAGMA table_info(order_aliases)`)).rows.length).toBeGreaterThan(0)
  })

  it('pago com outro id (checkout do pendente = checkout do pago) atualiza o mesmo pedido', async () => {
    const { dashboardId, hookId } = await setup()
    await post('kirvano', hookId, kirvano('PIX_GENERATED'))
    await post('kirvano', hookId, kirvano('SALE_APPROVED', { sale_id: 'sale-2' }))
    const rows = await all(dashboardId)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ platform: 'kirvano', external_id: 'sale-1', status: 'paid' })
    const alias = await db.execute({ sql: `SELECT external_id FROM order_aliases WHERE dashboard_id = ? AND alias = 'sale-2'`, args: [dashboardId] })
    expect(alias.rows[0].external_id).toBe('sale-1')
  })

  it('URL antiga (webhook kirvano) e URL nova (token lt_ generico) casam o mesmo pedido', async () => {
    const { dashboardId, hookId, token } = await setup()
    await post('kirvano', hookId, kirvano('PIX_GENERATED'))
    await post('generic', token, kirvano('SALE_APPROVED'))
    const rows = await all(dashboardId)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ platform: 'kirvano', external_id: 'sale-1', status: 'paid' })
  })

  it('pendente novo depois de pago nao rebaixa nem duplica', async () => {
    const { dashboardId, hookId, token } = await setup()
    await post('kirvano', hookId, kirvano('SALE_APPROVED'))
    await post('generic', token, kirvano('PIX_GENERATED'))
    const rows = await all(dashboardId)
    expect(rows).toHaveLength(1)
    expect(rows[0].status).toBe('paid')
  })

  it('fallback: pago sem id em comum casa com 1 pendente do mesmo e-mail e valor', async () => {
    const { dashboardId, hookId } = await setup()
    await post('kirvano', hookId, kirvano('PIX_GENERATED'))
    await post('kirvano', hookId, kirvano('SALE_APPROVED', { sale_id: 'other', checkout_id: 'other-chk', customer: { email: 'ana@x.com' } }))
    const rows = await all(dashboardId)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ external_id: 'sale-1', status: 'paid' })
    expect(rows[0].approved_at).toBeTruthy()
  })

  it('fallback por telefone quando o e-mail difere', async () => {
    const { dashboardId, hookId } = await setup()
    await post('kirvano', hookId, kirvano('PIX_GENERATED'))
    await post('kirvano', hookId, kirvano('SALE_APPROVED', { sale_id: 'other', checkout_id: 'oc', customer: { email: 'outro@x.com', phone_number: '11999998888' } }))
    expect(await all(dashboardId)).toHaveLength(1)
  })

  it('fallback nunca casa com ambiguidade (2 pendentes iguais)', async () => {
    const { dashboardId, hookId } = await setup()
    await post('kirvano', hookId, kirvano('PIX_GENERATED', { sale_id: 'p1', checkout_id: 'c1' }))
    await post('kirvano', hookId, kirvano('PIX_GENERATED', { sale_id: 'p2', checkout_id: 'c2' }))
    await post('kirvano', hookId, kirvano('SALE_APPROVED', { sale_id: 'p3', checkout_id: 'c3' }))
    const rows = await all(dashboardId)
    expect(rows).toHaveLength(3)
    expect(rows.filter((r) => r.status === 'waiting_payment')).toHaveLength(2)
  })

  it('fallback respeita valor, e-mail/telefone, janela de 72h e so vale para evento pago', async () => {
    const { dashboardId, hookId } = await setup()
    await post('kirvano', hookId, kirvano('PIX_GENERATED', { created_at: new Date(Date.now() - 80 * 3600e3).toISOString() }))
    await post('kirvano', hookId, kirvano('PIX_GENERATED', { sale_id: 'q2', checkout_id: 'qc2', total_price: 'R$ 50,00', customer: { email: 'b@x.com', phone_number: '21988887777' } }))
    await post('kirvano', hookId, kirvano('SALE_APPROVED', { sale_id: 'n1', checkout_id: 'nc1' }))
    await post('kirvano', hookId, kirvano('SALE_APPROVED', { sale_id: 'n2', checkout_id: 'nc2', total_price: 'R$ 50,00', customer: { email: 'zz@x.com', phone_number: '31977776666' } }))
    expect(await all(dashboardId)).toHaveLength(4)

    const other = await setup()
    await post('kirvano', other.hookId, kirvano('PIX_GENERATED'))
    await post('kirvano', other.hookId, kirvano('PIX_GENERATED', { sale_id: 'again', checkout_id: 'again-c' }))
    expect(await all(other.dashboardId)).toHaveLength(2)
  })

  it('nao casa entre operacoes diferentes', async () => {
    const a = await setup()
    const b = await setup()
    await post('kirvano', a.hookId, kirvano('PIX_GENERATED'))
    await post('kirvano', b.hookId, kirvano('SALE_APPROVED', { sale_id: 'x', checkout_id: 'y' }))
    expect(await all(a.dashboardId)).toHaveLength(1)
    expect(await all(b.dashboardId)).toHaveLength(1)
  })

  it('a data de atribuicao (created_at) do pendente e mantida e approved_at e a do pagamento', async () => {
    const { dashboardId, hookId } = await setup()
    const created = recent()
    await post('kirvano', hookId, kirvano('PIX_GENERATED', { created_at: created }))
    await post('kirvano', hookId, kirvano('SALE_APPROVED', { created_at: created, payment: { finished_at: '2026-12-25T10:00:00Z' } }))
    const [row] = await all(dashboardId)
    expect(row.created_at).toBe(created)
    expect(row.approved_at).toBe('2026-12-25T10:00:00.000Z')
  })

  it('aviso repetido de pagamento nao reescreve a data de aprovacao', async () => {
    const { dashboardId, hookId } = await setup()
    await post('kirvano', hookId, kirvano('SALE_APPROVED', { payment: { finished_at: '2026-12-25T10:00:00Z' } }))
    await post('kirvano', hookId, kirvano('SALE_APPROVED', { payment: { finished_at: '2026-12-26T10:00:00Z' } }))
    expect((await all(dashboardId))[0].approved_at).toBe('2026-12-25T10:00:00.000Z')
  })
})
