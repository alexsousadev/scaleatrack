import { db, initDb, newId } from '../db'
import { errMessage } from '../errors'
import { typedRows, type DbRow } from '../db/query'
import type { RuleRow, StopLossRow } from '../db/types'
import { converter } from '../fx'
import { isOutsideActiveWindow, localHourNow } from './hourly-schedule'
import { changeAmount, setAdStatus } from '../launch/launch-meta'
import { syncEnabledMetaAccounts } from '../meta/meta-sync'
import { buildRange, getAdObjects } from '../metrics'
import { notifyRule } from '../notifications/notifications'
import { listOffers, offerIds } from '../offers/offer-config'
import { getOffers, offerResolver } from '../offers/offers'
import { asObject } from '../json'
import { changesAmount, cleanRule, conditionsText, isCut, isDue, LEVELS, matches, nextAmount, periodDays, periodsOf, resumeDue, readsSales as readsSalesOf, type RuleConfig, type Values } from './rule-config'

/** offerId: ids separados por virgula; vazio = todas as ofertas. */
export const ruleOffers = (offerId: string) => offerId.split(',').filter(Boolean)

export type Rule = { id: string; dashboardId: string; offerId: string; name: string; config: RuleConfig; enabled: boolean; live: boolean; lastRunAt: string | null; lastResult: string | null; startedAt: string }
export type Verdict = { id: string; name: string; accountId: string; offer: string | null; values: Values; outcome: 'act' | 'skip'; detail: string }

const FRESH_MIN = Number(process.env.RULES_FRESH_MINUTES) > 0 ? Math.floor(Number(process.env.RULES_FRESH_MINUTES)) : 15
const MAX_ITEMS = 40

type RuleObjectRow = { object_id: string; name: string; status: string | null; effective_status: string | null; account_id: string; campaign_id: string | null; budget_cents: number | null; bid_amount_cents: number | null }

const parse = (r: RuleRow): Rule => ({
  id: String(r.id), dashboardId: String(r.dashboard_id), offerId: String(r.offer_id), name: String(r.name), config: JSON.parse(String(r.config)),
  enabled: Number(r.enabled) === 1, live: Number(r.live) === 1, lastRunAt: r.last_run_at ?? null, lastResult: r.last_result ?? null, startedAt: String(r.started_at),
})

export async function listRules(dashboardId: string): Promise<Rule[]> {
  await initDb()
  return typedRows<RuleRow>(await db.execute({ sql: `SELECT * FROM rules WHERE dashboard_id = ? ORDER BY created_at DESC`, args: [dashboardId] })).map(parse)
}

/** Grava a regra. Mudou uma regra que ja agia de verdade, ela volta a simular. */
export async function saveRule(dashboardId: string, raw: unknown): Promise<{ id: string } | { error: string }> {
  await initDb()
  const input = asObject(raw)
  const config = cleanRule(input.config)
  if (typeof config === 'string') return { error: config }
  const name = String(input.name ?? '').trim().slice(0, 80)
  if (!name) return { error: 'Dê um nome para a regra.' }
  const asked = [...new Set(ruleOffers(String(input.offerId ?? '')))].slice(0, 200)
  const known = asked.length ? await listOffers(dashboardId) : []
  if (!asked.every((id) => known.some((o) => offerIds(o).includes(id)))) return { error: 'Uma das ofertas não existe mais. Escolha de novo.' }
  const offerId = asked.join(',')
  const now = new Date().toISOString()
  if (input.id) {
    const r = await db.execute({
      sql: `UPDATE rules SET name = ?, offer_id = ?, config = ?, live = 0, last_run_at = NULL, last_result = NULL, started_at = ? WHERE id = ? AND dashboard_id = ?`,
      args: [name, offerId, JSON.stringify(config), now, String(input.id), dashboardId],
    })
    return r.rowsAffected ? { id: String(input.id) } : { error: 'Esta regra não existe mais.' }
  }
  const id = newId()
  await db.execute({ sql: `INSERT INTO rules (id, dashboard_id, offer_id, name, config, started_at, created_at) VALUES (?,?,?,?,?,?,?)`, args: [id, dashboardId, offerId, name, JSON.stringify(config), now, now] })
  return { id }
}

