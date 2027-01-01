import type { Client, InStatement, ResultSet } from '@libsql/client'

/*
 * O banco fica longe (~200 ms por viagem). Leituras pedidas no mesmo instante vao juntas numa viagem so,
 * e as identicas sao feitas uma vez. Escritas continuam uma a uma, na hora.
 */
type Waiting = { stmt: { sql: string; args: any }; done: ((r: ResultSet) => void)[]; fail: ((e: unknown) => void)[] }

export function batchReads(db: Client) {
  const single = db.execute.bind(db) as (stmt: InStatement) => Promise<ResultSet>
  let waiting = new Map<string, Waiting>()

  async function flushReads() {
    const all = [...waiting.values()]
    waiting = new Map()
    const alone = (w: Waiting) => single(w.stmt).then((r) => w.done.forEach((f) => f(r)), (e) => w.fail.forEach((f) => f(e)))
    for (let i = 0; i < all.length; i += 30) {
      const group = all.slice(i, i + 30)
      if (group.length === 1) { void alone(group[0]); continue }
      db.batch(group.map((w) => w.stmt), 'read').then(
        (results) => group.forEach((w, k) => w.done.forEach((f) => f(results[k]))),
        // Uma consulta com erro derruba o lote: refaz separado para so ela falhar.
        () => group.forEach((w) => void alone(w)),
      )
    }
  }

  db.execute = ((input: InStatement | string, args?: any) => {
    const stmt = typeof input === 'string' ? { sql: input, args: args ?? [] } : { sql: input.sql, args: input.args ?? [] }
    if (!/^\s*(SELECT|WITH)\b/i.test(stmt.sql) || /\b(INSERT|UPDATE|DELETE)\s+(INTO|OR|FROM|\w+\s+SET)\b/i.test(stmt.sql)) return single(stmt)
    return new Promise<ResultSet>((done, fail) => {
      if (!waiting.size) setImmediate(flushReads)
      const key = JSON.stringify([stmt.sql, stmt.args], (_, v) => (typeof v === 'bigint' ? `${v}n` : v))
      const same = waiting.get(key)
      if (same) { same.done.push(done); same.fail.push(fail) }
      else waiting.set(key, { stmt, done: [done], fail: [fail] })
    })
  }) as typeof db.execute
}
