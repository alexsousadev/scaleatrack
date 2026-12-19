import { unseal } from './secret-box'
import { createHash } from 'crypto'
import { db, initDb, newId } from './db'

const VERSION = process.env.META_API_VERSION || 'v21.0'

const sha256 = (v: string) => createHash('sha256').update(v.trim().toLowerCase()).digest('hex')
/** "João" e "joao" precisam dar o mesmo hash: a Meta casa nomes sem acento e sem espaco. */
const nameKey = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '')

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
  eventName: 'Purchase' | 'InitiateCheckout' | 'Lead' | 'AddToCart' | 'PageView' | 'ViewContent'
  eventId: string
  eventTime: number // epoch em segundos
  sourceUrl?: string | null
  valueCents?: number
  currency?: string
  email?: string | null
  phone?: string | null
  firstName?: string | null
  lastName?: string | null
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
  if (e.email) user.em = [sha256(e.email)]
  const ph = e.phone ? normalizePhone(e.phone, e.country, e.currency) : null
  if (ph) user.ph = [sha256(ph)]
  const fn = e.firstName ? nameKey(e.firstName) : ''
  if (fn) user.fn = [sha256(fn)]
  const ln = e.lastName ? nameKey(e.lastName) : ''
  if (ln) user.ln = [sha256(ln)]
  if (e.country) user.country = [sha256(e.country)]
  // O mesmo external_id em todos os eventos liga a visita a compra.
  const externalIds = [e.visitorId, e.email].filter(Boolean).map((v) => sha256(v!))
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

type Pixels = Map<string, { pixel: any; targets: any[] }>

/** Os pixels de uma rodada inteira em duas consultas, em vez de duas por evento. */
async function loadPixels(ids: string[]): Promise<Pixels> {
  const list = JSON.stringify([...new Set(ids)])
  const [pixels, targets] = await Promise.all([
    db.execute({ sql: `SELECT id, enabled, send_ip_rule FROM pixels WHERE id IN (SELECT value FROM json_each(?))`, args: [list] }),
    db.execute({ sql: `SELECT * FROM pixel_targets WHERE pixel_id IN (SELECT value FROM json_each(?))`, args: [list] }),
  ])
  return new Map((pixels.rows as any[]).map((p) => [String(p.id), { pixel: p, targets: (targets.rows as any[]).filter((t) => String(t.pixel_id) === String(p.id)) }]))
}

async function sendEvent(row: any, pixels: Pixels): Promise<string | null> {
  const found = pixels.get(String(row.pixel_id))
  const pixel = found?.pixel
  if (!pixel || !pixel.enabled) return 'pixel inativo'
  const targets = found.targets
  const ready = targets.filter((t) => t.capi_token).map((t) => ({ ...t, capi_token: unseal(t.capi_token) }))
  if (!ready.length) return 'pixel sem token da API de Conversoes'

  const data = buildPayload(JSON.parse(row.payload), pixel.send_ip_rule)
  let error: string | null = null
  for (const t of ready) {
    try {
      const res = await fetch(`https://graph.facebook.com/${VERSION}/${t.platform_pixel_id}/events`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify({
          data: [data],
          access_token: t.capi_token,
          ...(t.test_code ? { test_event_code: t.test_code } : {}),
        }),
      })
      const json: any = await res.json().catch(() => null)
      if (!res.ok || json?.error) error = json?.error?.error_user_msg || json?.error?.message || `HTTP ${res.status}`
    } catch (e: any) {
      error = e?.message || 'falha de rede'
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
  const pixels = claimed.rows.length ? await loadPixels((claimed.rows as any[]).map((r) => String(r.pixel_id))) : new Map()
  const deliver = async (row: any) => {
    const error = await sendEvent(row, pixels).catch((e: any) => e?.message || 'falha')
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
  const queue = [...claimed.rows]
  await Promise.all(Array.from({ length: 10 }, async () => { for (let row; (row = queue.shift()); ) await deliver(row) }))

  return { sent, failed, picked: claimed.rows.length }
}
