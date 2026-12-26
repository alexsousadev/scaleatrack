import { seal, secretSuffix } from '@/lib/auth/secret-box'
import { NextResponse } from 'next/server'
import { db, initDb, newId } from '@/lib/db'
import { route, z } from '@/lib/http/route'

const validPixelId = (v: unknown) => /^\d{10,20}$/.test(String(v ?? '').trim())

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const GET = route({ auth: 'panel' }, async ({ req }) => {
  const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
  await initDb()
  const [pixels, domainRow] = await Promise.all([
    db.execute({ sql: `SELECT * FROM pixels WHERE dashboard_id = ? AND offer_id IS NULL ORDER BY created_at DESC`, args: [dashboardId] }),
    db.execute({ sql: `SELECT value FROM settings WHERE key = ?`, args: [`tracking_domain:${dashboardId}`] }),
  ])
  const out = []
  for (const p of pixels.rows as any[]) {
    const t = await db.execute({
      sql: `SELECT id, platform_pixel_id, name, test_code, capi_token FROM pixel_targets WHERE pixel_id = ?`,
      args: [p.id],
    })
    const targets = (t.rows as any[]).map(({ capi_token, ...rest }) => ({ ...rest, capi_token_suffix: secretSuffix(capi_token, 6) }))
    out.push({ ...p, targets }) // capi_token nunca sai daqui
  }
  return NextResponse.json({ pixels: out, trackingDomain: String((domainRow.rows[0] as any)?.value || '') })
})

