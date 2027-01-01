import { describe, expect, it } from 'vitest'
import { normalize, mapStatus, COMMON_STATUS } from '@/lib/orders/adapters'

const generic = (status: string, extra: Record<string, unknown> = {}) =>
  normalize('generic', { order_id: 'o1', status, amount: 100, created_at: '2026-09-02T15:00:00Z', ...extra })

describe('mapStatus', () => {
  it('ignora caixa, espacos e hifens', () => {
    expect(mapStatus('  paid ', COMMON_STATUS)).toBe('paid')
    expect(mapStatus('Charged-Back', COMMON_STATUS)).toBe('chargedback')
    expect(mapStatus('awaiting payment', COMMON_STATUS)).toBe('waiting_payment')
    expect(mapStatus('???', COMMON_STATUS)).toBeNull()
  })
})

describe('adaptador generico', () => {
  it.each(['confirmed', 'SUCCEEDED', 'Captured', 'payment_approved', 'paid_out', 'completed', 'settled'])('%s vira paga', (s) => {
    expect(generic(s)?.status).toBe('paid')
  })

  it.each(['expired', 'canceled', 'CANCELLED', 'voided', 'failed'])('%s vira recusada/expirada', (s) => {
    expect(generic(s)?.status).toBe('refused')
  })

  it('le o status depois do ultimo ponto do evento', () => {
    expect(normalize('generic', { order_id: 'o1', event: 'order.paid', amount: 10 })?.status).toBe('paid')
  })

  it('usa o evento quando o status vem desconhecido', () => {
    expect(normalize('generic', { order_id: 'o1', status: 'xyz', event: 'payment.confirmed', amount: 10 })?.status).toBe('paid')
  })

  it('authorized conta como paga, salvo captura explicitamente pendente', () => {
    expect(generic('authorized')?.status).toBe('paid')
    expect(generic('authorized', { captured: false })?.status).toBe('waiting_payment')
  })

  it('status desconhecido nao vira pedido', () => {
    expect(generic('em_analise_xyz')).toBeNull()
  })

  it('data de aprovacao ausente nao reaproveita a de criacao', () => {
    const o = generic('paid')!
    expect(Date.now() - Date.parse(o.approvedAt!)).toBeLessThan(5000)
    expect(generic('paid', { paid_at: '2026-09-03T10:00:00Z' })?.approvedAt).toBe('2026-09-03T10:00:00.000Z')
  })

  it('guarda os ids alternativos', () => {
    expect(generic('paid', { transaction_id: 't9' })?.aliases).toEqual(['o1', 't9'])
  })
})

describe('adaptadores por plataforma', () => {
  it('Kirvano: Pix e boleto expirados', () => {
    expect(normalize('kirvano', { event: 'PIX_EXPIRED', sale_id: 's1', total_price: 'R$ 10,00' })?.status).toBe('refused')
    expect(normalize('kirvano', { event: 'BANK_SLIP_EXPIRED', sale_id: 's1', total_price: 'R$ 10,00' })?.status).toBe('refused')
  })

  it('Kirvano: aprovada sem data nao usa created_at', () => {
    const o = normalize('kirvano', { event: 'SALE_APPROVED', sale_id: 's1', checkout_id: 'c1', total_price: 'R$ 10,00', created_at: '2026-01-01T00:00:00Z' })!
    expect(o.createdAt).toBe('2026-01-01T00:00:00.000Z')
    expect(Date.now() - Date.parse(o.approvedAt!)).toBeLessThan(5000)
    expect(o.aliases).toEqual(['s1', 'c1'])
  })

  it('Cakto: pix expirado e boleto vencido', () => {
    const base = { data: { id: 'c1', amount: 10, paymentMethod: 'pix' } }
    expect(normalize('cakto', { ...base, event: 'pix_expirado' })?.status).toBe('refused')
    expect(normalize('cakto', { ...base, event: 'boleto_vencido' })?.status).toBe('refused')
    expect(normalize('generic', { ...base, event: 'boleto_vencido' })?.status).toBe('refused')
  })

  it('Hotmart, Kiwify, Lowify, Wiapy e XPag aceitam os status comuns', () => {
    expect(normalize('hotmart', { event: 'PURCHASE_BLOCKED', data: { purchase: { transaction: 'h1' } } })?.status).toBe('refused')
    expect(normalize('hotmart', { event: 'X', data: { purchase: { transaction: 'h1', status: 'completed' } } })?.status).toBe('paid')
    expect(normalize('kiwify', { order_id: 'k1', order_status: 'Pix_Created' })?.status).toBe('waiting_payment')
    expect(normalize('lowify', { order_id: 'l1', event: 'sale.expired', sale_amount: 10 })?.status).toBe('refused')
    expect(normalize('wiapy', { payment: { id: 'w1', status: 'expired', amount: 100 } })?.status).toBe('refused')
    expect(normalize('xpag', { event: 'checkout.expired', order: { reference: 'x1', amount: 10 } })?.status).toBe('refused')
    expect(normalize('xpag', { event: 'checkout.updated', order: { reference: 'x1', amount: 10, status: ' Confirmed ' } })?.status).toBe('paid')
  })
})