async function operationOf(dashboardId: string) {
  const r = typedRows<{ tz_offset: number | null; currency: string | null }>(await db.execute({ sql: `SELECT tz_offset, currency FROM dashboards WHERE id = ?`, args: [dashboardId] }))[0]
  if (!r) throw new Error('Operação não encontrada.')
  return { tz: Number(r.tz_offset ?? -3), currency: String(r.currency || 'BRL') }
}

const same = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** Vendas pagas do periodo que nao se sabe de qual item vieram, por oferta. */
async function unidentified(dashboardId: string, level: RuleConfig['level'], range: ReturnType<typeof buildRange>, ofOrder: (p?: string | null, c?: string | null) => string) {
  const r = await db.execute({
    sql: `SELECT campaign_id, (SELECT product_name FROM order_items i WHERE i.order_id = orders.id ORDER BY i.is_bump, i.price_cents DESC LIMIT 1) AS product
          FROM orders WHERE dashboard_id = ? AND status = 'paid' AND parent_id IS NULL AND created_at BETWEEN ? AND ? AND ${level}_id IS NULL`,
    args: [dashboardId, range.fromUtc, range.toUtc],
  })
  const by = new Map<string, number>()
  for (const o of typedRows<{ campaign_id: string | null; product: string | null }>(r)) { const name = ofOrder(o.product, o.campaign_id); by.set(name, (by.get(name) ?? 0) + 1) }
  return { total: r.rows.length, by }
}

