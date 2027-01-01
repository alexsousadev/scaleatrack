import { rawStatuses } from './adapters'

const SENSITIVE = /mail|phone|mobile|fone|celular|name|nome|document|cpf|cnpj|^ip$|address|street|zip|cep|city|state|token|secret|password|senha|card|pix|key|ua$|useragent|agent|fb[pc]$/i
const MAX_SAMPLE = 1800

function redact(value: unknown, depth = 0): unknown {
  if (value == null || typeof value !== 'object') return typeof value === 'string' && value.length > 80 ? value.slice(0, 80) + '…' : value
  if (depth >= 5) return '[…]'
  if (Array.isArray(value)) return value.slice(0, 3).map((v) => redact(v, depth + 1))
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(value as Record<string, unknown>).slice(0, 60)) {
    out[k] = SENSITIVE.test(k) ? '[oculto]' : redact(v, depth + 1)
  }
  return out
}

/** Amostra curta do aviso, sem dados pessoais, para entender o que a plataforma mandou. */
export function payloadSample(payload: unknown): string {
  try { return JSON.stringify(redact(payload)).slice(0, MAX_SAMPLE) } catch { return '' }
}

const ABANDONED = /abandon|cart|carrinho/i

/** Nome do evento a registrar quando o adaptador nao reconheceu o aviso: "unknown:<status bruto>". */
export function unknownEvent(payload: unknown): string | null {
  const all = rawStatuses(payload)
  if (!all.length || all.some((s) => ABANDONED.test(s))) return null
  return `unknown:${all[0]}`.slice(0, 60)
}
