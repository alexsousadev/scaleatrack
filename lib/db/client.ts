import { createClient } from '@libsql/client'
import { randomBytes } from 'crypto'
import { batchReads } from './batch'

// Sem TURSO_DATABASE_URL o painel usa ./local.db. DB_REQUIRE_REMOTE=1 recusa esse arquivo (ambiente sem disco persistente).
const databaseUrl = process.env.TURSO_DATABASE_URL || (process.env.DB_REQUIRE_REMOTE === '1' ? '' : 'file:local.db')

if (!databaseUrl) {
  throw new Error('TURSO_DATABASE_URL ausente e DB_REQUIRE_REMOTE=1. Configure um banco Turso/libSQL nas variaveis de ambiente.')
}

export const db = createClient({
  url: databaseUrl,
  authToken: process.env.TURSO_AUTH_TOKEN,
})

batchReads(db)

/** Id curto no mesmo formato que os gateways costumam aceitar em querystring. */
export function newId() {
  return randomBytes(12).toString('hex')
}
