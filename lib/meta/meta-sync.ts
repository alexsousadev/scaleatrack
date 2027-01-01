import { createHash } from 'node:crypto'
import { getSetting, setSetting } from '../repo/settings'
import { unseal } from '../auth/secret-box'
import { errMessage } from '../errors'
import { typedRows } from '../db/query'
import type { AdAccountRow } from '../db/types'
import { db, initDb } from '../db'
import { metaUnderPressure, takeRegainAt } from './client'
import { MetaApiError } from './client'
import { discoverMetaAccounts, fetchAccountBatch, syncMetaHourly, syncMetaInsights, syncMetaStatuses } from './meta'
import type { AccountBatch } from './meta'
import { singleFlight } from './sync-guard'
import { syncMetaCountry } from './meta-country'
import { converter } from '../fx'
import { repairCurrency } from '../orders/orders'

type SyncAccount = AdAccountRow & {
  tz_offset: number | null; dashboard_currency: string | null; insights_synced_at: string | null; insights_version: number | null
  spend_currency: string | null; spend_currency_set: string | null; tax_percent: number | null
}

/** 1: visualizacoes de video (Hook e Retencao). */
const INSIGHTS_VERSION = 1

const DISCOVER_EVERY_MS = 864e5
const PRESSURE_PAUSE_MS = 3000
const num = (v: string | undefined, def: number) => (Number(v) > 0 ? Number(v) : def)

/**
 * light: so os insights (regras e resumo diario). standard: saldo, status ativos/pausados e insights.
 * heavy: tudo, inclusive arquivados, criativos, gasto por hora e por pais. standard vira heavy a cada META_FULL_SYNC_HOURS.
 */
export type SyncMode = 'light' | 'standard' | 'heavy'
const RANK: Record<SyncMode, number> = { light: 0, standard: 1, heavy: 2 }

