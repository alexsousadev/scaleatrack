import { randomBytes } from 'node:crypto'

export const CHANNELS = ['instagram', 'whatsapp', 'tiktok', 'outro'] as const
export type Channel = (typeof CHANNELS)[number]
export const CHANNEL_LABEL: Record<Channel, string> = { instagram: 'Instagram', whatsapp: 'WhatsApp', tiktok: 'TikTok', outro: 'Outro' }

export const PLACEMENTS = ['bio', 'stories', 'reels', 'direct', 'post', 'status', 'grupo', 'lista', 'video', 'perfil', 'outro'] as const
export const PLACEMENTS_BY_CHANNEL: Record<Channel, string[]> = {
  instagram: ['bio', 'stories', 'reels', 'direct', 'post'],
  whatsapp: ['status', 'grupo', 'lista', 'direct'],
  tiktok: ['bio', 'video', 'perfil', 'direct'],
  outro: ['outro'],
}

const SLUG_RE = /^[a-z0-9]{5,16}$/
const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789'

/** Slug do link curto: sem so-digitos (viraria "id" de anuncio nas UTMs) e sem letras ambiguas. */
export function newSlug(len = 7): string {
  for (;;) {
    const bytes = randomBytes(len)
    const slug = Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('')
    if (/[a-z]/.test(slug)) return slug
  }
}

export const validSlug = (slug: unknown): slug is string => typeof slug === 'string' && SLUG_RE.test(slug) && /[a-z]/.test(slug)

/** Nome livre da campanha vira "lancamento-verao": minusculo, sem acento, so letras/numeros/hifen. */
export function campaignSlug(name: unknown): string {
  return String(name ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
}

export function httpUrl(value: unknown): URL | null {
  try {
    const u = new URL(String(value ?? '').trim())
    return /^https?:$/.test(u.protocol) ? u : null
  } catch {
    return null
  }
}

export type TrackedParams = { channel: string; placement: string; campaign: string; slug: string }

/** URL final da pagina com as UTMs do link. Querystring e hash que ja existiam ficam; utm_* iguais sao trocadas. */
export function buildTrackedUrl(targetUrl: string, p: TrackedParams): string {
  const u = httpUrl(targetUrl)
  if (!u) throw new Error('URL de destino inválida.')
  u.searchParams.set('utm_source', p.channel)
  u.searchParams.set('utm_medium', p.placement)
  u.searchParams.set('utm_campaign', p.campaign)
  u.searchParams.set('utm_content', p.slug)
  return u.toString()
}

export const shortUrl = (origin: string, slug: string) => `${origin.replace(/\/+$/, '')}/l/${slug}`