export const POST = route({ auth: 'panel', body: z.looseObject({ allowedDomain: z.any(), atcDetectionType: z.any(), atcDetectionValue: z.any(), browserPixel: z.any(), dashboardId: z.any(), icDetectionType: z.any(), icDetectionValue: z.any(), leadDetectionValue: z.any(), name: z.any(), sendAddToCart: z.any(), sendInitiateCheckout: z.any(), sendIpRule: z.any(), sendLead: z.any(), sendPageView: z.any(), sendPurchaseType: z.any(), sendValueType: z.any(), targets: z.any(), type: z.any() }) }, async ({ body }) => {
  const b = body
  await initDb()
  const existing = await db.execute({ sql: `SELECT COUNT(*) AS total FROM pixels WHERE dashboard_id = ? AND offer_id IS NULL`, args: [b.dashboardId] })
  if (Number((existing.rows[0] as any)?.total || 0) >= 5) {
    return NextResponse.json({ error: 'limite de 5 pixels atingido' }, { status: 400 })
  }
  const id = newId()
  await db.execute({
    sql: `INSERT INTO pixels (id, dashboard_id, name, type, send_purchase_type, send_value_type, send_ip_rule,
                              send_initiate_checkout, ic_detection_type, ic_detection_value,
                              send_lead, lead_detection_value, send_add_to_cart, atc_detection_type, atc_detection_value, allowed_domain, send_page_view, browser_pixel)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    args: [
      id, b.dashboardId, b.name || 'Pixel', b.type || 'Meta',
      b.sendPurchaseType || 'paid_sales_only', b.sendValueType || 'commission', b.sendIpRule || 'ipv6_fallback_ipv4',
      b.sendInitiateCheckout ? 1 : 0, b.icDetectionType ?? null, b.icDetectionValue ?? null,
      b.sendLead ? 1 : 0, b.leadDetectionValue ?? null,
      b.sendAddToCart ? 1 : 0, b.atcDetectionType ?? null, b.atcDetectionValue ?? null,
      b.allowedDomain ?? null, b.sendPageView === false ? 0 : 1, b.browserPixel === false ? 0 : 1,
    ],
  })
  for (const t of b.targets || []) {
    if (!validPixelId(t.platformPixelId)) return NextResponse.json({ error: 'O ID do pixel tem só números (10 a 20 dígitos).' }, { status: 400 })
  }
  for (const t of b.targets || []) {
    await db.execute({
      sql: `INSERT INTO pixel_targets (id, pixel_id, platform_pixel_id, name, capi_token, test_code) VALUES (?,?,?,?,?,?)`,
      args: [newId(), id, String(t.platformPixelId), t.name ?? null, seal(t.capiToken ?? null), t.testCode ?? null],
    })
  }
  return NextResponse.json({ id })
})

export const PATCH = route({ auth: 'panel', body: z.looseObject({ allowedDomain: z.any(), atcDetectionType: z.any(), atcDetectionValue: z.any(), browserPixel: z.any(), enabled: z.any(), icDetectionType: z.any(), icDetectionValue: z.any(), id: z.any(), leadDetectionValue: z.any(), name: z.any(), sendAddToCart: z.any(), sendInitiateCheckout: z.any(), sendIpRule: z.any(), sendLead: z.any(), sendPageView: z.any(), sendPurchaseType: z.any(), sendValueType: z.any(), targets: z.any() }) }, async ({ body }) => {
  const b = body
  await initDb()
  if (typeof b.enabled === 'boolean' && Object.keys(b).length <= 2) {
    await db.execute({
      sql: `UPDATE pixels SET enabled = ? WHERE id = ?`,
      args: [b.enabled ? 1 : 0, b.id],
    })
    return NextResponse.json({ ok: true })
  }

  await db.execute({
    sql: `UPDATE pixels
          SET name = ?, send_purchase_type = ?, send_value_type = ?, send_ip_rule = ?,
              send_initiate_checkout = ?, ic_detection_type = ?, ic_detection_value = ?,
              send_lead = ?, lead_detection_value = ?,
              send_add_to_cart = ?, atc_detection_type = ?, atc_detection_value = ?,
              allowed_domain = ?, send_page_view = ?, browser_pixel = ?
          WHERE id = ?`,
    args: [
      b.name || 'Pixel',
      b.sendPurchaseType || 'paid_sales_only',
      b.sendValueType || 'commission',
      b.sendIpRule || 'ipv6_fallback_ipv4',
      b.sendInitiateCheckout ? 1 : 0, b.icDetectionType ?? null, b.icDetectionValue ?? null,
      b.sendLead ? 1 : 0, b.leadDetectionValue ?? null,
      b.sendAddToCart ? 1 : 0, b.atcDetectionType ?? null, b.atcDetectionValue ?? null,
      b.allowedDomain ?? null, b.sendPageView === false ? 0 : 1, b.browserPixel === false ? 0 : 1,
      b.id,
    ],
  })
  const targets: any[] = Array.isArray(b.targets) ? b.targets : []
  if (targets.some((t) => !validPixelId(t?.platformPixelId))) {
    return NextResponse.json({ error: 'O ID do pixel tem só números (10 a 20 dígitos).' }, { status: 400 })
  }
  for (const target of targets) {
    const hasToken = typeof target.capiToken === 'string' && target.capiToken.trim() !== ''
    const base = [String(target.platformPixelId).trim(), target.name ?? null, target.testCode ?? null]
    if (target.id) {
      // So mexe no destino que e deste pixel.
      await db.execute({
        sql: `UPDATE pixel_targets SET platform_pixel_id = ?, name = ?, test_code = ?${hasToken ? ', capi_token = ?' : ''}
              WHERE id = ? AND pixel_id = ?`,
        args: hasToken ? [...base, seal(target.capiToken.trim()), target.id, b.id] : [...base, target.id, b.id],
      })
    } else {
      await db.execute({
        sql: `INSERT INTO pixel_targets (id, pixel_id, platform_pixel_id, name, capi_token, test_code) VALUES (?,?,?,?,?,?)`,
        args: [newId(), b.id, base[0], base[1], hasToken ? seal(target.capiToken.trim()) : null, base[2]],
      })
    }
  }
  return NextResponse.json({ ok: true })
})

export const DELETE = route({ auth: 'panel' }, async ({ req }) => {
  const id = req.nextUrl.searchParams.get('id') || ''
  await initDb()
  await db.execute({ sql: `DELETE FROM pixel_targets WHERE pixel_id = ?`, args: [id] })
  await db.execute({ sql: `DELETE FROM capi_queue WHERE pixel_id = ? AND status != 'sent'`, args: [id] })
  await db.execute({ sql: `DELETE FROM pixels WHERE id = ?`, args: [id] })
  return NextResponse.json({ ok: true })
})