export async function syncEnabledMetaAccounts(daysInput = 3, dashboardId?: string, accountId?: string, opts: { discover?: boolean; mode?: SyncMode } = {}) {
  const requested: SyncMode = opts.mode ?? 'standard'
  await initDb()
  const days = Math.min(Math.max(Number(daysInput) || 3, 1), 90)

  if (!accountId) await repairCurrency(dashboardId).catch((e) => console.error('Moeda:', e?.message))

  // Contas criadas na Meta depois da importacao: busca no maximo 1x por dia por token (ou quando pedido).
  const warnings: string[] = []
  const tokens = await db.execute({
    sql: `SELECT DISTINCT dashboard_id, access_token FROM ad_accounts
          WHERE platform = 'meta' AND COALESCE(access_token, '') <> ''${dashboardId ? ' AND dashboard_id = ?' : ''}`,
    args: dashboardId ? [dashboardId] : [],
  })
  // Uma conta so: pula a busca de contas novas.
  for (const t of accountId ? [] : typedRows<{ dashboard_id: string; access_token: string }>(tokens)) {
    try {
      const key = `meta_discover:${t.dashboard_id}:${createHash('sha256').update(t.access_token).digest('hex').slice(0, 16)}`
      const last = Number(await getSetting(key)) || 0
      if (!opts.discover && Date.now() - last < DISCOVER_EVERY_MS) continue
      await discoverMetaAccounts(t.dashboard_id, unseal(t.access_token))
      await setSetting(key, String(Date.now()))
    } catch (e) {
      warnings.push(`Buscar contas novas: ${errMessage(e) || 'falha'}`)
    }
  }

  const accounts = await db.execute({
    sql: `SELECT a.*, d.tz_offset, d.currency AS dashboard_currency FROM ad_accounts a JOIN dashboards d ON d.id = a.dashboard_id
          WHERE a.enabled = 1 AND a.platform = 'meta'${dashboardId ? ' AND a.dashboard_id = ?' : ''}${accountId ? ' AND a.account_id = ?' : ''}`,
    args: [dashboardId, accountId].filter(Boolean) as string[],
  })

  type SyncResult = { account: string; name?: string | null; error?: string; balanceError?: string; statuses?: number; insightRows?: number; objects?: number; mode?: SyncMode; skipped?: string }
  const results: SyncResult[] = []
  const fullEveryMs = num(process.env.META_FULL_SYNC_HOURS, 6) * 3600_000
  const syncAccount = async (a: SyncAccount): Promise<SyncResult> => {
    const blockedUntil = Number(await getSetting(`meta_regain:${a.account_id}`)) || 0
    if (blockedUntil > Date.now()) {
      const until = new Date(blockedUntil).toISOString()
      console.warn(`Meta: conta ${a.account_id} em limite de uso, sync adiado ate ${until}`)
      return { account: a.account_id, name: a.name, error: `Limite de uso da Meta: tente de novo apos ${until}`, skipped: 'rate-limit' }
    }
    let mode = requested
    if (mode === 'standard' && Date.now() - (Number(await getSetting(`meta_full_sync:${a.id}`)) || 0) >= fullEveryMs) mode = 'heavy'
    let throttled = false
    const guarded = await singleFlight(`${a.dashboard_id}:${a.account_id}`, RANK[mode], () => runAccount(a, mode, () => { throttled = true }))
    const regain = takeRegainAt(String(a.account_id)) ?? (throttled ? Date.now() + 5 * 60_000 : undefined)
    if (regain) {
      await setSetting(`meta_regain:${a.account_id}`, String(regain))
      console.warn(`Meta: conta ${a.account_id} limitada ate ${new Date(regain).toISOString()}`)
    }
    return guarded ?? { account: a.account_id, name: a.name, mode, error: 'Sync da conta ja em andamento em outro processo', skipped: 'busy' }
  }
  const runAccount = async (a: SyncAccount, mode: SyncMode, onThrottle: () => void): Promise<SyncResult> => {
    const tz = Number(a.tz_offset ?? -3)
    const now = new Date(Date.now() + tz * 3600 * 1000)
    const until = now.toISOString().slice(0, 10)
    // Se o sync ficou parado, volta ate a ultima execucao boa (com 3 dias de folga, maximo 90).
    // Sem execucao registrada, busca os 90 dias uma vez.
    const lastSync = a.insights_synced_at ? Date.parse(`${String(a.insights_synced_at).replace(' ', 'T')}Z`) : NaN
    const missedDays = Number.isFinite(lastSync) ? Math.ceil((Date.now() - lastSync) / 864e5) + 3 : 90
    // Gasto gravado antes da conversao esta na moeda da conta: refaz os 90 dias uma vez.
    const currency = String(a.dashboard_currency || 'BRL')
    const from = String(a.spend_currency_set || a.currency || '')
    const unconverted = Boolean(from) && from !== currency && a.spend_currency !== currency
    const outdated = Number(a.insights_version || 0) < INSIGHTS_VERSION
    const span = unconverted || outdated ? 90 : Math.min(90, Math.max(days, missedDays))
    const since = new Date(now.getTime() - (span - 1) * 864e5).toISOString().slice(0, 10)

    try {
      const token = unseal(a.access_token) || process.env.META_ACCESS_TOKEN
      if (!token) throw new Error('sem token')
      const target = { dashboardId: String(a.dashboard_id), accountId: String(a.account_id), accessToken: token }
      const errors: string[] = []
      const full = mode === 'heavy'
      let batch: AccountBatch | null = null
      let balanceError: string | undefined
      if (mode !== 'light') {
        batch = await fetchAccountBatch(target.accountId, token, full).catch((e) => {
          errors.push(`status: ${e?.message || 'falha'}`)
          balanceError = errMessage(e) || 'Falha ao atualizar saldo'
          if (e instanceof MetaApiError && e.code != null && [4, 17, 32, 613].includes(e.code)) onThrottle()
          return null
        })
      }
      // Saldo disponível da conta e informações de cobrança, vindos do mesmo batch dos status.
      if (batch) {
        try {
          if (batch.billing.error) throw batch.billing.error
          const accInfo = batch.billing.data
          if (accInfo) {
            const isPrepay = Boolean(accInfo.is_prepay_account)
            let balanceCents = 0
            const fs = accInfo.funding_source_details
            const display = fs?.display_string ? fs.display_string.replace(/\u00A0/g, ' ') : null
            const spendCap = Number(accInfo.spend_cap) || 0
            const amountSpent = Number(accInfo.amount_spent) || 0

            if (isPrepay) {
              // Em conta pré-paga, saldo disponível vem em display_string ou spend_cap - amount_spent
              if (display) {
                // R$ 1.234,56 / US$1,234.56 / €12,50: o ultimo separador com 2 casas e o decimal.
                const m = display.match(/(?:R\$|US\$|\$|€|£|[A-Z]{3})\s*([\d.,]+)/i)
                if (m) {
                  const raw = m[1]
                  const cut = Math.max(raw.lastIndexOf('.'), raw.lastIndexOf(','))
                  const decimal = cut >= 0 && raw.length - cut - 1 <= 2
                  const numStr = decimal ? `${raw.slice(0, cut).replace(/[.,]/g, '')}.${raw.slice(cut + 1)}` : raw.replace(/[.,]/g, '')
                  const val = parseFloat(numStr)
                  if (!isNaN(val)) balanceCents = Math.round(val * 100)
                }
              }
              if (balanceCents === 0 && spendCap > 0 && spendCap > amountSpent) {
                balanceCents = spendCap - amountSpent
              }
            } else {
              // Em conta pós-paga, accInfo.balance representa o valor já gasto a ser debitado na fatura atual
              balanceCents = Number(accInfo.balance) || 0
            }

            await db.execute({
              sql: `UPDATE ad_accounts 
                    SET balance_cents = ?, funding_source_label = ?, is_prepay = ?, spend_cap_cents = ?, amount_spent_cents = ? 
                    WHERE id = ?`,
              args: [balanceCents, display, isPrepay ? 1 : 0, spendCap, amountSpent, a.id],
            })
          }
        } catch (e) {
          balanceError = errMessage(e) || 'Falha ao atualizar saldo'
        }
      }

      // Status primeiro: e rapido e e o que marca as campanhas como ativas na tela.
      // Uma etapa com erro nao impede a outra de atualizar.
      const statuses = batch
        ? await syncMetaStatuses({ ...target, full, batch }).catch((e) => {
            errors.push(`status: ${e?.message || 'falha'}`)
            return 0
          })
        : undefined
      const insights = async () => {
        const toCurrency = await converter(from, currency, since, until)
        const tax = 1 + (Number(a.tax_percent) || 0) / 100
        const convert = (cents: number, date: string) => Math.round(toCurrency(cents, date) * tax)
        const done = await syncMetaInsights({ ...target, since, until, convert })
        if (full) {
          const recent = new Date(now.getTime() - 2 * 864e5).toISOString().slice(0, 10)
          await syncMetaHourly({ ...target, since: recent, until, convert }).catch((e) => console.warn('Gasto por hora:', e?.message))
          await syncMetaCountry({ ...target, since, until, convert }).catch((e) => console.warn('Gasto por pais:', e?.message))
        }
        return done
      }
      const r = await insights().catch((e) => {
        errors.push(`gasto: ${e?.message || 'falha'}`)
        return null
      })
      if (r) {
        await db.execute({ sql: `UPDATE ad_accounts SET insights_synced_at = datetime('now'), spend_currency = ?, insights_version = ? WHERE id = ? AND COALESCE(spend_currency_set, '') = ? AND tax_percent = ?`, args: [currency, INSIGHTS_VERSION, a.id, a.spend_currency_set || '', Number(a.tax_percent) || 0] })
      }

      if (full && !errors.length) await setSetting(`meta_full_sync:${a.id}`, String(Date.now()))
      return { account: a.account_id, name: a.name, ...r, statuses, balanceError, mode, error: errors.join(' | ') || undefined }
    } catch (e) {
      return { account: a.account_id, name: a.name, mode, error: errMessage(e) || 'falha' }
    }
  }
  // Ate 3 contas por vez; com a Meta acima de 80% de uso fica uma so, com pausa entre elas.
  const queue = [...typedRows<SyncAccount>(accounts)]
  const workers = num(process.env.META_SYNC_CONCURRENCY, 3)
  await Promise.all(Array.from({ length: workers }, async (_, i) => {
    for (let a; queue.length; ) {
      if (metaUnderPressure()) {
        if (i > 0) return
        await new Promise((r) => setTimeout(r, PRESSURE_PAUSE_MS))
      }
      if (!(a = queue.shift())) return
      results.push(await syncAccount(a))
    }
  }))

  return {
    ok: !warnings.length && !results.some((r) => r.error || r.balanceError),
    accounts: accounts.rows.length, results, warnings,
  }
}
