import { db, initDb } from '../db'
import { errMessage } from '../errors'
import { buildDraft } from './launch-from-ad'
import { LaunchError } from './launch-meta'
import { buildRange, getAdObjects } from '../metrics'

/** Campanhas com lucro nos ultimos 7 dias, da melhor para a pior. */
export async function listWinners(dashboardId: string) {
  await initDb()
  const tz = Number((await db.execute({ sql: `SELECT tz_offset FROM dashboards WHERE id = ?`, args: [dashboardId] })).rows[0]?.tz_offset ?? -3)
  const day = (back: number) => new Date(Date.now() + tz * 3600 * 1000 - back * 864e5).toISOString().slice(0, 10)
  const rows = await getAdObjects(dashboardId, 'campaign', buildRange(day(6), day(0), tz))
  return rows
    .filter((r) => r.profit > 0 && r.spend > 0 && r.accountId)
    .map((r) => ({ id: r.id, name: r.name, accountId: String(r.accountId), profit: r.profit, spend: r.spend, sales: r.approvedOrders, tz }))
}

export type MigrateInput = { dashboardId: string; campaignIds: string[]; accountId: string; pageId: string; instagramId?: string; pixelId: string }
export type MigrateResult = { campaignId: string; name: string; launchId?: string; warning?: string; error?: string }

/** Um rascunho por campanha, com o anuncio mais lucrativo dela, apontando para a conta reserva. */
export async function migrateWinners(input: MigrateInput): Promise<MigrateResult[]> {
  const { dashboardId, accountId, pageId, pixelId } = input
  if (!accountId || !pageId || !pixelId) throw new LaunchError('Escolha a conta, a página e o pixel de destino.')
  const ids = [...new Set(input.campaignIds)].slice(0, 10)
  if (!ids.length) throw new LaunchError('Marque ao menos uma campanha.')
  const winners = new Map((await listWinners(dashboardId)).map((w) => [w.id, w]))
  const tz = [...winners.values()][0]?.tz ?? -3
  const day = (back: number) => new Date(Date.now() + tz * 3600 * 1000 - back * 864e5).toISOString().slice(0, 10)
  const range = buildRange(day(6), day(0), tz)
  const out: MigrateResult[] = []
  for (const id of ids) {
    const w = winners.get(id)
    if (!w) { out.push({ campaignId: id, name: id, error: 'Esta campanha não está mais com lucro nos últimos 7 dias.' }); continue }
    try {
      if (w.accountId === accountId) throw new LaunchError('A conta de destino é a mesma da campanha.')
      const ads = (await getAdObjects(dashboardId, 'ad', range, { campaignIds: [id] })).filter((a) => a.campaignId === id && a.spend > 0)
      const best = ads.sort((a, b) => b.profit - a.profit)[0]
      if (!best) throw new LaunchError('Nenhum anúncio com gasto nesta campanha.')
      const r = await buildDraft(dashboardId, best.id, { accountId, pageId, instagramId: input.instagramId, pixelId })
      out.push({ campaignId: id, name: w.name, launchId: r.id, warning: r.warning })
    } catch (e) {
      out.push({ campaignId: id, name: w.name, error: errMessage(e) || 'Falha ao criar o rascunho.' })
    }
  }
  return out
}