/** Quem atende as condicoes agora e o que aconteceria. So le. */
export async function evaluateRule(
  dashboardId: string,
  offerId: string,
  c: RuleConfig,
  ruleId = '',
  live = false,
  accounts?: Set<string>,
  opts?: { ignoreDailyLimit?: boolean },
): Promise<Verdict[]> {
  await initDb()
  const { tz, currency } = await operationOf(dashboardId)
  const [from, to] = periodDays(c.period, tz)
  const range = buildRange(from, to, tz)
  const extra = periodsOf(c).filter((p) => p !== c.period)
  const today = periodDays('today', tz)[0]
  const [resolver, offers, rows, objects, counts, paused, enabledAccounts, otherRows] = await Promise.all([
    offerResolver(dashboardId), listOffers(dashboardId), getAdObjects(dashboardId, c.level, range),
    db.execute({ sql: `SELECT object_id, name, status, effective_status, account_id, campaign_id, budget_cents, bid_amount_cents FROM ad_objects WHERE dashboard_id = ? AND platform = 'meta' AND level = ?`, args: [dashboardId, c.level] }),
    db.execute({ sql: `SELECT object_id, COUNT(*) AS total FROM rule_runs WHERE rule_id = ? AND result = ? AND created_at >= ? AND detail NOT LIKE '[Manual] %' GROUP BY object_id`, args: [ruleId, live ? 'done' : 'simulated', buildRange(today, today, tz).fromUtc] }),
    // So reativa o que a ultima acao de uma regra deixou pausado.
    c.action === 'activate' ? db.execute({
      sql: `SELECT object_id, action FROM rule_runs r WHERE dashboard_id = ? AND result = 'done' AND released = 0 AND action IN ('pause', 'activate')
              AND id = (SELECT MAX(id) FROM rule_runs x WHERE x.dashboard_id = r.dashboard_id AND x.object_id = r.object_id AND x.result = 'done' AND x.action IN ('pause', 'activate'))`,
      args: [dashboardId],
    }) : null,
    db.execute({ sql: `SELECT account_id, currency FROM ad_accounts WHERE dashboard_id = ? AND enabled = 1 AND platform = 'meta'`, args: [dashboardId] }),
    Promise.all(extra.map(async (p) => [p, await getAdObjects(dashboardId, c.level, buildRange(...periodDays(p, tz), tz))] as const)),
  ])
  const asked = ruleOffers(offerId)
  const only = asked.length ? new Set(offers.filter((o) => offerIds(o).some((id) => asked.includes(id))).map((o) => o.name)) : null
  if (only && !only.size) throw new Error('A oferta desta regra foi removida. Edite a regra e escolha outra.')

  const toValues = (r: (typeof rows)[number]) => ({ sales: r.approvedOrders, refused: r.refusedOrders, spend: r.spend, cpa: r.cpa, roas: r.roas, ic: r.ic, cost_per_ic: r.costPerIc, cpc: r.cpc, ctr: r.ctr == null ? null : r.ctr * 100 } as Values)
  const empty: Values = { sales: 0, refused: 0, spend: 0, cpa: null, roas: null, ic: 0, cost_per_ic: null, cpc: null, ctr: null }
  const values = new Map(rows.map((r) => [r.id, toValues(r)]))
  const othersBy = otherRows.map(([p, list]) => [p, new Map(list.map((r) => [r.id, toValues(r)]))] as const)
  const used = new Map(typedRows<{ object_id: string; total: number }>(counts).map((r) => [String(r.object_id), Number(r.total)]))
  const byRule = new Set(typedRows<{ action: string; object_id: string }>(paused ?? { rows: [] }).filter((r) => r.action === 'pause').map((r) => String(r.object_id)))
  const currencies = new Map(typedRows<{ account_id: string; currency: string | null }>(enabledAccounts).map((r) => [String(r.account_id), String(r.currency || currency)]))
  const readsSales = readsSalesOf(c.conditions)
  const lost = c.guard && isCut(c.action) && readsSales ? await unidentified(dashboardId, c.level, range, resolver.ofOrder) : null
  const chosen = c.campaigns?.length ? new Set(c.campaigns.map((x) => x.id)) : null
  const rates = new Map<string, number>()

  const out: Verdict[] = []
  for (const o of typedRows<RuleObjectRow>(objects)) {
    const id = String(o.object_id), accountId = String(o.account_id)
    if (!currencies.has(accountId) || (accounts && !accounts.has(accountId))) continue
    if (c.action === 'activate' ? !(byRule.has(id) && o.status === 'PAUSED') : o.effective_status !== 'ACTIVE') continue
    if (chosen && !chosen.has(c.level === 'campaign' ? id : String(o.campaign_id))) continue
    if (c.nameFilter && !same(String(o.name)).includes(same(c.nameFilter))) continue
    const own = resolver.ofCampaign(c.level === 'campaign' ? id : o.campaign_id) ?? null
    if (only && !(own && only.has(own))) continue
    const v = values.get(id) ?? empty
    if (!matches(c.conditions, v, Object.fromEntries(othersBy.map(([p, m]) => [p, m.get(id) ?? empty])))) continue

    const item = { id, name: String(o.name), accountId, offer: own, values: v }
    const skip = (detail: string) => out.push({ ...item, outcome: 'skip', detail })
    if (!opts?.ignoreDailyLimit && (used.get(id) ?? 0) >= c.maxPerDay) { skip(`Já chegou ao limite de ${c.maxPerDay}x hoje.`); continue }
    const doubt = lost ? (own ? lost.by.get(own) ?? 0 : lost.total) : 0
    if (doubt) { skip(`Protegido: ${doubt} ${doubt === 1 ? 'venda' : 'vendas'} ${own ? 'desta oferta ' : ''}no período sem ${c.level === 'campaign' ? 'campanha identificada' : c.level === 'adset' ? 'conjunto identificado' : 'anúncio identificado'}. Pode ter vindo daqui.`); continue }
    if (changesAmount(c.action)) {
      const bid = c.action.startsWith('bid')
      const current = Number(bid ? o.bid_amount_cents : o.budget_cents) || 0
      if (!current) { skip(bid ? 'Não usa limite de lance.' : c.level === 'campaign' ? 'O orçamento fica nos conjuntos.' : 'O orçamento fica na campanha.'); continue }
      const money = currencies.get(accountId)!
      if (!rates.has(money)) rates.set(money, (await converter(money, currency, to, to))(1e6, to) / 1e6)
      const next = nextAmount(current, c.percent, c.action.endsWith('_up'), c.limitCents / rates.get(money)!)
      if (next == null) { skip('Já está no limite da regra.'); continue }
      const cash = (cents: number) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: money })
      out.push({ ...item, outcome: 'act', detail: `${bid ? 'Lance' : 'Orçamento'} de ${cash(current)} para ${cash(next)}` })
      continue
    }
    out.push({ ...item, outcome: 'act', detail: c.action === 'pause' ? 'Pausar' : c.action === 'pause_today' ? 'Pausar só hoje' : 'Ativar' })
  }
  return out.sort((a, b) => b.values.spend - a.values.spend)
}

