/** Valores aceitos nos perfis e reels organicos (compartilhado entre API e tela). */
export const PROFILE_STATUS = [['criando', 'Criando'], ['testando', 'Testando'], ['ativo', 'Ativo'], ['pausado', 'Pausado'], ['morto', 'Morto']] as const
export const POST_STATUS = [['ideia', '1 · Ideia'], ['roteiro', '2 · Roteiro'], ['video', '3 · Vídeo pronto'], ['agendado', '4 · Agendado'], ['postado', '5 · Postado']] as const
export const PLATFORMS = [['instagram', 'Instagram'], ['tiktok', 'TikTok'], ['youtube', 'YouTube Shorts']] as const

const ids = (l: readonly (readonly [string, string])[]) => l.map(([id]) => id) as string[]
export const isProfileStatus = (v: unknown) => ids(PROFILE_STATUS).includes(String(v))
export const isPostStatus = (v: unknown) => ids(POST_STATUS).includes(String(v))
export const isPlatform = (v: unknown) => ids(PLATFORMS).includes(String(v))

export const cleanHandle = (v: unknown) => String(v ?? '').trim().replace(/^https?:\/\/(www\.)?(instagram|tiktok)\.com\//i, '').replace(/^@+/, '').replace(/[/?#].*$/, '').slice(0, 60)
export const int = (v: unknown, max = 1e12) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n > 0 ? Math.min(n, max) : 0 }
export const day = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null)
