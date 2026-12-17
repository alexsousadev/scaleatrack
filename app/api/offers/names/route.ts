import { NextRequest, NextResponse } from 'next/server'
import { db, initDb } from '@/lib/db'
import { listOffers, offerOfProduct, withMerged } from '@/lib/offer-config'
import type { Alias } from '@/lib/mask-names'
import { errorResponse } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Apelido de cada oferta e produto, para o modo que esconde os nomes. O numero segue a ordem de cadastro. */
export async function GET(req: NextRequest) {
  try {
    const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
    await initDb()
    const [all, products] = await Promise.all([
      listOffers(dashboardId),
      db.execute({ sql: `SELECT product_name AS name FROM order_items WHERE dashboard_id = ? AND product_name <> '' GROUP BY product_name ORDER BY MIN(rowid)`, args: [dashboardId] }),
    ])
    const offers = [...all].reverse()
    const alias = new Map(offers.map((o, i) => [o.id, `Oferta ${i + 1}`]))
    const names: Alias[] = []
    for (const o of offers) for (const m of withMerged(o)) {
      names.push({ name: m.name, alias: alias.get(o.id)! })
      for (const p of m.products) names.push({ name: p, alias: alias.get(o.id)! })
      const page = m.pageUrl.replace(/^https?:\/\//, '').replace(/\/+$/, '')
      if (page) names.push({ name: page, alias: 'página oculta' })
    }
    let loose = 0
    for (const p of products.rows as any[]) {
      const own = offerOfProduct(offers, String(p.name))
      names.push({ name: String(p.name), alias: own ? alias.get(own.id)! : `Produto ${++loose}` })
    }
    return NextResponse.json({ names })
  } catch (e) {
    return errorResponse(e)
  }
}