/** Dado velho faria a regra agir errado: atualiza antes e deixa de fora a conta que nao respondeu. */
async function freshAccounts(dashboardId: string): Promise<{ ready: Set<string>; failed: string[] }> {
  const read = async () => (await db.execute({ sql: `SELECT account_id, name, insights_synced_at > datetime('now', '-${FRESH_MIN} minutes') AS fresh FROM ad_accounts WHERE dashboard_id = ? AND enabled = 1 AND platform = 'meta'`, args: [dashboardId] })).rows
  const stale = (await read()).filter((a) => Number(a.fresh) !== 1)
  const broken = new Set<string>()
  await Promise.all(stale.map(async (a) => {
    const r = await syncEnabledMetaAccounts(1, dashboardId, String(a.account_id), { mode: 'light' }).catch(() => null)
    if (!r || r.results.some((x: any) => x.error)) broken.add(String(a.account_id))
  }))
  const now = await read()
  return { ready: new Set(now.filter((a) => Number(a.fresh) === 1 && !broken.has(String(a.account_id))).map((a) => String(a.account_id))), failed: now.filter((a) => Number(a.fresh) !== 1 || broken.has(String(a.account_id))).map((a) => String(a.name || a.account_id)) }
}

const DONE: Record<string, [string, string]> = { pause: ['pausada', 'pausadas'], pause_today: ['pausada por hoje', 'pausadas por hoje'], activate: ['ativada', 'ativadas'], budget_up: ['com mais orçamento', 'com mais orçamento'], budget_down: ['com menos orçamento', 'com menos orçamento'], bid_up: ['com lance maior', 'com lance maior'], bid_down: ['com lance menor', 'com lance menor'] }

export async function runRule(rule: Rule, opts: { manual?: boolean } = {}): Promise<{ acted: number; failed: number; skipped: number; summary: string }> {
  const { config: c, dashboardId } = rule
  const { tz, currency } = await operationOf(dashboardId)
  const startOfDay = buildRange(...periodDays('today', tz), tz).fromUtc
  const { ready, failed: offline } = await freshAccounts(dashboardId)
  const list = await evaluateRule(dashboardId, rule.offerId, c, rule.id, rule.live, ready, { ignoreDailyLimit: Boolean(opts.manual) })
  const log = (v: Verdict, result: string, detail: string) => db.execute({
    sql: `INSERT INTO rule_runs (rule_id, rule_name, dashboard_id, offer_id, object_id, object_name, action, result, detail, created_at)
          SELECT ?,?,?,?,?,?,?,?,?,? WHERE ? NOT IN ('skipped', 'failed') OR NOT EXISTS (SELECT 1 FROM rule_runs WHERE rule_id = ? AND object_id = ? AND result = ? AND detail = ? AND created_at >= ?)`,
    args: [rule.id, rule.name, dashboardId, rule.offerId, v.id, v.name, c.action, result, detail, new Date().toISOString(), result, rule.id, v.id, result, detail, startOfDay],
  })
  const prefix = opts.manual ? '[Manual] ' : ''
  const why = (v: Verdict) => `${prefix}${changesAmount(c.action) ? `${v.detail}. ` : ''}Gasto ${(v.values.spend / 100).toLocaleString('pt-BR', { style: 'currency', currency })}, ${v.values.sales} ${v.values.sales === 1 ? 'venda' : 'vendas'}.`

  let acted = 0, failed = 0, skipped = 0
  let reason = ''
  for (const v of list) {
    if (v.outcome === 'skip') { skipped++; if (!v.detail.startsWith('Já chegou')) await log(v, 'skipped', v.detail); continue }
    if (acted + failed >= MAX_ITEMS) break
    if (!rule.live) { await log(v, 'simulated', why(v)); acted++; continue }
    // Desligaram ou voltaram a regra para simulacao enquanto ela rodava: para na hora.
    const still = typedRows<DbRow>(await db.execute({ sql: `SELECT enabled, live FROM rules WHERE id = ?`, args: [rule.id] }))[0]
    if (Number(still?.enabled) !== 1 || Number(still?.live) !== 1) break
    try {
      let detail = why(v)
      if (changesAmount(c.action)) {
        const account = typedRows<DbRow>(await db.execute({ sql: `SELECT currency FROM ad_accounts WHERE dashboard_id = ? AND account_id = ?`, args: [dashboardId, v.accountId] }))[0]
        const money = String(account?.currency || currency), day = periodDays('today', tz)[1]
        const rate = (await converter(money, currency, day, day))(1e6, day) / 1e6
        const r = await changeAmount(dashboardId, v.id, c.action.startsWith('bid') ? 'bid' : 'budget', (now) => nextAmount(now, c.percent, c.action.endsWith('_up'), c.limitCents / rate), false, 'clamp')
        if (r.from === r.to) { await log(v, 'skipped', 'Já está no limite da regra.'); skipped++; continue }
        const cash = (cents: number) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: money })
        detail = why({ ...v, detail: `${c.action.startsWith('bid') ? 'Lance' : 'Orçamento'} de ${cash(r.from)} para ${cash(r.to)}` })
      } else await setAdStatus(dashboardId, v.id, c.action === 'activate')
      await log(v, 'done', detail)
      acted++
    } catch (e) {
      failed++
      reason = String(errMessage(e) || 'A Meta recusou.')
      await log(v, 'failed', reason)
    }
  }
  const summary = [
    acted ? `${acted} ${rule.live ? DONE[c.action][acted === 1 ? 0 : 1] : acted === 1 ? 'seria alterada' : 'seriam alteradas'}` : '', failed ? `${failed} ${failed === 1 ? 'falhou' : 'falharam'}` : '',
    skipped ? `${skipped} sem mexer` : '', offline.length ? `sem dados novos de ${offline.join(', ')}` : '',
  ].filter(Boolean).join(', ')
  const finalSummary = summary || 'Nada atendeu às condições'
  await db.execute({ sql: `UPDATE rules SET last_result = ? WHERE id = ?`, args: [finalSummary, rule.id] })
  if (rule.live && (acted || failed)) {
    const key = acted ? `rule-${rule.id}-${Date.now()}` : `rule-fail-${rule.id}-${startOfDay}`
    const what = LEVELS[c.level]
    await notifyRule(dashboardId, key, acted ? `Regra aplicada: ${what.toLowerCase()} ${DONE[c.action][1].replace(/adas$/, c.level === 'campaign' ? 'adas' : 'ados')} (${acted})` : 'Uma regra não conseguiu agir na Meta', acted ? `${rule.name}: ${conditionsText(c, currency)}` : `${rule.name}: ${reason}`).catch((e) => console.warn('Aviso da regra:', e?.message))
  }
  return { acted, failed, skipped, summary: finalSummary }
}

