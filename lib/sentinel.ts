import { db, initDb } from './db'
import type { DbRow } from './db/query'
import { errMessage, errProp } from './errors'
import { getFatigue } from './creatives/fatigue'
import { buildRange } from './metrics'
import { getSettings, sendPush } from './notifications/notifications'
import { listOffers } from './offers/offer-config'
import { offerResolver } from './offers/offers'
import { publicHost } from './recovery/recovery'
import { landingKey } from './tracking/attribution'
import type { NotificationSettings } from './notifications/notification-settings'

/* Sentinela de operacao: confere o que quebra em silencio e avisa por push, sem repetir o mesmo alerta. */

const COOLDOWN_HOURS = 6
const LONG_COOLDOWN_HOURS = 24
const SLOW_MS = 6000
const MIN_SPEND_CENTS = 3000
const MIN_CLICKS = 30

type Dash = { id: string; name: string; tz: number }
type Alert = { flag: keyof NotificationSettings; key: string; title: string; body: string; url: string; hours?: number }

const n = (v: unknown) => Number(v || 0)

/** Grava e devolve true so se o alerta nao saiu nas ultimas horas. */
async function claim(key: string, hours: number) {
  const now = Date.now()
  const r = await db.execute({ sql: `SELECT sent_at FROM sentinel_alerts WHERE key = ?`, args: [key] })
  if (r.rows.length && now - n((r.rows[0] as DbRow).sent_at) < hours * 3600 * 1000) return false
  await db.execute({ sql: `INSERT INTO sentinel_alerts (key, sent_at) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET sent_at = excluded.sent_at`, args: [key, now] })
  return true
}

/** Abre a pagina seguindo redirecionamentos, mas conferindo o destino de cada salto. */
export async function probe(url: string): Promise<{ ok: boolean; status?: number; ms: number; error?: string }> {
  const started = Date.now()
  try {
    let target = new URL(url)
    for (let hop = 0; hop < 4; hop++) {
      if (!/^https?:$/.test(target.protocol) || target.username || target.password || (target.port && target.port !== '80' && target.port !== '443') || !(await publicHost(target.hostname.replace(/^\[|\]$/g, '')))) return { ok: true, ms: 0 }
      const res = await fetch(target, { redirect: 'manual', signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'ScaleTrackSentinel/1.0' }, cache: 'no-store' })
      const next = res.headers.get('location')
      if (res.status >= 300 && res.status < 400 && next) { target = new URL(next, target); continue }
      await res.body?.cancel().catch(() => {})
      return { ok: res.status >= 200 && res.status < 300, status: res.status, ms: Date.now() - started }
    }
    return { ok: false, error: 'redirecionamentos demais', ms: Date.now() - started }
  } catch (e) {
    return { ok: false, error: errProp(e, 'name') === 'TimeoutError' ? 'sem resposta em 8s' : String(errProp(errProp(e, 'cause'), 'code') || '') || errMessage(e) || 'falha de rede', ms: Date.now() - started }
  }
}

async function pageAlerts(d: Dash, today: string): Promise<Alert[]> {
  const [spent, offers, resolver] = await Promise.all([
    db.execute({
      sql: `SELECT i.campaign_id FROM ad_insights i
            JOIN ad_objects c ON c.dashboard_id = i.dashboard_id AND c.level = 'campaign' AND c.object_id = i.campaign_id AND c.effective_status = 'ACTIVE'
            WHERE i.dashboard_id = ? AND i.date = ? AND i.campaign_id IS NOT NULL GROUP BY i.campaign_id HAVING SUM(i.spend_cents) > 0`,
      args: [d.id, today],
    }),
    listOffers(d.id),
    offerResolver(d.id),
  ])
  const names = new Set(spent.rows.map((r) => resolver.ofCampaign(String(r.campaign_id))).filter(Boolean))
  const pages = new Map<string, string>()
  for (const o of offers) if (names.has(o.name) && o.pageUrl && landingKey(o.pageUrl)) pages.set(o.pageUrl, o.name)
  const out: Alert[] = []
  await Promise.all([...pages].map(async ([url, name]) => {
    const r = await probe(url)
    if (r.ok && r.ms <= SLOW_MS) return
    const why = r.error ? r.error : !r.ok ? `status ${r.status}` : `lenta (${(r.ms / 1000).toFixed(1)}s)`
    out.push({ flag: 'alertPage', key: `page:${d.id}:${url}`, title: 'Página de vendas com problema', body: `${name}: ${why}. Tem anúncio gastando agora.`, url: '/ofertas' })
  }))
  return out
}

