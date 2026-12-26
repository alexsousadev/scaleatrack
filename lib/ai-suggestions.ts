import { db, initDb, newId } from './db'
import { typedRows, type DbRow } from './db/query'
import { errMessage } from './errors'
import { changeAmount, LaunchError, setAdStatus } from './launch/launch-meta'
import { normalizeLaunch } from './launch/launch'
import { notifyRule } from './notifications/notifications'

/* Sugestoes da IA: o MCP so cria linhas aqui. Quem executa na Meta e a pessoa, aprovando na tela. */

export const MAX_PENDING = 20
export type SuggestionKind = 'pause' | 'activate' | 'budget' | 'draft'
export type Suggestion = { id: string; kind: SuggestionKind; objectId: string; payload: Record<string, any>; reason: string; status: 'pending' | 'approved' | 'rejected' | 'failed'; createdAt: string; decidedAt: string | null }

const parse = (r: any): Suggestion => {
  let payload: Record<string, any> = {}
  try { payload = JSON.parse(String(r.payload)) } catch { /* payload ilegivel: mostra vazio */ }
  return { id: String(r.id), kind: r.kind, objectId: String(r.object_id), payload, reason: String(r.reason), status: r.status, createdAt: String(r.created_at), decidedAt: r.decided_at ?? null }
}

export async function listSuggestions(dashboardId: string, limit = 100): Promise<Suggestion[]> {
  await initDb()
  const r = await db.execute({ sql: `SELECT * FROM ai_suggestions WHERE dashboard_id = ? ORDER BY (status = 'pending') DESC, created_at DESC LIMIT ?`, args: [dashboardId, limit] })
  return r.rows.map(parse)
}

/** Cria a sugestao pendente. Recusa quando ja ha 20 pendentes ou uma igual esperando. */
export async function createSuggestion(dashboardId: string, kind: SuggestionKind, input: { objectId?: string; payload: Record<string, any>; reason: string }): Promise<{ id: string }> {
  await initDb()
  const reason = String(input.reason ?? '').trim().slice(0, 500)
  if (reason.length < 3) throw new Error('Explique o motivo da sugestão.')
  const payload = JSON.stringify(input.payload)
  if (payload.length > 60000) throw new Error('Sugestão grande demais.')
  const objectId = String(input.objectId ?? '')
  const pending = await db.execute({ sql: `SELECT kind, object_id FROM ai_suggestions WHERE dashboard_id = ? AND status = 'pending'`, args: [dashboardId] })
  if (pending.rows.length >= MAX_PENDING) throw new Error(`Já existem ${MAX_PENDING} sugestões pendentes. Aguarde a pessoa aprovar ou rejeitar antes de sugerir mais.`)
  if (objectId && pending.rows.some((p) => p.kind === kind && String(p.object_id) === objectId)) throw new Error('Já existe uma sugestão igual esperando aprovação.')
  const id = newId()
  await db.execute({ sql: `INSERT INTO ai_suggestions (id, dashboard_id, kind, object_id, payload, reason) VALUES (?,?,?,?,?,?)`, args: [id, dashboardId, kind, objectId, payload, reason] })
  const what = { pause: 'Pausar', activate: 'Ativar', budget: 'Mudar orçamento de', draft: 'Novo rascunho:' }[kind]
  await notifyRule(dashboardId, `ai-${id}`, 'Sugestão da IA para aprovar', `${what} ${input.payload.name || objectId}`, '/sugestoes').catch(() => {})
  return { id }
}

/** Aprovar executa pelas mesmas funcoes do painel (respeitando o teto diario); rejeitar so marca. */
export async function decideSuggestion(dashboardId: string, id: string, approve: boolean): Promise<{ status: Suggestion['status']; error?: string }> {
  await initDb()
  const row = typedRows<DbRow>(await db.execute({ sql: `SELECT * FROM ai_suggestions WHERE id = ? AND dashboard_id = ?`, args: [id, dashboardId] }))[0]
  if (!row) throw new LaunchError('Sugestão não encontrada.')
  const claim = await db.execute({ sql: `UPDATE ai_suggestions SET status = ?, decided_at = ? WHERE id = ? AND dashboard_id = ? AND status = 'pending'`, args: [approve ? 'approved' : 'rejected', new Date().toISOString(), id, dashboardId] })
  if (!claim.rowsAffected) throw new LaunchError('Esta sugestão já foi decidida.')
  if (!approve) return { status: 'rejected' }
  const s = parse(row)
  try {
    if (s.kind === 'pause' || s.kind === 'activate') {
      await setAdStatus(dashboardId, s.objectId, s.kind === 'activate')
      // Decisao da pessoa: nenhuma regra reativa este item depois.
      await db.execute({ sql: `UPDATE rule_runs SET released = 1 WHERE dashboard_id = ? AND object_id = ?`, args: [dashboardId, s.objectId] })
    } else if (s.kind === 'budget') {
      const to = Number(s.payload.valueCents)
      if (!Number.isInteger(to) || to <= 0) throw new LaunchError('Valor de orçamento inválido na sugestão.')
      await changeAmount(dashboardId, s.objectId, 'budget', () => to)
    } else {
      const c = normalizeLaunch(s.payload.config)
      const name = String(s.payload.name || c.name || 'Sem nome').slice(0, 120)
      await db.execute({ sql: `INSERT INTO launches (id, dashboard_id, name, status, config) VALUES (?,?,?,?,?)`, args: [newId(), dashboardId, name, 'draft', JSON.stringify({ ...c, name })] })
    }
    return { status: 'approved' }
  } catch (e) {
    const error = String(errMessage(e) || 'A Meta recusou.')
    await db.execute({ sql: `UPDATE ai_suggestions SET status = 'failed', payload = ? WHERE id = ?`, args: [JSON.stringify({ ...s.payload, error }), id] })
    return { status: 'failed', error }
  }
}
