export const SENSITIVE_KEY = /secret|token|hottok|password|authorization|api_?key/i

const MAX_DEPTH = 12

/** Mascara chaves sensiveis recursivamente antes de gravar ou exibir payloads de webhook. */
export function redactPayload(value: unknown, depth = 0): unknown {
  if (depth >= MAX_DEPTH) return value
  if (Array.isArray(value)) return value.map((item) => redactPayload(item, depth + 1))
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value)) {
      out[k] = SENSITIVE_KEY.test(k) ? '[redacted]' : redactPayload(v, depth + 1)
    }
    return out
  }
  return value
}

const STRING_PAIR_RE = /("([^"]*(?:secret|token|hottok|password|authorization|api_?key)[^"]*)"\s*:\s*)"(?:[^"\\]|\\.)*"/gi
const PRIMITIVE_PAIR_RE = /("([^"]*(?:secret|token|hottok|password|authorization|api_?key)[^"]*)"\s*:\s*)(?:-?\d+(?:\.\d+)?|true|false)/gi

/** Formata JSON mascarando chaves sensiveis; se truncado/invalido, mascara por regex. */
export function redactRawString(raw: string): string {
  try {
    return JSON.stringify(redactPayload(JSON.parse(raw)), null, 2)
  } catch {
    return raw
      .replace(STRING_PAIR_RE, '$1"[redacted]"')
      .replace(PRIMITIVE_PAIR_RE, '$1"[redacted]"')
  }
}
