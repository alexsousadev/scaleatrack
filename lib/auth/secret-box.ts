import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto'

/*
 * Credenciais de saida (token da Meta, token CAPI) cifradas no banco com AES-256-GCM.
 * Sem DATA_ENCRYPTION_KEY grava em texto como antes; valores antigos (sem prefixo) continuam lidos.
 */
const PREFIX = 'enc:v1:'
const key = () => {
  const raw = process.env.DATA_ENCRYPTION_KEY
  return raw ? createHash('sha256').update(raw).digest() : null
}

export function seal(value: string | null | undefined): string | null {
  if (value == null || value === '' || String(value).startsWith(PREFIX)) return value ?? null
  const k = key()
  if (!k) return String(value)
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', k, iv)
  const body = Buffer.concat([c.update(String(value), 'utf8'), c.final()])
  return PREFIX + [iv, c.getAuthTag(), body].map((b) => b.toString('base64url')).join('.')
}

export function unseal(value: unknown): string {
  const s = value == null ? '' : String(value)
  if (!s.startsWith(PREFIX)) return s
  const k = key()
  if (!k) throw new Error('DATA_ENCRYPTION_KEY ausente: nao da para ler a credencial cifrada')
  const [iv, tag, body] = s.slice(PREFIX.length).split('.').map((p) => Buffer.from(p, 'base64url'))
  const d = createDecipheriv('aes-256-gcm', k, iv)
  d.setAuthTag(tag)
  return Buffer.concat([d.update(body), d.final()]).toString('utf8')
}

/** Ultimos caracteres para mostrar na tela sem expor a credencial. */
export const secretSuffix = (value: unknown, n: number) => {
  const s = unseal(value)
  return s ? s.slice(-n) : null
}
