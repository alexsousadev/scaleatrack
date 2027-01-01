import { db, newId } from './client'
import type { DbRow } from '../db/query'
import { runOrderMaintenance } from './maintenance'
import { runMigrations } from './migrations'

export { db, newId } from './client'
export { linkBumps } from './maintenance'

let ready: Promise<void> | null = null

/** Roda as migracoes pendentes uma vez por processo; as conferencias seguintes reaproveitam a mesma promessa. */
export function initDb() {
  if (!ready) {
    ready = (async () => {
      await runMigrations(db)
      void runOrderMaintenance().catch((e) => console.error('Manutencao das vendas:', e?.message))
    })().catch((e) => {
      ready = null
      throw e
    })
  }
  return ready
}

/**
 * Sem login, o app precisa de pelo menos um dashboard pra funcionar.
 * Cria na primeira vez que alguem abre.
 */
export async function ensureDefaultDashboard(): Promise<string> {
  await initDb()
  const r = await db.execute(`SELECT id FROM dashboards ORDER BY created_at LIMIT 1`)
  if (r.rows.length) return String((r.rows[0] as DbRow).id)

  const id = newId()
  await db.execute({ sql: `INSERT INTO dashboards (id, name) VALUES (?, ?)`, args: [id, 'Meu dashboard'] })
  return id
}

/** Valida que o dashboard existe antes de consultar metricas. */
const existing = new Map<string, number>()
/** Lembra por 2 minutos as operacoes que existem: cada visita de pagina perguntava ao banco. */
export async function dashboardExists(id: string): Promise<boolean> {
  if ((existing.get(id) ?? 0) > Date.now()) return true
  await initDb()
  const r = await db.execute({ sql: `SELECT 1 FROM dashboards WHERE id = ? LIMIT 1`, args: [id] })
  if (r.rows.length) { if (existing.size > 500) existing.clear(); existing.set(id, Date.now() + 120e3) }
  return r.rows.length > 0
}

/** Operacao excluida: para de responder como existente na hora, sem esperar o cache vencer. */
export function forgetDashboardExists(id: string) {
  existing.delete(id)
}
