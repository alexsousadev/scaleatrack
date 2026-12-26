import { db, initDb, newId } from '../db'
import { typedRows, type DbRow } from '../db/query'
import { normalizeLaunch, previewDuplicateNames, type LaunchConfig } from './launch'
import { LaunchError } from './launch-meta'

export async function duplicateLaunchDrafts(
  dashboardId: string,
  sourceId: string,
  opts?: { count?: number; names?: string[]; nameBase?: string; keepStartAt?: boolean },
): Promise<{ created: { id: string; name: string; config: LaunchConfig }[] }> {
  await initDb()
  const row = typedRows<DbRow>(await db.execute({
    sql: `SELECT id, name, config FROM launches WHERE id = ? AND dashboard_id = ? AND status != 'template'`,
    args: [sourceId, dashboardId],
  }))[0]
  if (!row) throw new LaunchError('Rascunho não encontrado.')

  const rawNames = Array.isArray(opts?.names) && opts.names.length > 0 ? opts.names : undefined
  const count = rawNames ? rawNames.length : Number(opts?.count ?? 1)
  if (!Number.isInteger(count) || count < 1 || count > 10) {
    throw new LaunchError('Escolha entre 1 e 10 cópias.')
  }

  const existingRes = await db.execute({
    sql: `SELECT name FROM launches WHERE dashboard_id = ? AND status != 'template'`,
    args: [dashboardId],
  })
  const existingNames = (existingRes.rows).map((r) => String(r.name || ''))
  const base = opts?.nameBase?.trim() || String(row.name || '')

  let names: string[]
  if (rawNames) {
    const used = new Set(existingNames.map((s) => s.trim().toLowerCase()))
    names = rawNames.map((entry) => {
      const trimmed = String(entry ?? '').trim().slice(0, 120)
      if (trimmed) {
        used.add(trimmed.toLowerCase())
        return trimmed
      }
      const [generated] = previewDuplicateNames(base, 1, used)
      used.add(generated.toLowerCase())
      return generated
    })
  } else {
    names = previewDuplicateNames(base, count, existingNames)
  }

  const sourceConfig = normalizeLaunch(JSON.parse(String(row.config || '{}')))
  const created = names.map((name) => ({
    id: newId(),
    name,
    config: {
      ...sourceConfig,
      name,
      startAt: opts?.keepStartAt ? sourceConfig.startAt : '',
    },
  }))

  await db.batch(
    created.map((item) => ({
      sql: `INSERT INTO launches (id, dashboard_id, name, status, config, result) VALUES (?,?,?,?,?,?)`,
      args: [item.id, dashboardId, item.name, 'draft', JSON.stringify(item.config), '{}'],
    })),
    'write',
  )

  return { created }
}