async function balanceAlerts(d: Dash, today: string): Promise<Alert[]> {
  const from = new Date(Date.parse(`${today}T00:00:00Z`) - 3 * 864e5).toISOString().slice(0, 10)
  const to = new Date(Date.parse(`${today}T00:00:00Z`) - 864e5).toISOString().slice(0, 10)
  const [accounts, spend] = await Promise.all([
    db.execute({ sql: `SELECT account_id, name, balance_cents FROM ad_accounts WHERE dashboard_id = ? AND platform = 'meta' AND enabled = 1 AND is_prepay = 1 AND balance_cents IS NOT NULL`, args: [d.id] }),
    db.execute({ sql: `SELECT account_id, SUM(spend_cents) AS spend FROM ad_insights WHERE dashboard_id = ? AND date BETWEEN ? AND ? GROUP BY account_id`, args: [d.id, from, to] }),
  ])
  const perDay = new Map(spend.rows.map((r) => [String(r.account_id), n(r.spend) / 3]))
  const out: Alert[] = []
  for (const a of accounts.rows) {
    const daily = perDay.get(String(a.account_id)) ?? 0
    if (daily <= 0) continue
    const hours = Math.max(0, n(a.balance_cents)) / daily * 24
    if (hours < 24) {
      out.push({ flag: 'alertBalance', key: `balance:${d.id}:${a.account_id}`, title: 'Saldo acabando', body: `${a.name || a.account_id}: saldo para ${hours < 1 ? 'menos de 1h' : `cerca de ${Math.round(hours)}h`} no ritmo dos últimos 3 dias. Recarregue na Meta.`, url: '/dashboard' })
    }
  }
  return out
}

async function adAlerts(d: Dash, today: string): Promise<Alert[]> {
  const since = new Date(Date.parse(`${today}T00:00:00Z`) - 3 * 864e5).toISOString().slice(0, 10)
  const [ads, accounts] = await Promise.all([
    db.execute({
      sql: `SELECT o.object_id FROM ad_objects o
            WHERE o.dashboard_id = ? AND o.level = 'ad' AND o.effective_status IN ('DISAPPROVED', 'WITH_ISSUES')
              AND EXISTS (SELECT 1 FROM ad_insights i WHERE i.dashboard_id = o.dashboard_id AND i.ad_id = o.object_id AND i.date >= ? AND i.spend_cents > 0)
            ORDER BY o.object_id`,
      args: [d.id, since],
    }),
    db.execute({ sql: `SELECT account_id, name FROM ad_accounts WHERE dashboard_id = ? AND platform = 'meta' AND enabled = 1 AND account_status IS NOT NULL AND account_status <> 1`, args: [d.id] }),
  ])
  const out: Alert[] = []
  if (ads.rows.length) {
    const ids = ads.rows.map((r) => r.object_id).join(',')
    out.push({ flag: 'alertAds', key: `ads:${d.id}:${ids}`, hours: LONG_COOLDOWN_HOURS, title: 'Anúncio reprovado', body: `${ads.rows.length} ${ads.rows.length === 1 ? 'anúncio com gasto recente foi reprovado ou tem problema' : 'anúncios com gasto recente foram reprovados ou têm problema'} na Meta.`, url: '/anuncios' })
  }
  for (const a of accounts.rows) {
    out.push({ flag: 'alertAds', key: `account:${d.id}:${a.account_id}`, hours: LONG_COOLDOWN_HOURS, title: 'Conta de anúncios restrita', body: `${a.name || a.account_id} não está ativa na Meta. Os anúncios podem ter parado.`, url: '/dashboard' })
  }
  return out
}

