/* Logica pura de permissoes e montagem de campanhas via MCP (sem db nem node:*). */
import { PRESETS, normalizeLaunch, withPreset, type LaunchAd, type LaunchCard, type LaunchConfig } from '../launch/launch'
import { asObject } from '../json'

export type McpLaunchPolicy = { enabled: boolean; allowActivate: boolean }

export function cleanMcpLaunchPolicy(raw: unknown): McpLaunchPolicy {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const enabled = r.enabled === true
  return { enabled, allowActivate: enabled && r.allowActivate === true }
}

export function checkMcpLaunchPermission(policy: McpLaunchPolicy, activate: boolean): string | null {
  if (!policy.enabled) {
    return 'Publicação de campanhas pelo MCP está desativada. Ative em Conectar IA no painel do ScaleTrack.'
  }
  if (activate && !policy.allowActivate) {
    return 'Ativar campanhas automaticamente pelo MCP está desativado. Publique pausada (ativar: false) ou libere em Conectar IA.'
  }
  return null
}

function mapStructure(v: unknown): LaunchConfig['structure'] | undefined {
  if (typeof v !== 'string') return undefined
  const k = v.trim().toLowerCase()
  if (k === 'single' || k === '1-1-x') return 'single'
  if (k === 'adsets' || k === '1-x-1') return 'adsets'
  if (k === 'campaigns' || k === '1-1-1') return 'campaigns'
  return undefined
}

function mapBudgetLevel(v: unknown): LaunchConfig['budgetLevel'] | undefined {
  if (typeof v !== 'string') return undefined
  const k = v.trim().toLowerCase()
  if (k === 'campaign' || k === 'cbo' || k === 'campanha') return 'campaign'
  if (k === 'adset' || k === 'abo' || k === 'conjunto') return 'adset'
  return undefined
}

function mapBid(v: unknown): LaunchConfig['bid'] | undefined {
  if (typeof v !== 'string') return undefined
  const k = v.trim().toLowerCase()
  if (k === 'volume' || k === 'maior_volume') return 'volume'
  if (k === 'cap' || k === 'custo_maximo') return 'cap'
  return undefined
}

function mapAdKind(input: unknown): LaunchAd['kind'] {
  const raw = asObject(input)
  const k = String(raw.kind ?? raw.tipo ?? '').trim().toLowerCase()
  if (k === 'carousel' || k === 'carrossel' || Array.isArray(raw.cards) || Array.isArray(raw.cartoes)) return 'carousel'
  if (k === 'video' || k === 'vídeo' || raw.videoId || raw.video_id) return 'video'
  return 'image'
}

function mapCard(input: unknown, makeId: () => string): LaunchCard {
  const raw = asObject(input)
  const videoId = raw.videoId ?? raw.video_id
  const kind: LaunchCard['kind'] = String(raw.kind ?? raw.tipo ?? '').toLowerCase().includes('vid') || videoId ? 'video' : 'image'
  const headline = raw.headline ?? raw.titulo
  return {
    id: String(raw.id || makeId()),
    kind,
    ...(raw.hash ? { hash: String(raw.hash) } : {}),
    ...(videoId ? { videoId: String(videoId) } : {}),
    ...(headline ? { headline: String(headline) } : {}),
  }
}

function mapAd(input: unknown, index: number, makeId: () => string): LaunchAd {
  const raw = asObject(input)
  const kind = mapAdKind(raw)
  const videoId = raw.videoId ?? raw.video_id
  const message = raw.message ?? raw.mensagem
  const headline = raw.headline ?? raw.titulo
  const group = raw.group ?? raw.grupo
  const rawCards = Array.isArray(raw.cards) ? raw.cards : Array.isArray(raw.cartoes) ? raw.cartoes : undefined
  return {
    id: String(raw.id || makeId()),
    name: String(raw.name ?? raw.nome ?? `CT${index + 1}`).trim().slice(0, 100) || `CT${index + 1}`,
    kind,
    ...(raw.hash ? { hash: String(raw.hash) } : {}),
    ...(videoId ? { videoId: String(videoId) } : {}),
    ...(raw.thumb ? { thumb: String(raw.thumb) } : {}),
    ...(message ? { message: String(message) } : {}),
    ...(headline ? { headline: String(headline) } : {}),
    ...(group ? { group: String(group) } : {}),
    ...(kind === 'carousel' ? { cards: (rawCards ?? []).map((x) => mapCard(x, makeId)) } : {}),
  }
}

