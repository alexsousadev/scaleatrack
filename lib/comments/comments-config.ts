import { asObject } from '../json'
/** Regras puras da moderacao de comentarios: valem no servidor, na tela e nos testes. */

export const REQUIRED_COMMENT_PERMS = [
  'pages_show_list',
  'pages_read_engagement',
  'pages_read_user_content',
  'pages_manage_engagement',
] as const

export type CommentErrorStep = 'anúncios' | 'token da página' | 'ler comentários' | 'moderar comentário'

export type CommentPageError = {
  pageId: string
  step: CommentErrorStep
  message: string
}

export type CommentDiagnostic = {
  accountId: string
  accountName: string
  tokenType: string
  tokenSuffix: string
  grantedPermissions: string[]
  missingPermissions: string[]
  visiblePages: number
  activeAds: number
  checkedStories: number
  pageErrors: CommentPageError[]
}

export type CommentStatus = {
  at: string
  checked: number
  hidden: number
  replied: number
  errors: string[]
  diagnostics?: CommentDiagnostic[]
}

export type CommentSettings = {
  enabled: boolean
  words: string[]
  hideLinks: boolean
  autoReply: boolean
  replyText: string
  questions: string[]
}

export const DEFAULT_WORDS = [
  'golpe', 'golpista', 'fraude', 'fraudulento', 'enganacao', 'enganação', 'roubo', 'ladrao', 'ladrão', 'pirâmide', 'piramide', 'picaretagem', 'mentira', 'nao entrega', 'não entrega',
  'estafa', 'estafador', 'scam', 'scammer', 'fraudulenta', 'engaño', 'engano', 'ladrón', 'ladron', 'robo', 'timo', 'mentiroso', 'no entrega', 'no llega',
]

export const DEFAULT_QUESTIONS = [
  'como compro', 'como comprar', 'como faço para comprar', 'como faco para comprar', 'onde compro', 'onde comprar', 'como adquirir',
  'cómo compro', 'cómo comprar', 'como puedo comprar', 'cómo puedo comprar', 'dónde compro', 'donde compro', 'dónde comprar', 'como adquirir',
]

export const DEFAULT_COMMENTS: CommentSettings = {
  enabled: false, words: DEFAULT_WORDS, hideLinks: true, autoReply: false,
  replyText: 'Oi! É só clicar no botão do anúncio para ver a oferta e comprar. / ¡Hola! Haz clic en el botón del anuncio para ver la oferta y comprar.',
  questions: DEFAULT_QUESTIONS,
}

const list = (v: unknown, max: number, size: number) =>
  Array.isArray(v) ? Array.from(new Set(v.map((x) => String(x ?? '').trim().toLowerCase().slice(0, size)).filter(Boolean))).slice(0, max) : null

export function cleanComments(rawInput: unknown): CommentSettings {
  const input = asObject(rawInput)
  const s = input && typeof input === 'object' ? input : {}
  return {
    enabled: s.enabled === true,
    words: list(s.words, 300, 60) ?? DEFAULT_COMMENTS.words,
    hideLinks: s.hideLinks === undefined ? DEFAULT_COMMENTS.hideLinks : !!s.hideLinks,
    autoReply: s.autoReply === true,
    replyText: typeof s.replyText === 'string' && s.replyText.trim() ? s.replyText.trim().slice(0, 500) : DEFAULT_COMMENTS.replyText,
    questions: list(s.questions, 100, 80) ?? DEFAULT_COMMENTS.questions,
  }
}

/** Minusculo e sem acento, para "Cómo compro" casar com "como compro". */
export const fold = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

const escape = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const LINK = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|br|io|me|xyz|shop|store|site|online|link|app|co|ly|info|club|top)\b)/i

const has = (text: string, terms: string[]) => terms.some((t) => { const f = fold(t).trim(); return !!f && new RegExp(`(?<![a-z0-9])${escape(f)}`).test(text) })

/** O que fazer com um comentario novo. Ocultar vence responder. */
export function classifyComment(raw: string, s: CommentSettings): { hide: string | null; reply: boolean } {
  const text = fold(raw)
  if (has(text, s.words)) return { hide: 'palavra proibida', reply: false }
  if (s.hideLinks && LINK.test(raw)) return { hide: 'link externo', reply: false }
  return { hide: null, reply: s.autoReply && has(text, s.questions) }
}
