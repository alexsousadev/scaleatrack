import { unseal } from '../auth/secret-box'
import { errMessage } from '../errors'
import { createHash } from 'crypto'
import { db, initDb, newId } from '../db'
import { typedRows } from '../db/query'
import type { PixelRow, PixelTargetRow } from '../db/types'
import { GRAPH, MetaApiError, metaRequest } from './client'


const sha256 = (v: string) => createHash('sha256').update(v.trim().toLowerCase()).digest('hex')
/** "João" e "joao" precisam dar o mesmo hash: a Meta casa nomes sem acento e sem espaco. */
const nameKey = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '')
const stripAccents = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()

const COUNTRY_ISO2: Record<string, string> = {
  bra: 'br', brasil: 'br', brazil: 'br',
  usa: 'us', 'united states': 'us', 'united states of america': 'us', 'estados unidos': 'us', eua: 'us',
  prt: 'pt', portugal: 'pt',
  esp: 'es', espana: 'es', espanha: 'es', spain: 'es',
  mex: 'mx', mexico: 'mx',
  arg: 'ar', argentina: 'ar',
  col: 'co', colombia: 'co',
  chl: 'cl', chile: 'cl',
  per: 'pe', peru: 'pe',
  ury: 'uy', uruguai: 'uy', uruguay: 'uy',
  pry: 'py', paraguai: 'py', paraguay: 'py',
  ecu: 'ec', equador: 'ec', ecuador: 'ec',
  bol: 'bo', bolivia: 'bo',
  ven: 've', venezuela: 've',
  can: 'ca', canada: 'ca',
  gbr: 'gb', uk: 'gb', 'united kingdom': 'gb', 'reino unido': 'gb', inglaterra: 'gb',
  fra: 'fr', franca: 'fr', france: 'fr',
  ita: 'it', italia: 'it', italy: 'it',
  deu: 'de', alemanha: 'de', germany: 'de',
  aus: 'au', australia: 'au',
  jpn: 'jp', japao: 'jp', japan: 'jp',
  nld: 'nl', holanda: 'nl', netherlands: 'nl', 'paises baixos': 'nl',
  che: 'ch', suica: 'ch', switzerland: 'ch',
  irl: 'ie', irlanda: 'ie', ireland: 'ie',
  pan: 'pa', panama: 'pa',
  cri: 'cr', 'costa rica': 'cr',
  dom: 'do', 'republica dominicana': 'do', 'dominican republic': 'do',
  gtm: 'gt', guatemala: 'gt',
  hnd: 'hn', honduras: 'hn',
  slv: 'sv', 'el salvador': 'sv',
  nic: 'ni', nicaragua: 'ni',
  ang: 'ao', ago: 'ao', angola: 'ao',
  moz: 'mz', mocambique: 'mz', mozambique: 'mz',
}

const BR_STATES: Record<string, string> = {
  acre: 'ac', alagoas: 'al', amapa: 'ap', amazonas: 'am', bahia: 'ba', ceara: 'ce',
  'distrito federal': 'df', 'espirito santo': 'es', goias: 'go', maranhao: 'ma',
  'mato grosso': 'mt', 'mato grosso do sul': 'ms', 'minas gerais': 'mg', para: 'pa',
  paraiba: 'pb', parana: 'pr', pernambuco: 'pe', piaui: 'pi', 'rio de janeiro': 'rj',
  'rio grande do norte': 'rn', 'rio grande do sul': 'rs', rondonia: 'ro', roraima: 'rr',
  'santa catarina': 'sc', 'sao paulo': 'sp', sergipe: 'se', tocantins: 'to',
}

/** ISO 3166-1 alpha-2 em minusculo (ex.: "Brasil" -> "br"). */
export function normalizeCountry(v: string): string | null {
  const s = stripAccents(v).replace(/\s+/g, ' ')
  if (!s) return null
  if (/^[a-z]{2}$/.test(s)) return s === 'uk' ? 'gb' : s
  return COUNTRY_ISO2[s] ?? null
}

/** Cidade sem acento, espaco ou pontuacao (ex.: "São Paulo" -> "saopaulo"). */
export function normalizeCity(v: string): string | null {
  const s = nameKey(v)
  return s || null
}

/** Estado em sigla de 2 letras minusculas (ex.: "São Paulo" -> "sp"). */
export function normalizeState(v: string): string | null {
  const s = stripAccents(v).replace(/\s+/g, ' ')
  if (!s) return null
  if (/^[a-z]{2}$/.test(s)) return s
  return BR_STATES[s] ?? null
}

/** CEP/ZIP em minusculo, so letras e digitos (ex.: "01310-100" -> "01310100"). */
export function normalizeZip(v: string): string | null {
  const s = v.toLowerCase().replace(/[^a-z0-9]/g, '')
  return s || null
}

