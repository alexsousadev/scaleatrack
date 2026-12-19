import { unseal } from './secret-box'
import { db, initDb } from './db'
import { countActiveMetaCampaigns, discoverMetaAccounts, syncMetaHourly, syncMetaInsights, syncMetaStatuses } from './meta'
import { syncMetaCountry } from './meta-country'
import { converter } from './fx'
import { repairCurrency } from './orders'

/** 1: visualizacoes de video (Hook e Retencao). */
const INSIGHTS_VERSION = 1

export async function syncEnabledMetaAccounts(daysInput = 3, dashboardId?: string, accountId?: string) {
  await initDb()
  const days = Math.min(Math.max(Number(daysInput) || 3, 1), 90)

  if (!accountId) await repairCurrency(dashboardId).catch((e) => console.error('Moeda:', e?.message))

  // Contas criadas na Meta depois da importacao nao apareciam em lugar nenhum.
  const warnings: string[] = []
  const tokens = await db.execute({
    sql: `SELECT DISTINCT dashboard_id, access_token FROM ad_accounts
          WHERE platform = 'meta' AND COALESCE(access_token, '') <> ''${dashboardId ? ' AND dashboard_id = ?' : ''}`,
    args: dashboardId ? [dashboardId] : [],
  })
  // Uma conta so: pula a busca de contas novas e o aviso das desligadas.
  for (const t of accountId ? [] : tokens.rows as any[]) {
    try {
      await discoverMetaAccounts(t.dashboard_id, unseal(t.access_token))
    } catch (e: any) {
      warnings.push(`Buscar contas novas: ${e?.message || 'falha'}`)
    }
  }

  const accounts = await db.execute({
    sql: `SELECT a.*, d.tz_offset, d.currency AS dashboard_currency FROM ad_accounts a JOIN dashboards d ON d.id = a.dashboard_id
          WHERE a.enabled = 1 AND a.platform = 'meta'${dashboardId ? ' AND a.dashboard_id = ?' : ''}${accountId ? ' AND a.account_id = ?' : ''}`,
    args: [dashboardId, accountId].filter(Boolean) as string[],
  })

  const results: any[] = []
  const syncAccount = async (a: any) => {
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
      // Sincroniza saldo disponível da conta e informações de cobrança
      let balanceError: string | undefined
      try {
        const accInfo = await fetch(
          `https://graph.facebook.com/${process.env.META_API_VERSION || 'v21.0'}/act_${a.account_id}?fields=amount_spent,spend_cap,balance,is_prepay_account,funding_source_details&access_token=${encodeURIComponent(token)}`, { cache: 'no-store', signal: AbortSignal.timeout(30000) }
        ).then((res) => res.json())
        if (accInfo.error) throw new Error(accInfo.error.message || 'Falha ao atualizar saldo na Meta')
        if (accInfo && !accInfo.error) {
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
      } catch (e: any) {
        balanceError = e?.message || 'Falha ao atualizar saldo'
      }

      // Status primeiro: e rapido e e o que marca as campanhas como ativas na tela.
      // Uma etapa com erro nao impede a outra de atualizar.
      const target = { dashboardId: a.dashboard_id, accountId: a.account_id, accessToken: token }
      const errors: string[] = []
      const statuses = await syncMetaStatuses(target).catch((e: any) => {
        errors.push(`status: ${e?.message || 'falha'}`)
        return 0
      })
      const insights = async () => {
        const toCurrency = await converter(from, currency, since, until)
        const tax = 1 + (Number(a.tax_percent) || 0) / 100
        const convert = (cents: number, date: string) => Math.round(toCurrency(cents, date) * tax)
        const done = await syncMetaInsights({ ...target, since, until, convert })
        const recent = new Date(now.getTime() - 2 * 864e5).toISOString().slice(0, 10)
        await syncMetaHourly({ ...target, since: recent, until, convert }).catch((e: any) => console.warn('Gasto por hora:', e?.message))
        await syncMetaCountry({ ...target, since, until, convert }).catch((e: any) => console.warn('Gasto por pais:', e?.message))
        return done
      }
      const r = await insights().catch((e: any) => {
        errors.push(`gasto: ${e?.message || 'falha'}`)
        return null
      })
      if (r) {
        await db.execute({ sql: `UPDATE ad_accounts SET insights_synced_at = datetime('now'), spend_currency = ?, insights_version = ? WHERE id = ? AND COALESCE(spend_currency_set, '') = ? AND tax_percent = ?`, args: [currency, INSIGHTS_VERSION, a.id, a.spend_currency_set || '', Number(a.tax_percent) || 0] })
      }

      results.push({ account: a.account_id, name: a.name, ...r, statuses, balanceError, error: errors.join(' | ') || undefined })
    } catch (e: any) {
      results.push({ account: a.account_id, name: a.name, error: e?.message || 'falha' })
    }
  }
  // Tres contas por vez: mais rapido sem estourar o limite de consultas da Meta.
  const queue = [...accounts.rows]
  await Promise.all(Array.from({ length: 3 }, async () => { for (let a; (a = queue.shift()); ) await syncAccount(a) }))

  // Conta desativada com campanha rodando some do painel: avisar em vez de esconder.
  const disabled = await db.execute({
    sql: `SELECT account_id, name, access_token FROM ad_accounts
          WHERE enabled = 0 AND platform = 'meta' AND COALESCE(access_token, '') <> ''${dashboardId ? ' AND dashboard_id = ?' : ''}`,
    args: dashboardId ? [dashboardId] : [],
  })
  // Tres por vez, como as ligadas: muitas contas paradas de uma vez estouravam o limite de consultas da Meta.
  const checked: ({ account: any; name: any; activeCampaigns: number } | null)[] = []
  const idle = [...(accountId ? [] : disabled.rows as any[])]
  await Promise.all(Array.from({ length: 3 }, async () => {
    for (let a; (a = idle.shift()); ) {
      try {
        checked.push({ account: a.account_id, name: a.name, activeCampaigns: await countActiveMetaCampaigns(a.account_id, unseal(a.access_token)) })
      } catch (e: any) {
        warnings.push(`${a.name || a.account_id}: ${e?.message || 'falha'}`)
      }
    }
  }))
  const inactiveAccounts = checked.filter((a) => a && a.activeCampaigns > 0)

  return {
    ok: !warnings.length && !results.some((r) => r.error || r.balanceError),
    accounts: accounts.rows.length, results, inactiveAccounts, warnings,
  }
}