const fallbackId = () => Math.random().toString(36).slice(2, 10)

export function mergeMcpLaunchConfig(
  base: LaunchConfig,
  args: Record<string, unknown>,
  opts?: {
    currency?: string
    offer?: { id: string; pageUrl?: string; pixelId?: string } | null
    defaultUrlTags?: string
    makeId?: () => string
  },
): LaunchConfig {
  const makeId = opts?.makeId ?? fallbackId
  let next: Record<string, unknown> = { ...base }

  const presetId = typeof args.preset === 'string' ? args.preset.trim() : ''
  if (presetId) {
    const preset = PRESETS.find((p) => p.id === presetId)
    if (preset) next = withPreset(normalizeLaunch(next), preset, opts?.currency || 'BRL')
  }

  if (args.config && typeof args.config === 'object') {
    const cfg = args.config as Record<string, unknown>
    next = { ...next, ...cfg }
    if (Array.isArray(cfg.ads)) next.ads = cfg.ads.map((a, i) => mapAd(a, i, makeId))
  }

  if (args.nome !== undefined) next.name = String(args.nome).trim().slice(0, 120)
  if (args.conta !== undefined) next.accountId = String(args.conta).trim()
  if (args.oferta !== undefined) next.offerId = String(args.oferta).trim()

  const structure = mapStructure(args.estrutura)
  if (structure) next.structure = structure
  const budgetLevel = mapBudgetLevel(args.nivel_orcamento)
  if (budgetLevel) next.budgetLevel = budgetLevel
  if (args.orcamento_diario !== undefined && Number.isFinite(Number(args.orcamento_diario))) {
    next.budgetCents = Math.round(Number(args.orcamento_diario) * 100)
  }
  const bid = mapBid(args.lance)
  if (bid) next.bid = bid
  if (args.custo_maximo !== undefined && Number.isFinite(Number(args.custo_maximo))) {
    next.costCapCents = Math.round(Number(args.custo_maximo) * 100)
  }
  if (args.inicio !== undefined) next.startAt = String(args.inicio).trim()
  if (args.pagina_id !== undefined) next.pageId = String(args.pagina_id).trim()
  if (args.instagram_id !== undefined) next.instagramId = String(args.instagram_id).trim()
  if (args.pixel_id !== undefined) next.pixelId = String(args.pixel_id).trim()
  if (args.evento !== undefined) next.event = String(args.evento).trim()
  if (args.link !== undefined) next.link = String(args.link).trim()
  if (args.link_exibido !== undefined) next.displayLink = String(args.link_exibido).trim()
  if (args.texto !== undefined) next.message = String(args.texto)
  if (args.titulo !== undefined) next.headline = String(args.titulo)
  if (args.descricao !== undefined) next.description = String(args.descricao)
  if (args.cta !== undefined) next.cta = String(args.cta).trim()
  if (args.url_tags !== undefined) next.urlTags = String(args.url_tags)
  if (args.mundo_todo !== undefined) next.worldwide = Boolean(args.mundo_todo)
  if (Array.isArray(args.paises)) next.countries = args.paises.map(String)
  if (Array.isArray(args.excluir_paises)) next.excluded = args.excluir_paises.map(String)
  if (Array.isArray(args.idiomas)) next.locales = args.idiomas.map(Number).filter(Number.isFinite)
  if (args.idade_min !== undefined) next.ageMin = Number(args.idade_min)
  if (args.idade_max !== undefined) next.ageMax = Number(args.idade_max)
  if (args.genero !== undefined) next.gender = Number(args.genero)
  if (args.advantage !== undefined) next.advantage = Boolean(args.advantage)
  if (Array.isArray(args.posicionamentos)) next.placements = args.posicionamentos.map(String)
  if (args.so_celular !== undefined) next.mobileOnly = Boolean(args.so_celular)
  if (Array.isArray(args.anuncios)) next.ads = args.anuncios.map((a, i) => mapAd(a, i, makeId))

  if (opts?.offer) {
    next.offerId = opts.offer.id
    if (!String(next.link || '').trim() && opts.offer.pageUrl) next.link = opts.offer.pageUrl
    if (!String(next.pixelId || '').trim() && opts.offer.pixelId) next.pixelId = opts.offer.pixelId
  }

  if (!String(next.urlTags || '').trim() && opts?.defaultUrlTags) {
    next.urlTags = opts.defaultUrlTags
  }

  return normalizeLaunch(next)
}