/** Executa uma regra ligada na hora, sem consumir o limite diario automatico. */
export async function runRuleNow(dashboardId: string, ruleId: string): Promise<{ ok: true; acted: number; failed: number; skipped: number; summary: string; live: boolean } | { error: string }> {
  await initDb()
  const row = typedRows<RuleRow>(await db.execute({
    sql: `SELECT * FROM rules WHERE id = ? AND dashboard_id = ? LIMIT 1`,
    args: [ruleId, dashboardId],
  }))[0]
  if (!row) return { error: 'Esta regra não existe mais.' }
  const rule = parse(row)
  if (!rule.enabled) return { error: 'Ligue a regra antes de executar.' }
  await db.execute({ sql: `UPDATE rules SET last_run_at = ? WHERE id = ? AND dashboard_id = ?`, args: [new Date().toISOString(), ruleId, dashboardId] })
  const res = await runRule(rule, { manual: true })
  return { ok: true, ...res, live: rule.live }
}

/** Quando uma regra diaria de pausa entra no ar fora da janela ativa (par ligar/pausar), ja pausa agora. */
export async function maybeApplySchedulePauseNow(dashboardId: string, ruleId: string, now = Date.now()) {
  await initDb()
  const row = typedRows<RuleRow>(await db.execute({
    sql: `SELECT * FROM rules WHERE id = ? AND dashboard_id = ? LIMIT 1`,
    args: [ruleId, dashboardId],
  }))[0]
  if (!row) return null
  const rule = parse(row)
  if (!rule.enabled || !rule.live || rule.config.when !== 'daily' || rule.config.action !== 'pause') return null

  const siblings = (typedRows<RuleRow>(await db.execute({
    sql: `SELECT * FROM rules WHERE dashboard_id = ? AND offer_id = ? AND enabled = 1`,
    args: [dashboardId, rule.offerId],
  }))).map(parse)
  const paired = siblings.find(
    (r) =>
      r.id !== rule.id &&
      r.enabled &&
      r.config.when === 'daily' &&
      r.config.action === 'activate' &&
      r.config.level === rule.config.level &&
      r.config.hour !== rule.config.hour,
  )
  if (!paired) return null

  const { tz } = await operationOf(dashboardId)
  if (!isOutsideActiveWindow(localHourNow(tz, now), paired.config.hour, rule.config.hour)) return null

  const res = await runRuleNow(dashboardId, rule.id)
  if ('error' in res) return { ruleId: rule.id, ruleName: rule.name, error: res.error }
  return {
    ruleId: rule.id,
    ruleName: rule.name,
    activateHour: paired.config.hour,
    pauseHour: rule.config.hour,
    ...res,
  }
}

