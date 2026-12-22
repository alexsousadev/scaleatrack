import { seal } from '@/lib/secret-box'
import { panelGuard } from '@/lib/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { db, initDb, newId } from '@/lib/db'
import { liveAccounts } from '@/lib/offers'
import { errorResponse } from '@/lib/request'
import { listMetaAdAccountsWithDiagnostics } from '@/lib/meta'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const dashboardId = req.nextUrl.searchParams.get('dashboardId') || ''
    await initDb()
    const [r, live] = await Promise.all([db.execute({
      sql: `SELECT id, platform, profile_name, business_id, business_name, account_id, name, currency, spend_currency_set, tax_percent, account_status, enabled, insights_synced_at,
                   (SELECT COUNT(*) FROM ad_objects o WHERE o.dashboard_id = ad_accounts.dashboard_id AND o.account_id = ad_accounts.account_id
                      AND o.level = 'campaign' AND o.effective_status = 'ACTIVE') AS active_campaigns
            FROM ad_accounts WHERE dashboard_id = ? ORDER BY platform, name`,
      args: [dashboardId],
    }), liveAccounts(dashboardId)])
    return NextResponse.json({ accounts: (r.rows as any[]).map((a) => ({ ...a, offers: live[String(a.account_id)]?.offers ?? [] })) })
  } catch (e) {
    return errorResponse(e)
  }
}

/** Conecta um token e importa as contas de anuncio dele. */
export async function POST(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { dashboardId, accessToken, profileName, copyFrom } = await req.json()
    // Operacao nova aproveita a conexao de outra, sem colar o token de novo. Entra tudo desligado.
    if (copyFrom) {
      await initDb()
      const rows = await db.execute({
        sql: `SELECT platform, profile_name, business_id, business_name, account_id, name, currency, account_status, access_token
              FROM ad_accounts WHERE dashboard_id = ?`,
        args: [copyFrom],
      })
      for (const a of rows.rows as any[]) {
        await db.execute({
          sql: `INSERT INTO ad_accounts (id, dashboard_id, platform, profile_name, business_id, business_name, account_id, name, currency, account_status, access_token, enabled)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,0) ON CONFLICT (dashboard_id, platform, account_id) DO NOTHING`,
          args: [newId(), dashboardId, a.platform, a.profile_name, a.business_id, a.business_name, a.account_id, a.name, a.currency, a.account_status, a.access_token],
        })
      }
      return NextResponse.json({ imported: rows.rows.length })
    }
    const token = String(accessToken || process.env.META_ACCESS_TOKEN || '').trim()
    if (!token) return NextResponse.json({ error: 'token da Meta ausente' }, { status: 400 })

    const { accounts, diagnostics } = await listMetaAdAccountsWithDiagnostics(token)
    await initDb()
    for (const a of accounts) {
      await db.execute({
        sql: `INSERT INTO ad_accounts (
                id, dashboard_id, platform, profile_name, business_id, business_name, account_id,
                name, currency, account_status, access_token, enabled
              )
              VALUES (?,?, 'meta', ?,?,?,?,?,?,?,?, 0)
              ON CONFLICT (dashboard_id, platform, account_id) DO UPDATE SET
                profile_name = COALESCE(excluded.profile_name, ad_accounts.profile_name),
                business_id = COALESCE(excluded.business_id, ad_accounts.business_id),
                business_name = COALESCE(excluded.business_name, ad_accounts.business_name),
                name = excluded.name,
                currency = excluded.currency,
                account_status = excluded.account_status,
                access_token = excluded.access_token`,
        args: [
          newId(), dashboardId, profileName ?? null, a.businessId, a.businessName,
          a.accountId, a.name, a.currency, a.accountStatus, seal(token),
        ],
      })
    }
    // A mesma conta pode estar em outras operacoes com o token antigo (vencido): o token novo provou acesso, entao vale para todas.
    let refreshed = 0
    if (accounts.length) {
      const r = await db.execute({
        sql: `UPDATE ad_accounts SET access_token = ? WHERE platform = 'meta' AND dashboard_id <> ? AND account_id IN (SELECT value FROM json_each(?))`,
        args: [seal(token), dashboardId, JSON.stringify(accounts.map((a) => a.accountId))],
      })
      refreshed = r.rowsAffected
    }
    return NextResponse.json({ imported: accounts.length, refreshed, diagnostics })
  } catch (e) {
    return errorResponse(e)
  }
}

/** Liga/desliga a conta, define moeda e imposto do gasto ou define o limite de faturamento (threshold). */
export async function PATCH(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const { id, enabled, billingThresholdCents, spendCurrency, taxPercent } = await req.json()
    await initDb()
    const r = await db.execute({ sql: `SELECT dashboard_id FROM ad_accounts WHERE id = ?`, args: [id] })
    if (!r.rows.length) return NextResponse.json({ error: 'conta nao encontrada' }, { status: 404 })
    if (spendCurrency !== undefined || taxPercent !== undefined) {
      const currency = String(spendCurrency ?? '').toUpperCase(), tax = Number(taxPercent ?? 0)
      if (!/^[A-Z]{3}$/.test(currency) || !(tax >= 0 && tax <= 100)) return NextResponse.json({ error: 'Moeda ou imposto inválido.' }, { status: 400 })
      // Mudou: a versao zerada faz a proxima sincronizacao refazer os 90 dias.
      await db.execute({
        sql: `UPDATE ad_accounts SET insights_version = 0, spend_currency_set = NULLIF(?, currency), tax_percent = ?
              WHERE id = ? AND (COALESCE(spend_currency_set, currency) <> ? OR tax_percent <> ?)`,
        args: [currency, tax, id, currency, tax],
      })
    }
    if (enabled !== undefined) {
      await db.execute({ sql: `UPDATE ad_accounts SET enabled = ? WHERE id = ?`, args: [enabled ? 1 : 0, id] })
    }
    if (billingThresholdCents !== undefined) {
      await db.execute({ sql: `UPDATE ad_accounts SET billing_threshold_cents = ? WHERE id = ?`, args: [Number(billingThresholdCents) || 0, id] })
    }
    return NextResponse.json({ ok: true })
  } catch (e) {
    return errorResponse(e)
  }
}
