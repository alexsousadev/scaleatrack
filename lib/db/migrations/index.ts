import type { Client } from '@libsql/client'
import { up as initial } from './001-initial'
import { up as webhookLogSample } from './002-webhook-log-sample'
import { up as orderAliases } from './003-order-aliases'
import { up as organicTraffic } from './004-organic-traffic'
import { up as organicProfiles } from './005-organic-profiles'
import { up as directs } from './006-directs'
import { up as directsProfiles } from './007-directs-profiles'
import { up as reelJobs } from './008-reel-jobs'
import { up as reelOrigin } from './009-reel-origin'
import { up as reelFacebook } from './010-reel-facebook'

export type Migration = { version: number; name: string; up: (db: Client) => Promise<void> }

/** Ordem crescente e imutavel: mudanca de esquema nova vira uma migracao nova no fim, nunca edita uma antiga. */
export const MIGRATIONS: Migration[] = [
  { version: 1, name: 'initial', up: initial },
  { version: 2, name: 'webhook-log-sample', up: webhookLogSample },
  { version: 3, name: 'order-aliases', up: orderAliases },
  { version: 4, name: 'organic-traffic', up: organicTraffic },
  { version: 5, name: 'organic-profiles', up: organicProfiles },
  { version: 6, name: 'directs', up: directs },
  { version: 7, name: 'directs-profiles', up: directsProfiles },
  { version: 8, name: 'reel-jobs', up: reelJobs },
  { version: 9, name: 'reel-origin', up: reelOrigin },
  { version: 10, name: 'reel-facebook', up: reelFacebook },
]

export async function runMigrations(db: Client) {
  await db.execute(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version    INTEGER PRIMARY KEY,
    applied_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`)
  const done = new Set((await db.execute(`SELECT version FROM schema_migrations`)).rows.map((r) => Number(r.version)))
  const applied: number[] = []
  for (const m of [...MIGRATIONS].sort((a, b) => a.version - b.version)) {
    if (done.has(m.version)) continue
    await m.up(db)
    await db.execute({ sql: `INSERT OR IGNORE INTO schema_migrations (version) VALUES (?)`, args: [m.version] })
    applied.push(m.version)
  }
  return applied
}