/** Religa o que "Pausar só hoje" pausou, a partir da 00:00 do fuso da operacao. So se a propria regra foi a ultima a mexer e o item segue pausado. */
export async function resumePausedToday(now = Date.now()): Promise<number> {
  const r = await db.execute({
    sql: `SELECT r.id, r.dashboard_id, r.object_id, r.object_name, r.rule_id, r.rule_name, r.created_at, d.tz_offset FROM rule_runs r JOIN dashboards d ON d.id = r.dashboard_id
          WHERE r.action = 'pause_today' AND r.result = 'done' AND r.released = 0 AND r.created_at >= ?`,
    args: [new Date(now - 7 * 864e5).toISOString()],
  })
  let resumed = 0
  for (const row of r.rows) {
    const dash = String(row.dashboard_id), obj = String(row.object_id)
    if (!resumeDue(String(row.created_at), Number(row.tz_offset ?? -3), now)) continue
    const release = () => db.execute({ sql: `UPDATE rule_runs SET released = 1 WHERE id = ?`, args: [row.id] })
    const last = typedRows<DbRow>(await db.execute({ sql: `SELECT id FROM rule_runs WHERE dashboard_id = ? AND object_id = ? AND result = 'done' AND action IN ('pause', 'pause_today', 'activate') ORDER BY id DESC LIMIT 1`, args: [dash, obj] }))[0]
    const cur = typedRows<DbRow>(await db.execute({ sql: `SELECT status, effective_status FROM ad_objects WHERE dashboard_id = ? AND object_id = ? AND platform = 'meta'`, args: [dash, obj] }))[0]
    if (Number(last?.id) !== Number(row.id) || !cur || cur.status !== 'PAUSED' || ['ARCHIVED', 'DELETED'].includes(String(cur.effective_status))) { await release(); continue }
    try {
      await setAdStatus(dash, obj, true)
      await release()
      await db.execute({
        sql: `INSERT INTO rule_runs (rule_id, rule_name, dashboard_id, offer_id, object_id, object_name, action, result, detail, released, created_at) VALUES (?,?,?,?,?,?,?,?,?,1,?)`,
        args: [row.rule_id, row.rule_name, dash, '', obj, row.object_name, 'activate', 'done', 'Religado à 00:00 (pausa só por hoje).', new Date().toISOString()],
      })
      resumed++
    } catch (e) {
      if (/arquivado|não encontrada/.test(String(errMessage(e)))) await release()
      else console.warn('Religar:', errMessage(e))
    }
  }
  return resumed
}

export type StopLoss = { id: string; scope: 'offer' | 'account'; targetId: string; targetName: string; maxLossCents: number; action: 'pause' | 'notify'; active: boolean; lastFiredOn: string | null }

export async function listStopLosses(dashboardId: string): Promise<StopLoss[]> {
  await initDb()
  const [rows, offers, accounts] = await Promise.all([
    db.execute({ sql: `SELECT * FROM stop_losses WHERE dashboard_id = ? ORDER BY created_at DESC`, args: [dashboardId] }),
    listOffers(dashboardId),
    db.execute({ sql: `SELECT account_id, name FROM ad_accounts WHERE dashboard_id = ? AND platform = 'meta'`, args: [dashboardId] }),
  ])
  const accountRows = typedRows<{ account_id: string; name: string | null }>(accounts)
  return typedRows<StopLossRow>(rows).map((r) => ({
    id: String(r.id), scope: r.scope === 'account' ? 'account' : 'offer', targetId: String(r.target_id), maxLossCents: Number(r.max_loss_cents),
    targetName: r.scope === 'account' ? String(accountRows.find((a) => String(a.account_id) === String(r.target_id))?.name || r.target_id) : offers.find((o) => offerIds(o).includes(String(r.target_id)))?.name ?? 'Oferta removida',
    action: r.action === 'notify' ? 'notify' : 'pause', active: Number(r.active) === 1, lastFiredOn: r.last_fired_on ?? null,
  }))
}

