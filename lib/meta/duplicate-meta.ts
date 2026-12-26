import { budgetRoom } from '../rules/budget-cap'
import { typedRows, type DbRow } from '../db/query'
import { db, initDb } from '../db'
import type { MetaCopyResult } from './types'
import { GRAPH, MetaApiError, metaRequest } from './client'
import { LaunchError, launchAccount } from '../launch/launch-meta'

export type DuplicateInput = { dashboardId: string; id: string; budgetCents?: number | null; mode: 'paused' | 'tomorrow' }

/** Copia campanha ou conjunto na Meta (com tudo dentro) e, se pedido, troca o orcamento diario da copia. */
export async function duplicateAdObject({ dashboardId, id, budgetCents, mode }: DuplicateInput) {
  await initDb()
  const row = typedRows<DbRow>(await db.execute({
    sql: `SELECT o.level, o.account_id, o.daily_budget_cents FROM ad_objects o WHERE o.dashboard_id = ? AND o.object_id = ? AND o.platform = 'meta' AND o.level IN ('campaign', 'adset')`,
    args: [dashboardId, id],
  }))[0]
  if (!row) throw new LaunchError('Campanha ou conjunto não encontrado nesta operação.')
  if (mode === 'tomorrow') {
    const planned = budgetCents && budgetCents > 0 ? Math.round(budgetCents) : Number(row.daily_budget_cents || 0)
    if (planned > 0) {
      const room = await budgetRoom(dashboardId, '', String(row.account_id), 0)
      if (room != null && planned > room) {
        throw new LaunchError('Passaria do teto diário de verba da operação.', 'Aumente o teto em Regras > Teto diário ou escolha um valor menor.')
      }
    }
  }
  const { token, tzOffset } = await launchAccount(dashboardId, String(row.account_id))
  const body = new URLSearchParams({ access_token: token, status_option: 'PAUSED' })
  if (row.level === 'campaign') body.set('deep_copy', 'true')
  if (mode === 'tomorrow') {
    const local = new Date(Date.now() + tzOffset * 36e5)
    const midnight = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + 1) - tzOffset * 36e5
    const iso = new Date(midnight).toISOString()
    body.set('start_time', iso)
    body.set('status_option', 'ACTIVE')
  }
  let json: MetaCopyResult
  try {
    json = await metaRequest<MetaCopyResult>(`${GRAPH}/${id}/copies`, { method: 'POST', body, timeoutMs: 50000 })
  } catch (e) {
    if (!(e instanceof MetaApiError) || e.network) throw new LaunchError('A Meta não respondeu a tempo.', 'A cópia pode ter sido criada mesmo assim. Confira no Gerenciador de Anúncios antes de tentar de novo.')
    if (e.code === 190) throw new LaunchError('O token da Meta venceu ou foi trocado.', 'Conecte a conta de novo em Integrações.')
    throw new LaunchError(`Meta: ${e.userMessage || e.message}`)
  }
  const copy = String(json.copied_campaign_id || json.copied_adset_id || json.ad_object_ids?.[0]?.copied_id || json.id || '')
  if (!copy) throw new LaunchError('A Meta não devolveu o ID da cópia.')
  let budget: 'unchanged' | 'updated' | 'failed' = 'unchanged'
  if (budgetCents && budgetCents > 0) {
    try {
      await metaRequest(`${GRAPH}/${copy}`, { method: 'POST', body: new URLSearchParams({ access_token: token, daily_budget: String(Math.round(budgetCents)) }) })
      budget = 'updated'
    } catch { budget = 'failed' }
  }
  return { id: copy, budget }
}
