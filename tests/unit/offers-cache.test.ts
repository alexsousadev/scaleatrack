import { describe, expect, it } from 'vitest'
import { db, newId } from '@/lib/db'
import { listOffers } from '@/lib/offers/offer-config'
import { insertOffer, updateOfferColumns, deleteOffer } from '@/lib/repo/offers'
import { freshDashboard } from './helpers'

describe('cache de ofertas', () => {
  it('serve do cache por 60s e invalida em cada mutacao', async () => {
    const d = await freshDashboard()
    expect(await listOffers(d)).toHaveLength(0)

    const id = newId()
    await db.execute({ sql: `INSERT INTO offers (id, dashboard_id, name) VALUES (?,?,'Direto')`, args: [id, d] })
    expect(await listOffers(d)).toHaveLength(0)

    const second = newId()
    await insertOffer(second, d, 'Nova', [], null)
    expect((await listOffers(d)).map((o) => o.name).sort()).toEqual(['Direto', 'Nova'])

    await updateOfferColumns(second, { name: 'Renomeada' })
    expect((await listOffers(d)).map((o) => o.name).sort()).toEqual(['Direto', 'Renomeada'])

    await deleteOffer(second)
    expect((await listOffers(d)).map((o) => o.name)).toEqual(['Direto'])
  })

  it('uma leitura simultanea compartilha a consulta', async () => {
    const d = await freshDashboard()
    const [a, b] = await Promise.all([listOffers(d), listOffers(d)])
    expect(a).toBe(b)
  })
})