export async function saveStopLoss(dashboardId: string, raw: unknown): Promise<{ id: string } | { error: string }> {
  await initDb()
  const input = asObject(raw)
  const scope = input.scope === 'account' ? 'account' : 'offer'
  const targetId = String(input.targetId ?? '')
  const maxLossCents = Math.round(Number(input.maxLossCents))
  if (!targetId) return { error: scope === 'offer' ? 'Escolha a oferta.' : 'Escolha a conta de anúncios.' }
  if (!Number.isFinite(maxLossCents) || maxLossCents <= 0) return { error: 'Informe um prejuízo máximo maior que zero.' }
  const known = scope === 'offer'
    ? (await listOffers(dashboardId)).some((o) => offerIds(o).includes(targetId))
    : (await db.execute({ sql: `SELECT 1 FROM ad_accounts WHERE dashboard_id = ? AND account_id = ?`, args: [dashboardId, targetId] })).rows.length > 0
  if (!known) return { error: scope === 'offer' ? 'Esta oferta não existe mais.' : 'Esta conta não existe mais.' }
  const id = newId()
  await db.execute({ sql: `INSERT INTO stop_losses (id, dashboard_id, scope, target_id, max_loss_cents, action) VALUES (?,?,?,?,?,?)`, args: [id, dashboardId, scope, targetId, maxLossCents, input.action === 'notify' ? 'notify' : 'pause'] })
  return { id }
}

/** Lucro de hoje (receita - gasto - custos) da oferta ou da conta; negativo e prejuizo. */
async function profitToday(dashboardId: string, s: StopLoss, range: ReturnType<typeof buildRange>) {
  const { positive, negative } = await getOffers(dashboardId, range, s.scope === 'account' ? { adAccountIds: [s.targetId] } : {})
  const all = [...positive, ...negative]
  if (s.scope === 'account') return all.reduce((t, r) => t + r.profit, 0)
  const offers = await listOffers(dashboardId)
  const ids = offers.filter((o) => offerIds(o).includes(s.targetId)).flatMap(offerIds)
  return all.filter((r) => r.id && ids.includes(r.id)).reduce((t, r) => t + r.profit, 0)
}

async function campaignsOf(dashboardId: string, s: StopLoss): Promise<{ id: string; name: string }[]> {
  const r = await db.execute({
    sql: `SELECT o.object_id, o.name, o.account_id FROM ad_objects o JOIN ad_accounts a ON a.dashboard_id = o.dashboard_id AND a.account_id = o.account_id
          WHERE o.dashboard_id = ? AND o.platform = 'meta' AND o.level = 'campaign' AND o.effective_status = 'ACTIVE' AND a.enabled = 1`,
    args: [dashboardId],
  })
  const rows = r.rows
  if (s.scope === 'account') return rows.filter((c) => String(c.account_id) === s.targetId).map((c) => ({ id: String(c.object_id), name: String(c.name) }))
  const resolver = await offerResolver(dashboardId)
  const offers = await listOffers(dashboardId)
  const name = offers.find((o) => offerIds(o).includes(s.targetId))?.name
  return rows.filter((c) => name && resolver.ofCampaign(String(c.object_id)) === name).map((c) => ({ id: String(c.object_id), name: String(c.name) }))
}