export function hashEmail(email: string): string | null {
  const clean = email.trim().toLowerCase()
  return clean && clean.includes('@') ? sha256(clean) : null
}

export function hashPhone(phone: string, country?: string | null, currency?: string | null): string | null {
  const ph = normalizePhone(phone, country, currency)
  return ph ? sha256(ph) : null
}

/** Telefone com DDI, so digitos. BR sem DDI (10-11 digitos) ganha 55. */
export function normalizePhone(phone: string, country?: string | null, currency?: string | null): string | null {
  let d = phone.replace(/\D/g, '').replace(/^0+/, '')
  if (!d) return null
  const c = (country || '').trim().toUpperCase()
  const br = c === 'BR' || c === 'BRA' || c === 'BRASIL' || c === 'BRAZIL' || (!c && (currency || 'BRL').toUpperCase() === 'BRL')
  if (br && (d.length === 10 || d.length === 11)) d = '55' + d
  return d.length >= 8 ? d : null
}

export type CapiEvent = {
  eventName: 'Purchase' | 'InitiateCheckout' | 'AddPaymentInfo' | 'Lead' | 'AddToCart' | 'PageView' | 'ViewContent'
  eventId: string
  eventTime: number // epoch em segundos
  sourceUrl?: string | null
  valueCents?: number
  currency?: string
  orderId?: string | null
  contentIds?: string[] | null
  contentName?: string | null
  contentType?: string | null
  numItems?: number | null
  email?: string | null
  phone?: string | null
  firstName?: string | null
  lastName?: string | null
  city?: string | null
  state?: string | null
  zip?: string | null
  country?: string | null
  ip?: string | null
  userAgent?: string | null
  fbp?: string | null
  fbc?: string | null
  visitorId?: string | null
}

/** Enfileira o evento uma unica vez por pixel. Reenvios do gateway sao ignorados. */
/** Sem gravar: para juntar com outras escritas numa viagem so ao banco. */
export const capiInsert = (dashboardId: string, pixelId: string, event: CapiEvent) => ({
  sql: `INSERT OR IGNORE INTO capi_queue (id, dashboard_id, pixel_id, event_name, event_id, payload) VALUES (?,?,?,?,?,?)`,
  args: [newId(), dashboardId, pixelId, event.eventName, event.eventId, JSON.stringify(event)],
})

export async function enqueueCapi(dashboardId: string, pixelId: string, event: CapiEvent) {
  await initDb()
  await db.execute(capiInsert(dashboardId, pixelId, event))
}

export function buildPayload(e: CapiEvent, sendIpRule: string) {
  const user: Record<string, unknown> = {}
  const em = e.email ? hashEmail(e.email) : null
  if (em) user.em = [em]
  const ph = e.phone ? hashPhone(e.phone, e.country, e.currency) : null
  if (ph) user.ph = [ph]
  const fn = e.firstName ? nameKey(e.firstName) : ''
  if (fn) user.fn = [sha256(fn)]
  const ln = e.lastName ? nameKey(e.lastName) : ''
  if (ln) user.ln = [sha256(ln)]
  const ct = e.city ? normalizeCity(e.city) : null
  if (ct) user.ct = [sha256(ct)]
  const st = e.state ? normalizeState(e.state) : null
  if (st) user.st = [sha256(st)]
  const zp = e.zip ? normalizeZip(e.zip) : null
  if (zp) user.zp = [sha256(zp)]
  const country = e.country ? normalizeCountry(e.country) : null
  if (country) user.country = [sha256(country)]
  // O mesmo external_id em todos os eventos liga a visita a compra.
  const externalIds = [...new Set([e.visitorId, e.email].filter(Boolean).map((v) => sha256(v!)))]
  if (externalIds.length) user.external_id = externalIds
  if (e.fbp) user.fbp = e.fbp
  if (e.fbc) user.fbc = e.fbc
  if (e.userAgent) user.client_user_agent = e.userAgent

  if (e.ip && sendIpRule !== 'no_ip') {
    const isV6 = e.ip.includes(':')
    // "so IPv6" existe porque IP de servidor/IPv4 compartilhado polui a atribuicao.
    if (sendIpRule === 'ipv6_fallback_ipv4' || (sendIpRule === 'ipv6_only_no_fallback' && isV6)) {
      user.client_ip_address = e.ip
    }
  }

  const custom: Record<string, unknown> = {}
  if (e.valueCents != null) {
    custom.value = e.valueCents / 100
    custom.currency = e.currency || 'BRL'
  }
  if (e.orderId) custom.order_id = e.orderId
  if (e.contentIds?.length) {
    custom.content_ids = e.contentIds
    custom.content_type = e.contentType || 'product'
  }
  if (e.contentName) custom.content_name = e.contentName
  if (e.numItems != null && e.numItems > 0) custom.num_items = e.numItems

  return {
    event_name: e.eventName,
    // Relogio do gateway adiantado: a Meta recusa evento no futuro.
    event_time: Math.min(e.eventTime, Math.floor(Date.now() / 1000)),
    event_id: e.eventId, // dedupe com o pixel do navegador
    event_source_url: e.sourceUrl || undefined,
    action_source: 'website',
    user_data: user,
    custom_data: Object.keys(custom).length ? custom : undefined,
  }
}

