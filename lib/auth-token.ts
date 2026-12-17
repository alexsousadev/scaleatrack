/**
 * Sessao do painel: "v1.<expira em ms>.<assinatura>". A assinatura usa a senha e o segredo do painel,
 * entao trocar qualquer um dos dois derruba todas as sessoes. Web Crypto: roda no proxy e nas rotas.
 */
export const SESSION_COOKIE = 'scaletrack_auth'
export const SESSION_DAYS = 30

const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('')

async function key(): Promise<CryptoKey | null> {
  const password = process.env.PANEL_PASSWORD
  if (!password) return null
  const secret = process.env.PANEL_AUTH_SECRET || password
  return crypto.subtle.importKey('raw', new TextEncoder().encode(`${password}:${secret}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
}

const sign = async (k: CryptoKey, exp: number) => hex(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(`v1.${exp}`)))

/** Compara sem parar no primeiro caractere diferente: o tempo nao revela quanto acertou. */
export function sameText(a: string, b: string): boolean {
  let diff = a.length ^ b.length
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0)
  return diff === 0
}

export async function createSession(now = Date.now()): Promise<string | null> {
  const k = await key()
  if (!k) return null
  const exp = now + SESSION_DAYS * 864e5
  return `v1.${exp}.${await sign(k, exp)}`
}

export async function validSession(token: string | undefined, now = Date.now()): Promise<boolean> {
  const k = await key()
  const [v, expText, mac] = String(token ?? '').split('.')
  const exp = Number(expText)
  if (!k || v !== 'v1' || !Number.isFinite(exp) || exp < now || !mac) return false
  return sameText(mac, await sign(k, exp))
}