/** Pausa tudo (ou so avisa) quando o prejuizo do dia passa do limite. Dispara uma vez por dia. */
export async function runStopLosses(): Promise<number> {
  await initDb()
  const rows = (await db.execute(`SELECT s.*, d.tz_offset, d.currency FROM stop_losses s JOIN dashboards d ON d.id = s.dashboard_id WHERE s.active = 1`)).rows
  let fired = 0
  const fresh = new Map<string, Promise<unknown>>()
  for (const row of rows) {
    const dashboardId = String(row.dashboard_id), tz = Number(row.tz_offset ?? -3), currency = String(row.currency || 'BRL')
    const day = periodDays('today', tz)[0]
    if (row.last_fired_on === day) continue
    const s = (await listStopLosses(dashboardId)).find((x) => x.id === String(row.id))
    if (!s) continue
    if (!fresh.has(dashboardId)) fresh.set(dashboardId, freshAccounts(dashboardId).catch(() => null))
    await fresh.get(dashboardId)
    const profit = await profitToday(dashboardId, s, buildRange(day, day, tz))
    if (-profit <= s.maxLossCents) continue
    const claim = await db.execute({ sql: `UPDATE stop_losses SET last_fired_on = ? WHERE id = ? AND (last_fired_on IS NULL OR last_fired_on <> ?)`, args: [day, s.id, day] })
    if (!claim.rowsAffected) continue
    fired++
    const cash = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency })
    let paused = 0, failed = 0, reason = ''
    if (s.action === 'pause') {
      for (const c of (await campaignsOf(dashboardId, s)).slice(0, MAX_ITEMS)) {
        try { await setAdStatus(dashboardId, c.id, false); paused++ } catch (e) { failed++; reason = String(errMessage(e) || 'A Meta recusou.') }
      }
    }
    const what = s.action === 'pause' ? `${paused} ${paused === 1 ? 'campanha pausada' : 'campanhas pausadas'}${failed ? `, ${failed} ${failed === 1 ? 'falhou' : 'falharam'}${reason ? ` (${reason})` : ''}` : ''}` : 'Só avisou'
    const detail = `Prejuízo de hoje ${cash(-profit)}, acima do limite de ${cash(s.maxLossCents)}. ${what}.`
    await db.execute({
      sql: `INSERT INTO rule_runs (rule_id, rule_name, dashboard_id, offer_id, object_id, object_name, action, result, detail, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)`,
      args: [s.id, `Stop-loss: ${s.targetName}`, dashboardId, s.scope === 'offer' ? s.targetId : '', s.targetId, s.targetName, 'pause', failed && !paused ? 'failed' : 'done', detail, new Date().toISOString()],
    })
    await notifyRule(dashboardId, `stoploss-${s.id}-${day}`, `Stop-loss: ${s.targetName}`, detail).catch((e) => console.warn('Aviso do stop-loss:', e?.message))
  }
  return fired
}

let lastTick = 0
/**
 * Roda as regras vencidas. Chamado por visitas, vendas, painel aberto e agendador: a reserva no banco
 * garante uma so execucao mesmo com varias chamadas ao mesmo tempo.
 */
export async function tickRules(now = Date.now()): Promise<{ ran: number }> {
  if (now - lastTick < 45e3) return { ran: 0 }
  lastTick = now
  let ran = 0
  try {
    await initDb()
    // A memoria vale so para este servidor: a trava no banco vale para todos, inclusive chamadas em paralelo.
    const gate = await db.execute({
      sql: `INSERT INTO settings (key, value) VALUES ('rules_tick', ?1) ON CONFLICT (key) DO UPDATE SET value = excluded.value WHERE CAST(settings.value AS INTEGER) <= ?2`,
      args: [String(now), now - 45e3],
    })
    if (!gate.rowsAffected) return { ran: 0 }
    await resumePausedToday().catch((e) => console.warn('Religar:', e?.message))
    const r = await db.execute(`SELECT r.*, d.tz_offset FROM rules r JOIN dashboards d ON d.id = r.dashboard_id WHERE r.enabled = 1 ORDER BY r.last_run_at`)
    for (const row of typedRows<RuleRow & { tz_offset: number | null }>(r)) {
      const rule = parse(row)
      if (!isDue(rule.config, rule.lastRunAt, rule.startedAt, Number(row.tz_offset ?? -3), Date.now())) continue
      // Perto do tempo limite da funcao, o resto fica para a proxima chamada.
      if (Date.now() - now > 35e3) break
      const claim = await db.execute({ sql: `UPDATE rules SET last_run_at = ? WHERE id = ? AND enabled = 1 AND live = ? AND last_run_at IS ?`, args: [new Date().toISOString(), rule.id, rule.live ? 1 : 0, rule.lastRunAt] })
      if (!claim.rowsAffected) continue
      ran++
      await runRule(rule).catch((e) => db.execute({ sql: `UPDATE rules SET last_result = ? WHERE id = ?`, args: [`Não rodou: ${e?.message || 'erro inesperado'}`, rule.id] }))
    }
    await runStopLosses().catch((e) => console.warn('Stop-loss:', e?.message))
    if (ran) await db.execute({ sql: `DELETE FROM rule_runs WHERE result <> 'done' AND created_at < ?`, args: [new Date(Date.now() - 30 * 864e5).toISOString()] })
  } catch (e) {
    console.warn('Regras:', errMessage(e))
  }
  return { ran }
}
