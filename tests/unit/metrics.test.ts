import { describe, expect, it } from 'vitest'
import { buildRange, getSummary } from '@/lib/metrics'
import { freshDashboard, seedOrder, seedSpend } from './helpers'

const range = buildRange('2026-09-01', '2026-09-09', -3)

describe('buildRange', () => {
  it('converte datas locais para janela UTC pelo fuso', () => {
    expect(range.fromUtc).toBe('2026-09-01T03:00:00.000Z')
    expect(range.toUtc).toBe('2026-09-10T02:59:59.999Z')
  })

  it('recusa formato ou fuso invalido', () => {
    expect(() => buildRange('01/09/2026', '2026-09-09', -3)).toThrow()
    expect(() => buildRange('2026-09-01', '2026-09-09', 20)).toThrow()
  })
})

describe('getSummary', () => {
  it('soma receita, lucro, ROAS e CPA so de pedidos aprovados', async () => {
    const d = await freshDashboard()
    await seedOrder(d, { status: 'paid', net: 10000, gross: 12000, cost: 1000, tax: 500 })
    await seedOrder(d, { status: 'paid', net: 20000, gross: 22000, cost: 2000, tax: 1000 })
    await seedSpend(d, 'ad1', '2026-09-02', 6000)
    await seedSpend(d, 'ad2', '2026-09-03', 4000)

    const s = await getSummary(d, range)
    expect(s.revenue).toBe(30000)
    expect(s.grossRevenue).toBe(34000)
    expect(s.spend).toBe(10000)
    expect(s.cost).toBe(3000)
    expect(s.tax).toBe(1500)
    expect(s.profit).toBe(30000 - 10000 - 3000 - 1500)
    expect(s.roas).toBe(3)
    expect(s.cpa).toBe(5000)
    expect(s.averageTicket).toBe(15000)
    expect(s.ordersCount.approved).toBe(2)
  })

  it('exclui recusados, pendentes e reembolsados da receita e do lucro', async () => {
    const d = await freshDashboard()
    await seedOrder(d, { status: 'paid', net: 10000 })
    await seedOrder(d, { status: 'refused', net: 5000 })
    await seedOrder(d, { status: 'waiting_payment', net: 7000 })
    await seedOrder(d, { status: 'refunded', net: 3000 })

    const s = await getSummary(d, range)
    expect(s.revenue).toBe(10000)
    expect(s.profit).toBe(10000)
    expect(s.pendingRevenue).toBe(7000)
    expect(s.refusedRevenue).toBe(5000)
    expect(s.ordersCount).toMatchObject({ total: 4, approved: 1, pending: 1, refused: 1, refunded: 1 })
  })

  it('order bump entra na receita mas nao conta como outra venda', async () => {
    const d = await freshDashboard()
    const main = await seedOrder(d, { status: 'paid', net: 10000 })
    await seedOrder(d, { status: 'paid', net: 2000, parentId: main })

    const s = await getSummary(d, range)
    expect(s.revenue).toBe(12000)
    expect(s.ordersCount.approved).toBe(1)
    expect(s.averageTicket).toBe(12000)
  })

  it('ignora pedidos fora do periodo e de outros dashboards; sem gasto nao ha ROAS nem CPA', async () => {
    const d = await freshDashboard()
    const other = await freshDashboard()
    await seedOrder(d, { status: 'paid', net: 10000 })
    await seedOrder(d, { status: 'paid', net: 99999, at: '2026-08-01T12:00:00.000Z' })
    await seedOrder(other, { status: 'paid', net: 55555 })

    const s = await getSummary(d, range)
    expect(s.revenue).toBe(10000)
    expect(s.roas).toBeNull()
    expect(s.cpa).toBeNull()
    expect(s.margin).toBe(1)
  })

  it('taxa de aprovacao no cartao considera recusas', async () => {
    const d = await freshDashboard()
    await seedOrder(d, { status: 'paid', net: 100, method: 'credit_card' })
    await seedOrder(d, { status: 'refused', net: 100, method: 'credit_card' })
    await seedOrder(d, { status: 'refused', net: 100, method: 'credit_card' })
    await seedOrder(d, { status: 'paid', net: 100, method: 'pix' })

    const s = await getSummary(d, range)
    expect(s.approvalRate).toBeCloseTo(1 / 3)
  })
})
