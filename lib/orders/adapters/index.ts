import type { NormalizedOrder } from './base'
import { normalizeKirvano } from './kirvano'
import { normalizeCakto } from './cakto'
import { normalizeHotmart } from './hotmart'
import { normalizeWiapy } from './wiapy'
import { normalizeLowify } from './lowify'
import { normalizeKiwify } from './kiwify'
import { normalizeXpag } from './xpag'
import { normalizeGeneric } from './generic'

export type Platform = 'kirvano' | 'cakto' | 'hotmart' | 'lowify' | 'wiapy' | 'kiwify' | 'xpag' | 'generic'

export const PLATFORMS: { id: Platform; label: string }[] = [
  { id: 'kiwify', label: 'Kiwify' },
  { id: 'lowify', label: 'Lowify' },
  { id: 'wiapy', label: 'Wiapy' },
  { id: 'hotmart', label: 'Hotmart' },
  { id: 'kirvano', label: 'Kirvano' },
  { id: 'cakto', label: 'Cakto' },
  { id: 'xpag', label: 'XPag' },
  { id: 'generic', label: 'Genérico (outra plataforma)' },
]

const MAP: Record<Platform, (p: any) => NormalizedOrder | null> = {
  kiwify: normalizeKiwify,
  kirvano: normalizeKirvano,
  cakto: normalizeCakto,
  hotmart: normalizeHotmart,
  lowify: normalizeLowify,
  wiapy: normalizeWiapy,
  xpag: normalizeXpag,
  generic: normalizeGeneric,
}

export function normalize(platform: string, payload: any): NormalizedOrder | null {
  const fn = MAP[platform as Platform]
  if (!fn) return null
  return fn(payload)
}

export * from './base'
