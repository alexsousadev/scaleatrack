import { seal, secretSuffix } from '@/lib/auth/secret-box'
import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { db, initDb, newId } from '@/lib/db'
import { findOffer, listOffers, nameKey, OFFER_STAGES, offerIds, offerOfProduct } from '@/lib/offers/offer-config'
import { offerResolver } from '@/lib/offers/offers'
import { errorResponse } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status })
const MANUAL_STEPS = ['script', 'utms']

const strings = (v: unknown, max: number) => (Array.isArray(v) ? [...new Set(v.map((x) => String(x).trim()).filter(Boolean))].slice(0, max) : [])
const isUrl = (v: string) => { try { return /^https?:$/.test(new URL(v).protocol) } catch { return false } }

export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
    await initDb()
    const [offers, pixels, visits, products, hooks, landings, resolver, domainRow] = await Promise.all([
      listOffers(dashboardId),
      db.execute({
        sql: `SELECT p.offer_id, t.platform_pixel_id, t.test_code,
                     t.capi_token AS token_raw
              FROM pixels p JOIN pixel_targets t ON t.pixel_id = p.id WHERE p.dashboard_id = ? AND p.offer_id IS NOT NULL`,
        args: [dashboardId],
      }),
      db.execute({ sql: `SELECT offer_id, COUNT(*) AS total FROM visits WHERE dashboard_id = ? AND offer_id IS NOT NULL GROUP BY offer_id`, args: [dashboardId] }),
      db.execute({
        sql: `SELECT i.product_name AS name, COUNT(DISTINCT i.order_id) AS sales, AVG(i.is_bump) >= 0.5 AS bump FROM order_items i
              WHERE i.dashboard_id = ? GROUP BY i.product_name ORDER BY bump, sales DESC`,
        args: [dashboardId],
      }),
      db.execute({ sql: `SELECT platform, name FROM api_tokens WHERE dashboard_id = ? UNION SELECT platform, name FROM webhooks WHERE dashboard_id = ?`, args: [dashboardId, dashboardId] }),
      db.execute({
        sql: `SELECT campaign_id, landing, COUNT(*) AS ads, SUM(effective_status = 'ACTIVE') AS active FROM ad_objects
              WHERE dashboard_id = ? AND level = 'ad' AND campaign_id IS NOT NULL AND landing <> '' GROUP BY campaign_id, landing`,
        args: [dashboardId],
      }),
      offerResolver(dashboardId),
      db.execute({ sql: `SELECT value FROM settings WHERE key = ?`, args: [`tracking_domain:${dashboardId}`] }),
    ])
    // Pagina para quem nao cadastrou: o destino mais usado nos anuncios da oferta (ativos pesam mais).
    const score = new Map<string, Map<string, number>>()
    for (const r of landings.rows as any[]) {
      const offer = resolver.ofCampaign(String(r.campaign_id))
      if (!offer) continue
      const byUrl = score.get(offer) ?? new Map<string, number>()
      byUrl.set(String(r.landing), (byUrl.get(String(r.landing)) ?? 0) + Number(r.ads) + 10 * Number(r.active))
      score.set(offer, byUrl)
    }
    const adLanding = (name: string) => {
      const best = [...(score.get(name) ?? new Map<string, number>()).entries()].sort((a, b) => b[1] - a[1])[0]
      return best ? `https://${best[0]}` : ''
    }
    const sold = (products.rows as any[]).filter((p) => !Number(p.bump)).map((p) => String(p.name))
    return NextResponse.json({
      offers: offers.map((o) => {
        const p: any = (pixels.rows as any[]).find((x) => x.offer_id === o.id)
        return {
          ...o,
          merged: (o.merged ?? []).map((m) => ({ id: m.id, name: m.name })),
          // Produtos de outro nome ligados a mao.
          linked: o.products.filter((p) => nameKey(p) !== nameKey(o.name)),
          products: [...new Set([...o.products, ...sold.filter((p) => offerOfProduct(offers, p)?.id === o.id)])],
          // O token nunca sai daqui, so o final dele.
          pixel: p ? { id: String(p.platform_pixel_id), tokenSuffix: secretSuffix(p.token_raw, 4), testCode: p.test_code || '' } : null,
          adLanding: adLanding(o.name),
          visits: (visits.rows as any[]).filter((x) => offerIds(o).includes(String(x.offer_id))).reduce((sum, x) => sum + Number(x.total), 0),
        }
      }),
      products: (products.rows as any[]).map((p) => ({ name: String(p.name), sales: Number(p.sales), bump: !!Number(p.bump) })),
      // Nome antigo tambem conta: integracoes velhas foram gravadas como "generic".
      connected: [...new Set((hooks.rows as any[]).flatMap((h) => [h.platform, h.name]).map((v) => String(v || '').toLowerCase()))],
      trackingDomain: String((domainRow.rows[0] as any)?.value || ''),
    })
  } catch (e) {
    return errorResponse(e)
  }
}