type QueueRow = { id: string; pixel_id: string; payload: string; attempts: number }
type PixelHead = Pick<PixelRow, 'id' | 'enabled' | 'send_ip_rule'>
type Pixels = Map<string, { pixel: PixelHead; targets: PixelTargetRow[] }>

/** Os pixels de uma rodada inteira em duas consultas, em vez de duas por evento. */
async function loadPixels(ids: string[]): Promise<Pixels> {
  const list = JSON.stringify([...new Set(ids)])
  const [pixels, targets] = await Promise.all([
    db.execute({ sql: `SELECT id, enabled, send_ip_rule FROM pixels WHERE id IN (SELECT value FROM json_each(?))`, args: [list] }),
    db.execute({ sql: `SELECT * FROM pixel_targets WHERE pixel_id IN (SELECT value FROM json_each(?))`, args: [list] }),
  ])
  return new Map(typedRows<PixelHead>(pixels).map((p) => [String(p.id), { pixel: p, targets: typedRows<PixelTargetRow>(targets).filter((t) => String(t.pixel_id) === String(p.id)) }]))
}

async function sendEvent(row: QueueRow, pixels: Pixels): Promise<string | null> {
  const found = pixels.get(String(row.pixel_id))
  const pixel = found?.pixel
  if (!pixel || !pixel.enabled) return 'pixel inativo'
  const targets = found.targets
  const ready = targets.filter((t) => t.capi_token).map((t) => ({ ...t, capi_token: unseal(t.capi_token), test_code: t.test_code }))
  if (!ready.length) return 'pixel sem token da API de Conversoes'

  const data = buildPayload(JSON.parse(row.payload), pixel.send_ip_rule)
  let error: string | null = null
  for (const t of ready) {
    try {
      await metaRequest(`${GRAPH}/${t.platform_pixel_id}/events`, {
        method: 'POST',
        timeoutMs: 15000,
        attempts: 1,
        body: JSON.stringify({
          data: [data],
          access_token: t.capi_token,
          ...(t.test_code ? { test_event_code: t.test_code } : {}),
        }),
        headers: { 'Content-Type': 'application/json' },
      })
    } catch (e) {
      error = (e instanceof MetaApiError && e.userMessage) || errMessage(e) || 'falha de rede'
    }
  }
  return error
}

/**
 * Processa a fila. Roda logo apos cada evento e tambem no cron, que cobre as novas tentativas.
 * A reserva (status 'sending') impede que duas execucoes enviem o mesmo evento.
 */
export async function flushCapiQueue(limit = 100) {
  await initDb()
  const claimed = await db.execute({
    sql: `UPDATE capi_queue SET status = 'sending', attempts = attempts + 1, next_attempt_at = datetime('now', '+5 minutes')
          WHERE id IN (
            SELECT id FROM capi_queue
            WHERE (status = 'pending' AND (next_attempt_at IS NULL OR next_attempt_at <= datetime('now')))
               OR (status = 'sending' AND next_attempt_at <= datetime('now'))
            ORDER BY created_at LIMIT ?
          ) RETURNING *`,
    args: [limit],
  })

  let sent = 0
  let failed = 0
  const pixels = claimed.rows.length ? await loadPixels(claimed.rows.map((r) => String(r.pixel_id))) : new Map()
  const deliver = async (row: QueueRow) => {
    const error = await sendEvent(row, pixels).catch((e) => errMessage(e) || 'falha')
    if (!error) {
      await db.execute({ sql: `UPDATE capi_queue SET status='sent', sent_at=datetime('now'), last_error=NULL WHERE id = ?`, args: [row.id] })
      sent++
      return
    }
    // Espera crescente: 2, 8, 32 e 128 minutos. Depois da quinta tentativa, desiste.
    const attempts = Number(row.attempts)
    await db.execute({
      sql: `UPDATE capi_queue SET last_error = ?, status = ?, next_attempt_at = datetime('now', ?) WHERE id = ?`,
      args: [String(error).slice(0, 500), attempts >= 5 ? 'failed' : 'pending', `+${2 * 4 ** (attempts - 1)} minutes`, row.id],
    })
    failed++
  }
  // Dez por vez: um por um, uma fila cheia estourava o tempo da funcao.
  const queue = [...typedRows<QueueRow>(claimed)]
  await Promise.all(Array.from({ length: 10 }, async () => { for (let row; (row = queue.shift()); ) await deliver(row) }))

  return { sent, failed, picked: claimed.rows.length }
}