async function trackingAlerts(d: Dash, today: string): Promise<Alert[]> {
  const range = buildRange(today, today, d.tz)
  const week = new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 19).replace('T', ' ')
  const [spend, visits, before, capi] = await Promise.all([
    db.execute({ sql: `SELECT SUM(spend_cents) AS spend, SUM(link_clicks) AS clicks FROM ad_insights WHERE dashboard_id = ? AND date = ?`, args: [d.id, today] }),
    db.execute({ sql: `SELECT COUNT(*) AS c FROM visits WHERE dashboard_id = ? AND created_at BETWEEN ? AND ?`, args: [d.id, range.fromUtc, range.toUtc] }),
    db.execute({ sql: `SELECT COUNT(*) AS c FROM visits WHERE dashboard_id = ? AND created_at BETWEEN ? AND ?`, args: [d.id, week, range.fromUtc] }),
    db.execute({
      sql: `SELECT COUNT(*) AS total, SUM(status = 'failed') AS failed FROM capi_queue WHERE dashboard_id = ? AND created_at >= datetime('now', '-1 hour')`,
      args: [d.id],
    }),
  ])
  const out: Alert[] = []
  const s: DbRow | undefined = spend.rows[0]
  if (n(s?.spend) >= MIN_SPEND_CENTS && n(s?.clicks) >= MIN_CLICKS && n((visits.rows[0] as DbRow).c) === 0 && n((before.rows[0] as DbRow).c) > 0) {
    out.push({ flag: 'alertTracking', key: `track:${d.id}`, title: 'Rastreamento parado', body: `${d.name}: há gasto e cliques hoje, mas nenhuma visita chegou ao painel. Confira o script na página.`, url: '/rastreamento' })
  }
  const c: DbRow | undefined = capi.rows[0]
  if (n(c?.total) >= 10 && n(c?.failed) / n(c.total) > 0.3) {
    out.push({ flag: 'alertTracking', key: `capi:${d.id}`, title: 'Eventos da Meta falhando', body: `${d.name}: ${Math.round((n(c.failed) / n(c.total)) * 100)}% dos eventos da última hora falharam ao enviar.`, url: '/rastreamento' })
  }
  return out
}

async function fatigueAlerts(d: Dash): Promise<Alert[]> {
  const list = await getFatigue(d.id, d.tz)
  if (!list.length) return []
  const names = list.slice(0, 3).map((f) => f.name).join(', ')
  return [{
    flag: 'alertFatigue', key: `fatigue:${d.id}:${list.map((f) => f.key).sort().join(',')}`, hours: LONG_COOLDOWN_HOURS,
    title: 'Hora de subir criativos novos', body: `${list.length === 1 ? 'Um criativo cansou' : `${list.length} criativos cansaram`}: ${names}${list.length > 3 ? '...' : ''}`, url: '/criativos',
  }]
}

async function cloneAlerts(d: Dash): Promise<Alert[]> {
  const since = new Date(Date.now() - 6 * 3600 * 1000).toISOString()
  const r = await db.execute({ sql: `SELECT domain, SUM(hits) AS hits FROM clone_hits WHERE dashboard_id = ? AND last_at >= ? GROUP BY domain ORDER BY hits DESC LIMIT 5`, args: [d.id, since] }).catch(() => null)
  const rows = (r?.rows ?? []) as DbRow[]
  if (!rows.length) return []
  const names = rows.slice(0, 3).map((x) => x.domain).join(', ')
  return [{
    flag: 'alertClone', key: `clone:${d.id}:${rows.map((x) => x.domain).sort().join(',')}`, hours: LONG_COOLDOWN_HOURS,
    title: 'Possível clone da sua página', body: `${d.name}: o script está rodando em ${names}${rows.length > 3 ? '...' : ''}, fora dos domínios liberados.`, url: '/rastreamento',
  }]
}

export async function runSentinel() {
  await initDb()
  const settings = await getSettings()
  if (!settings.enabled) return { alerts: 0, sent: 0 }
  const dashboards = ((await db.execute(`SELECT id, name, tz_offset FROM dashboards`)).rows).map((r): Dash => ({ id: String(r.id), name: String(r.name), tz: n(r.tz_offset ?? -3) }))
  const found: Alert[] = []
  const errors: string[] = []
  for (const d of dashboards) {
    const today = new Date(Date.now() + d.tz * 3600 * 1000).toISOString().slice(0, 10)
    const checks: [keyof NotificationSettings, () => Promise<Alert[]>][] = [
      ['alertPage', () => pageAlerts(d, today)], ['alertBalance', () => balanceAlerts(d, today)], ['alertAds', () => adAlerts(d, today)],
      ['alertTracking', () => trackingAlerts(d, today)], ['alertFatigue', () => fatigueAlerts(d)], ['alertClone', () => cloneAlerts(d)],
    ]
    for (const [flag, run] of checks) {
      if (!settings[flag]) continue
      try { found.push(...await run()) } catch (e) { errors.push(`${flag}: ${errMessage(e) || 'falha'}`) }
    }
  }
  let sent = 0
  for (const a of found) {
    if (!(await claim(a.key, a.hours ?? COOLDOWN_HOURS))) continue
    await sendPush({ title: a.title, body: a.body, url: a.url, tag: a.key.slice(0, 64) }).catch((e) => console.warn('Sentinela:', e?.message))
    sent++
  }
  return { alerts: found.length, sent, errors }
}
