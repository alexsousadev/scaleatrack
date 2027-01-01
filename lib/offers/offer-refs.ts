import { asObject } from '../json'

export const REF_KINDS = { page: 'Página concorrente', ads_library: 'Biblioteca de anúncios', hook: 'Hook', idea: 'Ideia' } as const
export type RefKind = keyof typeof REF_KINDS

export type RefInput = { kind: RefKind; url: string | null; body: string; tags: string[] }

/** Valida o corpo; devolve a mensagem de erro ou os campos prontos. So http(s) vira link. */
export function cleanRef(rawInput: unknown): string | RefInput {
  const input = asObject(rawInput)
  const kind = input?.kind
  if (typeof kind !== 'string' || !Object.hasOwn(REF_KINDS, kind)) return 'Tipo de referência inválido.'
  const rawUrl = typeof input?.url === 'string' ? input.url.trim() : ''
  let url: string | null = null
  if (rawUrl) {
    try {
      const u = new URL(rawUrl)
      if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error()
      if (rawUrl.length > 2000) throw new Error()
      url = u.toString()
    } catch { return 'Informe um link http(s) válido.' }
  }
  const body = typeof input?.body === 'string' ? input.body.trim().slice(0, 4000) : ''
  if (!url && !body) return 'Informe um link ou um texto.'
  const tagList = Array.isArray(input?.tags) ? input.tags : typeof input?.tags === 'string' ? input.tags.split(',') : []
  const tags = [...new Set(tagList.map((t: unknown) => String(t ?? '').trim().toLowerCase().slice(0, 30)).filter(Boolean))].slice(0, 10) as string[]
  return { kind: kind as RefKind, url, body, tags }
}
