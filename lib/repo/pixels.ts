import { queryRows, queryOne, run } from '../db/query'
import type { Args } from '../db/query'
import type { PixelRow } from '../db/types'

export type PixelSettings = {
  name?: string; sendPurchaseType?: string; sendValueType?: string; sendIpRule?: string
  sendInitiateCheckout?: unknown; icDetectionType?: unknown; icDetectionValue?: unknown
  sendLead?: unknown; leadDetectionValue?: unknown
  sendAddToCart?: unknown; atcDetectionType?: unknown; atcDetectionValue?: unknown
  allowedDomain?: unknown; sendPageView?: unknown; browserPixel?: unknown
}

const asValue = (v: unknown) => (v ?? null) as Args[number]

function settingsArgs(b: PixelSettings): Args {
  return [
    b.sendInitiateCheckout ? 1 : 0, asValue(b.icDetectionType), asValue(b.icDetectionValue),
    b.sendLead ? 1 : 0, asValue(b.leadDetectionValue),
    b.sendAddToCart ? 1 : 0, asValue(b.atcDetectionType), asValue(b.atcDetectionValue),
    asValue(b.allowedDomain), b.sendPageView === false ? 0 : 1, b.browserPixel === false ? 0 : 1,
  ]
}

export type PixelListRow = { id: string; [column: string]: unknown }
export type PixelTargetListRow = { id: string; platform_pixel_id: string; name: string | null; test_code: string | null; capi_token: string | null }

export function listStandalonePixels(dashboardId: string) {
  return queryRows<PixelListRow>(`SELECT * FROM pixels WHERE dashboard_id = ? AND offer_id IS NULL ORDER BY created_at DESC`, [dashboardId])
}

export function listPixelTargets(pixelId: string) {
  return queryRows<PixelTargetListRow>(`SELECT id, platform_pixel_id, name, test_code, capi_token FROM pixel_targets WHERE pixel_id = ?`, [pixelId])
}

export async function countStandalonePixels(dashboardId: string) {
  return Number((await queryOne<{ total: number }>(`SELECT COUNT(*) AS total FROM pixels WHERE dashboard_id = ? AND offer_id IS NULL`, [dashboardId]))?.total || 0)
}

export async function insertPixel(id: string, dashboardId: string, b: PixelSettings & { type?: string }) {
  await run(
    `INSERT INTO pixels (id, dashboard_id, name, type, send_purchase_type, send_value_type, send_ip_rule,
                              send_initiate_checkout, ic_detection_type, ic_detection_value,
                              send_lead, lead_detection_value, send_add_to_cart, atc_detection_type, atc_detection_value, allowed_domain, send_page_view, browser_pixel)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      id, dashboardId, b.name || 'Pixel', b.type || 'Meta',
      b.sendPurchaseType || 'paid_sales_only', b.sendValueType || 'commission', b.sendIpRule || 'ipv6_fallback_ipv4',
      ...settingsArgs(b),
    ],
  )
}

export async function insertPixelTarget(id: string, pixelId: string, platformPixelId: string, name: string | null, sealedToken: string | null, testCode: string | null) {
  await run(`INSERT INTO pixel_targets (id, pixel_id, platform_pixel_id, name, capi_token, test_code) VALUES (?,?,?,?,?,?)`, [id, pixelId, platformPixelId, name, sealedToken, testCode])
}

export async function setPixelEnabled(id: string, enabled: boolean) {
  await run(`UPDATE pixels SET enabled = ? WHERE id = ?`, [enabled ? 1 : 0, id])
}

export async function updatePixel(id: string, b: PixelSettings) {
  await run(
    `UPDATE pixels
          SET name = ?, send_purchase_type = ?, send_value_type = ?, send_ip_rule = ?,
              send_initiate_checkout = ?, ic_detection_type = ?, ic_detection_value = ?,
              send_lead = ?, lead_detection_value = ?,
              send_add_to_cart = ?, atc_detection_type = ?, atc_detection_value = ?,
              allowed_domain = ?, send_page_view = ?, browser_pixel = ?
          WHERE id = ?`,
    [b.name || 'Pixel', b.sendPurchaseType || 'paid_sales_only', b.sendValueType || 'commission', b.sendIpRule || 'ipv6_fallback_ipv4', ...settingsArgs(b), id],
  )
}

/** So mexe no destino que e deste pixel. */
export async function updateOwnedPixelTarget(pixelId: string, targetId: string, platformPixelId: string, name: string | null, testCode: string | null, sealedToken: string | null) {
  const hasToken = sealedToken !== null
  await run(
    `UPDATE pixel_targets SET platform_pixel_id = ?, name = ?, test_code = ?${hasToken ? ', capi_token = ?' : ''}
              WHERE id = ? AND pixel_id = ?`,
    hasToken ? [platformPixelId, name, testCode, sealedToken, targetId, pixelId] : [platformPixelId, name, testCode, targetId, pixelId],
  )
}

export async function deletePixel(id: string) {
  await run(`DELETE FROM pixel_targets WHERE pixel_id = ?`, [id])
  await run(`DELETE FROM capi_queue WHERE pixel_id = ? AND status != 'sent'`, [id])
  await run(`DELETE FROM pixels WHERE id = ?`, [id])
}

export async function pixelDashboardId(id: string) {
  const r = await queryOne<{ dashboard_id: string }>(`SELECT dashboard_id FROM pixels WHERE id = ?`, [id])
  return r ? String(r.dashboard_id) : undefined
}

export type PixelWithTargets = PixelRow & { meta_ids: string | null }

/** Pixels da operacao inteira, da oferta e das ofertas juntadas a ela. */
export function pixelRowsFor(dashboardId: string, offerId: string | null) {
  return queryRows<PixelWithTargets>(
    `SELECT p.*, (SELECT group_concat(t.platform_pixel_id) FROM pixel_targets t WHERE t.pixel_id = p.id) AS meta_ids
     FROM pixels p WHERE p.dashboard_id = ? AND (p.offer_id IS NULL OR p.offer_id = ? OR p.offer_id IN (SELECT id FROM offers WHERE merged_into = ?))`,
    [dashboardId, offerId ?? '', offerId ?? ''],
  )
}
