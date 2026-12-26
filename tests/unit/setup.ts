import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'lamprey-test-'))
process.env.TURSO_DATABASE_URL = `file:${join(dir, 'test.db')}`
delete process.env.TURSO_AUTH_TOKEN
process.env.META_API_VERSION = 'v21.0'