export async function POST(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, name, products, pageUrl } = await req.json()
    const clean = String(name || '').trim().slice(0, 120)
    const page = String(pageUrl || '').trim()
    if (!dashboardId) return bad('Operação ausente.')
    if (!clean) return bad('Dê um nome para a oferta.')
    if (page && !isUrl(page)) return bad('A página de vendas precisa começar com https://')
    await initDb()
    const id = newId()
    await db.execute({
      sql: `INSERT INTO offers (id, dashboard_id, name, products, page_url) VALUES (?,?,?,?,?)`,
      args: [id, dashboardId, clean, JSON.stringify(strings(products, 50)), page || null],
    })
    return NextResponse.json({ id })
  } catch (e) {
    return errorResponse(e)
  }
}

/** Atualiza so o que veio: cada etapa salva a propria parte. */
export async function PATCH(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const b = await req.json()
    await initDb()
    const offer = await findOffer(String(b.dashboardId || ''), String(b.id || ''))
    if (!offer) return bad('Oferta não encontrada.', 404)

    const set: Record<string, string | null> = {}
    if (b.name !== undefined) {
      set.name = String(b.name).trim().slice(0, 120)
      if (!set.name) return bad('Dê um nome para a oferta.')
    }
    if (b.pageUrl !== undefined) {
      set.page_url = String(b.pageUrl).trim() || null
      if (set.page_url && !isUrl(set.page_url)) return bad('A página de vendas precisa começar com https://')
    }
    if (b.status === 'active' || b.status === 'paused') set.status = b.status
    if (b.stage !== undefined) {
      const stage = (OFFER_STAGES as readonly string[]).includes(String(b.stage)) ? String(b.stage) : null
      set.stage = stage
      // Conta os dias desde que entrou na fase; trocar para a mesma nao zera.
      if (stage !== offer.stage) set.stage_since = stage ? new Date().toISOString().slice(0, 10) : null
    }
    const added = strings([b.addProduct ?? '', ...(Array.isArray(b.addProducts) ? b.addProducts : [])], 50)
    if (b.removeProduct) set.products = JSON.stringify(offer.products.filter((p) => p !== b.removeProduct))
    if (added.length) {
      set.products = JSON.stringify([...new Set([...offer.products, ...added])].slice(-50))
      // Um produto pertence a uma oferta so: sai de qualquer outra.
      const others = (await listOffers(String(b.dashboardId))).filter((o) => o.id !== offer.id && o.products.some((p) => added.includes(p)))
      if (others.length) await db.batch(others.map((o) => ({ sql: `UPDATE offers SET products = ? WHERE id = ?`, args: [JSON.stringify(o.products.filter((p) => !added.includes(p))), o.id] })), 'write')
    }
    if (b.products !== undefined) set.products = JSON.stringify(strings(b.products, 50))
    if (b.checkoutPlatform !== undefined) set.checkout_platform = String(b.checkoutPlatform).slice(0, 30)
    if (b.checkoutLinks !== undefined) {
      const links = strings(b.checkoutLinks, 20)
      const wrong = links.find((l) => !isUrl(l))
      if (wrong) return bad(`Link inválido: ${wrong.slice(0, 80)}. Copie o endereço completo, com https://`)
      set.checkout_links = JSON.stringify(links)
    }
    if (b.step && MANUAL_STEPS.includes(b.step)) {
      const done = new Set(offer.doneSteps)
      if (b.done) done.add(b.step)
      else done.delete(b.step)
      set.done_steps = JSON.stringify([...done])
    }
    const mergeIds = strings(b.mergeIds, 50).filter((id) => id !== offer.id)
    if (mergeIds.length) {
      // Quem ja tinha outras juntas leva todas para a nova principal.
      await db.execute({
        sql: `UPDATE offers SET merged_into = ? WHERE dashboard_id = ? AND id <> ? AND (id IN (SELECT value FROM json_each(?)) OR merged_into IN (SELECT value FROM json_each(?)))`,
        args: [offer.id, b.dashboardId, offer.id, JSON.stringify(mergeIds), JSON.stringify(mergeIds)],
      })
    }
    if (b.splitId) await db.execute({ sql: `UPDATE offers SET merged_into = NULL WHERE dashboard_id = ? AND id = ? AND merged_into = ?`, args: [b.dashboardId, String(b.splitId), offer.id] })
    const columns = Object.keys(set)
    if (columns.length) {
      await db.execute({ sql: `UPDATE offers SET ${columns.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`, args: [...Object.values(set), offer.id] })
    }

    if (b.pixel === null) await removePixel(offer.id)
    else if (b.pixel) {
      const metaId = String(b.pixel.id || '').trim()
      const token = String(b.pixel.token || '').trim()
      if (!/^\d{10,20}$/.test(metaId)) return bad('O ID do pixel tem só números. Copie do Gerenciador de Eventos.')
      const current: any = (await db.execute({
        sql: `SELECT p.id, t.id AS target, t.platform_pixel_id, t.capi_token FROM pixels p JOIN pixel_targets t ON t.pixel_id = p.id WHERE p.offer_id = ?`,
        args: [offer.id],
      })).rows[0]
      // Um token serve a um pixel: ao trocar o ID, o antigo nao vale mais.
      if (!token && !(current?.capi_token && current.platform_pixel_id === metaId)) return bad('Cole o token da API de Conversões deste pixel.')
      const testCode = String(b.pixel.testCode || '').trim() || null
      if (current) {
        await db.execute({
          sql: `UPDATE pixel_targets SET platform_pixel_id = ?, test_code = ?, capi_token = COALESCE(?, capi_token) WHERE id = ?`,
          args: [metaId, testCode, token ? seal(token) : null, current.target],
        })
      } else {
        const id = newId()
        await db.batch([
          { sql: `INSERT INTO pixels (id, dashboard_id, offer_id, name, send_initiate_checkout, ic_detection_type, ic_detection_value) VALUES (?,?,?,?,1,'button_url_match','checkout')`, args: [id, b.dashboardId, offer.id, offer.name] },
          { sql: `INSERT INTO pixel_targets (id, pixel_id, platform_pixel_id, name, capi_token, test_code) VALUES (?,?,?,?,?,?)`, args: [newId(), id, metaId, offer.name, seal(token), testCode] },
        ], 'write')
      }
    }
    return NextResponse.json({ ok: true })
  } catch (e) {
    return errorResponse(e)
  }
}

async function removePixel(offerId: string) {
  const own = `SELECT id FROM pixels WHERE offer_id = ?`
  await db.batch([
    { sql: `DELETE FROM pixel_targets WHERE pixel_id IN (${own})`, args: [offerId] },
    { sql: `DELETE FROM capi_queue WHERE status != 'sent' AND pixel_id IN (${own})`, args: [offerId] },
    { sql: `DELETE FROM pixels WHERE offer_id = ?`, args: [offerId] },
  ], 'write')
}

/** Apaga o cadastro e o pixel. Vendas e visitas continuam. */
export async function DELETE(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const q = req.nextUrl.searchParams
    await initDb()
    const offer = await findOffer(q.get('dashboardId') || '', q.get('id') || '')
    if (!offer) return bad('Oferta não encontrada.', 404)
    await removePixel(offer.id)
    await db.execute({ sql: `DELETE FROM offer_links WHERE offer_id = ?`, args: [offer.id] })
    await db.execute({ sql: `UPDATE offers SET merged_into = NULL WHERE merged_into = ?`, args: [offer.id] })
    await db.execute({ sql: `DELETE FROM offers WHERE id = ?`, args: [offer.id] })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return errorResponse(e)
  }
}
