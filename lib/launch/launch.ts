/* Regras puras de uma campanha montada no painel: valem na tela, no servidor e nos testes. */
import type { MetaAdsetTree, MetaCampaignTree } from '../meta/types'

/** Um cartao do carrossel: imagem ou video, com titulo proprio opcional. */
export type LaunchCard = { id: string; kind: 'image' | 'video'; hash?: string; videoId?: string; thumb?: string; headline?: string }

export type LaunchAd = {
  id: string; name: string; kind: 'image' | 'video' | 'carousel'
  hash?: string; videoId?: string
  /** Id do primeiro criativo do conjunto. Vazio = conjunto proprio. Vale para "um conjunto/campanha por criativo". */
  group?: string
  /** So no carrossel: de 2 a 10 cartoes, na ordem em que aparecem. */
  cards?: LaunchCard[]
  /** Miniatura em data URL, so para a tela. */
  thumb?: string
  /** Vazio = usa o texto geral. */
  message?: string; headline?: string
}

export type LaunchConfig = {
  name: string; accountId: string; offerId: string
  pageId: string; instagramId: string; pixelId: string; event: string
  structure: 'single' | 'adsets' | 'campaigns'
  budgetLevel: 'campaign' | 'adset'; budgetCents: number
  /** volume = maior volume; cap = custo maximo por resultado. */
  bid: 'volume' | 'cap'; costCapCents: number
  /** Horario local da operacao, AAAA-MM-DDTHH:MM. Vazio = assim que ativar. */
  startAt: string
  worldwide: boolean; countries: string[]; excluded: string[]; locales: number[]
  ageMin: number; ageMax: number; gender: 0 | 1 | 2; advantage: boolean
  placements: string[]; mobileOnly: boolean
  link: string; displayLink: string; message: string; headline: string; description: string; cta: string; urlTags: string
  /** Extras da Meta que o usuario LIGOU. O resto vai como OPT_OUT. */
  extras: string[]; multiAdvertiser: boolean
  ads: LaunchAd[]
  regional: { categories: string[]; identities: Record<string, string> } | null
}

export const PLACEMENTS: [key: string, label: string][] = [
  ['facebook:feed', 'Feed do Facebook'], ['facebook:story', 'Stories do Facebook'], ['facebook:facebook_reels', 'Reels do Facebook'],
  ['instagram:stream', 'Feed do Instagram'], ['instagram:story', 'Stories do Instagram'], ['instagram:reels', 'Reels do Instagram'],
  ['facebook:marketplace', 'Marketplace'], ['facebook:instream_video', 'Vídeo in-stream'], ['instagram:explore', 'Explorar do Instagram'],
  ['audience_network:classic', 'Audience Network'],
]

export const EVENTS: [string, string][] = [['PURCHASE', 'Compra'], ['INITIATED_CHECKOUT', 'Início de checkout'], ['ADD_TO_CART', 'Adição ao carrinho'], ['LEAD', 'Lead']]

export const CTAS: [string, string][] = [
  ['LEARN_MORE', 'Saiba mais'], ['SHOP_NOW', 'Comprar agora'], ['BUY_NOW', 'Comprar já'], ['ORDER_NOW', 'Pedir agora'],
  ['GET_OFFER', 'Obter oferta'], ['DOWNLOAD', 'Baixar'], ['SIGN_UP', 'Cadastre-se'],
]

type Extra = { key: string; label: string; for?: LaunchAd['kind'] }
export const EXTRAS: Extra[] = [
  { key: 'enhance_cta', label: 'Melhorar o botão' },
  { key: 'inline_comment', label: 'Mostrar comentários relevantes' },
  { key: 'text_optimizations', label: 'Trocar textos de lugar' },
  { key: 'text_translation', label: 'Traduzir o texto' },
  { key: 'site_extensions', label: 'Links extras do site' },
  { key: 'product_browsing', label: 'Mostrar produtos' },
  { key: 'image_touchups', label: 'Retocar a imagem', for: 'image' },
  { key: 'image_brightness_and_contrast', label: 'Ajustar brilho e contraste', for: 'image' },
  { key: 'image_animation', label: 'Animar a imagem', for: 'image' },
  { key: 'image_templates', label: 'Aplicar moldura e texto', for: 'image' },
  { key: 'image_uncrop', label: 'Expandir a imagem', for: 'image' },
  { key: 'video_auto_crop', label: 'Cortar o vídeo', for: 'video' },
  { key: 'video_filtering', label: 'Aplicar filtro no vídeo', for: 'video' },
  { key: 'video_uncrop', label: 'Expandir o vídeo', for: 'video' },
]

/** Texto efetivo de um anuncio: proprio quando ja editado, senao herda o padrao da campanha. */
export const adMessage = (c: LaunchConfig, ad?: LaunchAd) => (ad?.message !== undefined ? ad.message : c.message)
export const adHeadline = (c: LaunchConfig, ad?: LaunchAd) => (ad?.headline !== undefined ? ad.headline : c.headline)

export const emptyLaunch = (): LaunchConfig => ({
  name: '', accountId: '', offerId: '', pageId: '', instagramId: '', pixelId: '', event: 'PURCHASE',
  structure: 'single', budgetLevel: 'campaign', budgetCents: 2000, bid: 'volume', costCapCents: 0, startAt: '',
  worldwide: false, countries: ['BR'], excluded: [], locales: [], ageMin: 18, ageMax: 65, gender: 0, advantage: true,
  placements: PLACEMENTS.slice(0, 6).map(([k]) => k), mobileOnly: true,
  link: '', displayLink: '', message: '', headline: '', description: '', cta: 'LEARN_MORE', urlTags: '',
  extras: [], multiAdvertiser: false, ads: [], regional: null,
})

type Loose = Record<string, unknown>
const loose = (v: unknown): Loose => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Loose) : {})

/** Completa rascunhos antigos e descarta campos desconhecidos ou do tipo errado. */
export function normalizeLaunch(input: unknown): LaunchConfig {
  const raw = loose(input)
  const base = emptyLaunch()
  const slot = base as unknown as Loose
  for (const k of Object.keys(slot)) {
    const v = raw[k]
    if (v === undefined || v === null) continue
    if (k === 'regional') {
      const r = loose(v)
      base.regional = { categories: Array.isArray(r.categories) ? r.categories.map(String) : [], identities: r.identities && typeof r.identities === 'object' ? (r.identities as Record<string, string>) : {} } as LaunchConfig['regional']
    } else if (Array.isArray(slot[k]) ? Array.isArray(v) : typeof v === typeof slot[k]) slot[k] = v
  }
  // Enums e listas tipadas: valor fora do esperado volta ao padrao (um item nao-texto derrubava targetingOf).
  const oneOf = <T,>(v: unknown, list: readonly T[], fallback: T): T => (list.includes(v as T) ? (v as T) : fallback)
  base.structure = oneOf(base.structure, ['single', 'adsets', 'campaigns'] as const, 'single')
  base.budgetLevel = oneOf(base.budgetLevel, ['campaign', 'adset'] as const, 'campaign')
  base.bid = oneOf(base.bid, ['volume', 'cap'] as const, 'volume')
  base.gender = oneOf(base.gender, [0, 1, 2] as const, 0)
  for (const k of ['countries', 'excluded', 'placements', 'extras']) slot[k] = (slot[k] as unknown[]).filter((x) => typeof x === 'string')
  base.locales = (base.locales as unknown[]).filter((x): x is number => typeof x === 'number' && Number.isFinite(x))
  if (base.startAt && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(base.startAt)) base.startAt = ''
  const thumbOf = (t: unknown) => (typeof t === 'string' && t.startsWith('data:image/') && t.length < 60000 ? t : undefined)
  const media = (input: unknown) => {
    const a = loose(input)
    return {
      id: String(a.id), kind: a.kind === 'video' ? 'video' as const : 'image' as const,
      hash: a.hash ? String(a.hash) : undefined, videoId: a.videoId ? String(a.videoId) : undefined, thumb: thumbOf(a.thumb),
      headline: typeof a.headline === 'string' ? a.headline : undefined,
    }
  }
  const isObj = (x: unknown): x is Loose => !!x && typeof x === 'object'
  base.ads = (base.ads as unknown[]).slice(0, 50).filter(isObj).map((a) => ({
    ...media(a), name: String(a.name || '').slice(0, 100),
    ...(a.kind === 'carousel' ? { kind: 'carousel' as const, cards: (Array.isArray(a.cards) ? a.cards : []).slice(0, 10).filter(isObj).map(media) } : {}),
    message: typeof a.message === 'string' ? a.message : undefined, group: a.group ? String(a.group) : undefined,
  }))
  return base
}

const uploaded = (m: { kind: string; hash?: string; videoId?: string }) => (m.kind === 'video' ? !!m.videoId : !!m.hash)

/** Videos que precisam de capa da Meta antes de virar anuncio: o proprio anuncio ou cartoes do carrossel. */
export const videosOf = (ad: LaunchAd): { id: string; videoId: string }[] =>
  ad.kind === 'carousel' ? ad.cards!.filter((x) => x.kind === 'video').map((x) => ({ id: x.id, videoId: x.videoId! })) : ad.kind === 'video' ? [{ id: ad.id, videoId: ad.videoId! }] : []

const isUrl = (v: string) => { try { return new URL(v).protocol === 'https:' } catch { return false } }

export const STEPS = [
  { id: 'campanha', label: 'Campanha' }, { id: 'conjunto', label: 'Conjunto de anúncios' }, { id: 'anuncio', label: 'Anúncio' }, { id: 'revisao', label: 'Revisão' },
] as const
export type StepId = (typeof STEPS)[number]['id']

/** O que falta para enviar, com a etapa onde se resolve. `minBudget` em centavos da moeda da conta. */
export function launchIssues(c: LaunchConfig, minBudget = 0): { step: StepId; text: string }[] {
  const out: { step: StepId; text: string }[] = []
  let step: StepId = 'campanha'
  const need = (ok: unknown, text: string) => { if (!ok) out.push({ step, text }) }
  need(c.accountId, 'Escolha a conta de anúncio.')
  need(c.name.trim(), 'Dê um nome para a campanha.')
  need(Number.isInteger(c.budgetCents) && c.budgetCents > 0 && c.budgetCents >= minBudget, minBudget ? `O orçamento mínimo desta conta é ${(minBudget / 100).toFixed(2).replace('.', ',')} por dia.` : 'Defina o orçamento diário.')
  need(c.bid !== 'cap' || c.costCapCents > 0, 'Defina o custo máximo por resultado.')
  step = 'conjunto'
  need(/^\d+$/.test(c.pixelId), 'Escolha o pixel.')
  need(c.worldwide || c.countries.length, 'Escolha pelo menos um país.')
  need(c.ageMin >= 18 && c.ageMax <= 65 && c.ageMin <= c.ageMax, 'A idade precisa ficar entre 18 e 65, com a mínima menor que a máxima.')
  need(c.placements.length, 'Escolha pelo menos um posicionamento.')
  step = 'anuncio'
  need(/^\d+$/.test(c.pageId), 'Escolha a página do Facebook.')
  need(isUrl(c.link), 'O link da página precisa ser completo e começar com https://')
  need(c.ads.length, 'Adicione pelo menos uma imagem ou vídeo.')
  need(c.ads.every((a) => a.name.trim()), 'Todo anúncio precisa de um nome.')
  need(c.ads.every((a) => a.kind !== 'carousel' || (a.cards!.length >= 2 && a.cards!.length <= 10)), 'Todo carrossel precisa de 2 a 10 cartões.')
  need(c.ads.every((a) => (a.kind === 'carousel' ? a.cards! : [a]).every(uploaded)), 'Há arquivo que não terminou de subir. Remova e adicione de novo.')
  need(new Set(c.ads.map((a) => a.name.trim())).size === c.ads.length, 'Há dois anúncios com o mesmo nome.')
  if (!c.ads.length) {
    need(c.message.trim(), 'Escreva o texto principal.')
  } else {
    const withoutText = c.ads.filter((a) => !adMessage(c, a).trim())
    if (withoutText.length === c.ads.length) out.push({ step, text: 'Escreva o texto principal.' })
    else if (withoutText.length === 1) out.push({ step, text: `Escreva o texto principal de ${withoutText[0].name}.` })
    else if (withoutText.length > 1) out.push({ step, text: `Falta texto principal em: ${withoutText.map((a) => a.name).join(', ')}.` })
  }
  return out
}
export const launchProblems = (c: LaunchConfig, minBudget = 0) => launchIssues(c, minBudget).map((i) => i.text)

/* Formatos tirados do historico de campanhas do usuario (dez/2026). Pagina, pixel e textos nao fazem parte. */
export type Preset = { id: string; name: string; text: string; budget: Record<string, number>; cap?: Record<string, number>; config: Partial<LaunchConfig> }
const SPANISH = [7, 23]
const NO_VERIFICATION = ['BR', 'IN', 'MY', 'SG', 'TH', 'TW', 'VE']
const STANDARD = { ageMin: 18, ageMax: 65, gender: 0 as const, advantage: true, placements: PLACEMENTS.slice(0, 6).map(([k]) => k), mobileOnly: true, event: 'PURCHASE', bid: 'volume' as const, costCapCents: 0 }
const WORLD = { ...STANDARD, worldwide: true, countries: [], excluded: NO_VERIFICATION, locales: SPANISH }
const BRAZIL = { ...STANDARD, worldwide: false, countries: ['BR'], excluded: [], locales: [] }
export const PRESETS: Preset[] = [
  { id: 'es-mundo', name: 'Espanhol, mundo todo', text: 'Seu formato mais usado: uma campanha CBO por criativo.', budget: { BRL: 1500, USD: 280 }, config: { ...WORLD, structure: 'campaigns', budgetLevel: 'campaign' } },
  { id: 'es-latam', name: 'Espanhol, América Latina', text: 'Só Argentina, Chile, Colômbia, Costa Rica, México, Peru e Paraguai.', budget: { BRL: 1500, USD: 280 }, config: { ...WORLD, worldwide: false, countries: ['AR', 'CL', 'CO', 'CR', 'MX', 'PE', 'PY'], excluded: [], structure: 'campaigns', budgetLevel: 'campaign' } },
  { id: 'br-cbo', name: 'Brasil, CBO', text: 'Uma campanha CBO por criativo, entregando só no Brasil.', budget: { BRL: 1500, USD: 280 }, config: { ...BRAZIL, structure: 'campaigns', budgetLevel: 'campaign' } },
  { id: 'br-abo', name: 'Brasil, teste ABO', text: 'Uma campanha com um conjunto por criativo, cada um com o próprio orçamento.', budget: { BRL: 1500, USD: 280 }, config: { ...BRAZIL, structure: 'adsets', budgetLevel: 'adset' } },
  { id: 'br-1-1-x', name: 'Brasil, 1-1-X', text: '1 campanha, 1 conjunto com vários anúncios (CBO ou ABO).', budget: { BRL: 1500, USD: 280 }, config: { ...BRAZIL, structure: 'single', budgetLevel: 'campaign' } },
  { id: 'es-escala', name: 'Pré-escala em espanhol', text: '1-1-X: os criativos que venderam, juntos no mesmo conjunto, com orçamento dobrado.', budget: { BRL: 3000, USD: 560 }, config: { ...WORLD, structure: 'single', budgetLevel: 'campaign' } },
  { id: 'es-cap', name: 'Custo máximo em espanhol', text: 'Mesmo conjunto, com limite de custo por compra. Confira o valor para a sua oferta.', budget: { BRL: 3000, USD: 560 }, cap: { BRL: 1800 }, config: { ...WORLD, structure: 'single', budgetLevel: 'campaign', bid: 'cap' } },
]

export function presetConfig(p: Preset, currency: string): Partial<LaunchConfig> {
  return { ...p.config, ...(p.budget[currency] ? { budgetCents: p.budget[currency] } : {}), ...(p.config.bid === 'cap' ? { costCapCents: p.cap?.[currency] ?? 0 } : {}) }
}

/** Junta um modelo ao que veio da ultima campanha. Verificacao regional so serve para a mesma area de entrega. */
export const withPreset = (c: LaunchConfig, p: Preset, currency: string): LaunchConfig => {
  const next = { ...c, ...presetConfig(p, currency) }
  return { ...next, regional: next.worldwide && c.worldwide ? c.regional : null }
}

export type Plan = { key: string; name: string; adsets: { key: string; name: string; ads: { key: string; name: string; ad: LaunchAd }[] }[] }[]

/** Arvore do que sera criado. A chave identifica cada item ao continuar um envio interrompido. */
export function launchPlan(c: LaunchConfig): Plan {
  const name = c.name.trim()
  const full = (a: LaunchAd) => `${name}-${a.name.trim()}`
  const leaf = (a: LaunchAd) => ({ key: `ad:${a.id}`, name: full(a), ad: a })
  // Criativos com o mesmo `group` dividem o conjunto; o nome vem do primeiro deles.
  const groups = new Map<string, LaunchAd[]>()
  for (const a of c.ads) { const g = a.group || a.id; groups.set(g, [...(groups.get(g) ?? []), a]) }
  const sets = Array.from(groups).map(([g, list]) => ({ key: `s:${g}`, name: full(list[0]), ads: list.map(leaf) }))
  if (c.structure === 'campaigns') return sets.map((s) => ({ key: `c:${s.key.slice(2)}`, name: s.name, adsets: [s] }))
  if (c.structure === 'adsets') return [{ key: 'c', name, adsets: sets }]
  return [{ key: 'c', name, adsets: [{ key: 's', name, ads: c.ads.map(leaf) }] }]
}

/** Quanto a estrutura inteira pode gastar por dia. */
export function dailyTotal(c: LaunchConfig) {
  const plan = launchPlan(c)
  return c.budgetCents * (c.budgetLevel === 'campaign' ? plan.length : plan.reduce((n, p) => n + p.adsets.length, 0))
}

const bidStrategy = (c: LaunchConfig) => (c.bid === 'cap' ? 'COST_CAP' : 'LOWEST_COST_WITHOUT_CAP')

export const campaignBody = (c: LaunchConfig, name: string) => ({
  name, objective: 'OUTCOME_SALES', buying_type: 'AUCTION', status: 'PAUSED', special_ad_categories: [],
  ...(c.budgetLevel === 'campaign'
    ? { daily_budget: c.budgetCents, bid_strategy: bidStrategy(c) }
    : { is_adset_budget_sharing_enabled: false }),
})

export function targetingOf(c: LaunchConfig) {
  const positions: Record<string, string[]> = {}
  for (const p of c.placements) {
    const [platform, position] = p.split(':')
    ;(positions[platform] ??= []).push(position)
  }
  return {
    geo_locations: { ...(c.worldwide ? { country_groups: ['worldwide'] } : { countries: c.countries }), location_types: ['home', 'recent'] },
    ...(c.excluded.length ? { excluded_geo_locations: { countries: c.excluded, location_types: ['home', 'recent'] } } : {}),
    ...(c.locales.length ? { locales: c.locales } : {}),
    ...(c.gender ? { genders: [c.gender] } : {}),
    // Com o publico Advantage+ a idade e sugestao; o limite rigido so aceita 18-65.
    ...(c.advantage ? { age_min: 18, age_max: 65, age_range: [c.ageMin, c.ageMax] } : { age_min: c.ageMin, age_max: c.ageMax }),
    targeting_automation: { advantage_audience: c.advantage ? 1 : 0 },
    publisher_platforms: Object.keys(positions),
    ...Object.fromEntries(Object.entries(positions).map(([platform, list]) => [`${platform}_positions`, list])),
    ...(c.mobileOnly ? { device_platforms: ['mobile'] } : {}),
  }
}

export const adsetBody = (c: LaunchConfig, name: string, campaignId: string, startTime?: string) => ({
  name, campaign_id: campaignId, status: 'ACTIVE', billing_event: 'IMPRESSIONS', optimization_goal: 'OFFSITE_CONVERSIONS', destination_type: 'WEBSITE',
  promoted_object: { pixel_id: c.pixelId, custom_event_type: c.event },
  attribution_spec: [{ event_type: 'CLICK_THROUGH', window_days: 7 }, { event_type: 'VIEW_THROUGH', window_days: 1 }, { event_type: 'ENGAGED_VIDEO_VIEW', window_days: 1 }],
  targeting: targetingOf(c),
  ...(c.budgetLevel === 'adset' ? { daily_budget: c.budgetCents, bid_strategy: bidStrategy(c) } : {}),
  ...(c.bid === 'cap' ? { bid_amount: c.costCapCents } : {}),
  ...(startTime ? { start_time: startTime } : {}),
  ...(c.regional?.categories.length ? { regional_regulated_categories: c.regional.categories } : {}),
  ...(c.regional && Object.keys(c.regional.identities).length ? { regional_regulation_identities: c.regional.identities } : {}),
})

/** `covers`: capa de cada video, pelo id do anuncio ou do cartao. */
export function creativeBody(c: LaunchConfig, ad: LaunchAd, covers: Record<string, string> = {}) {
  const message = adMessage(c, ad).trim()
  const headline = adHeadline(c, ad).trim()
  const description = c.description.trim()
  const caption = c.displayLink.trim()
  const call_to_action = { type: c.cta, value: { link: c.link, ...(caption && ad.kind === 'video' ? { link_caption: caption } : {}) } }
  return {
    object_story_spec: {
      page_id: c.pageId,
      ...(c.instagramId ? { instagram_user_id: c.instagramId } : {}),
      ...(ad.kind === 'carousel'
        ? { link_data: {
            link: c.link, message, ...(caption ? { caption } : {}), multi_share_optimized: false, multi_share_end_card: false,
            child_attachments: ad.cards!.map((card) => {
              const cardHeadline = card.headline?.trim() || headline
              return {
                link: c.link, ...(cardHeadline ? { name: cardHeadline } : {}), ...(description ? { description } : {}),
                ...(card.kind === 'video' ? { video_id: card.videoId, picture: covers[card.id] } : { image_hash: card.hash }),
                call_to_action: { type: c.cta, value: { link: c.link } },
              }
            }),
            call_to_action,
          } }
        : ad.kind === 'video'
        ? { video_data: { video_id: ad.videoId, image_url: covers[ad.id], message, ...(headline ? { title: headline } : {}), ...(description ? { link_description: description } : {}), call_to_action } }
        : { link_data: { link: c.link, image_hash: ad.hash, message, ...(headline ? { name: headline } : {}), ...(description ? { description } : {}), ...(caption ? { caption } : {}), call_to_action } }),
    },
    ...(c.urlTags ? { url_tags: c.urlTags } : {}),
    degrees_of_freedom_spec: {
      creative_features_spec: Object.fromEntries(EXTRAS.filter((e) => !e.for || e.for === ad.kind).map((e) => [e.key, { enroll_status: c.extras.includes(e.key) ? 'OPT_IN' : 'OPT_OUT' }])),
    },
    contextual_multi_ads: { enroll_status: c.multiAdvertiser ? 'OPT_IN' : 'OPT_OUT' },
  }
}

/** Horarios de virada de dia mais usados: hoje 23:59 e amanha de 00:00 a 04:59. Ja passados ficam de fora. */
export function startChoices(now = new Date()): [value: string, label: string][] {
  const pad = (n: number) => String(n).padStart(2, '0')
  const day = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
  // Depois da meia-noite, "amanha" ja e hoje: as opcoes seguem sendo a proxima madrugada.
  const base = new Date(now); if (now.getHours() < 5) base.setDate(base.getDate() - 1)
  const next = new Date(base); next.setDate(next.getDate() + 1)
  const out: [string, string][] = [[`${day(base)}T23:59`, `${now.getHours() < 5 ? 'Ontem' : 'Hoje'} 23:59`]]
  for (let h = 0; h <= 4; h++) for (const m of [0, 59]) out.push([`${day(next)}T${pad(h)}:${pad(m)}`, `${now.getHours() < 5 ? 'Hoje' : 'Amanhã'} ${pad(h)}:${pad(m)}`])
  return out.filter(([v]) => new Date(v).getTime() > now.getTime())
}

/** "2026-12-17T00:05" no fuso da operacao -> ISO com deslocamento. */
export function startTimeOf(local: string, tzOffset: number) {
  if (!local) return undefined
  const sign = tzOffset < 0 ? '-' : '+'
  return `${local}:00${sign}${String(Math.abs(tzOffset)).padStart(2, '0')}:00`
}

/** Le a configuracao de um conjunto que ja existe na Meta, para preencher a tela. */
export function launchFromAdset(campaign: Pick<MetaCampaignTree, 'daily_budget' | 'bid_strategy'>, adset: MetaAdsetTree): Partial<LaunchConfig> {
  const t = adset.targeting || {}
  const positions = t as Record<string, unknown>
  const ad = adset.ads?.data?.[0]
  const story = ad?.creative?.object_story_spec || {}
  const known = new Set(PLACEMENTS.map(([k]) => k))
  const placements = (t.publisher_platforms || []).flatMap((p: string) => ((positions[`${p}_positions`] as string[] | undefined) || []).map((x: string) => `${p}:${x}`)).filter((k: string) => known.has(k))
  const [ageMin, ageMax] = t.age_range?.length === 2 ? t.age_range : [t.age_min ?? 18, t.age_max ?? 65]
  const budget = Number(campaign.daily_budget || adset.daily_budget || 0)
  const groups: string[] = t.geo_locations?.country_groups || []
  const identities = adset.regional_regulation_identities || {}
  return {
    pageId: story.page_id ? String(story.page_id) : '', instagramId: story.instagram_user_id ? String(story.instagram_user_id) : '',
    pixelId: String(adset.promoted_object?.pixel_id || ''), event: adset.promoted_object?.custom_event_type || 'PURCHASE',
    budgetLevel: campaign.daily_budget ? 'campaign' : 'adset', ...(budget ? { budgetCents: budget } : {}),
    ...((campaign.bid_strategy || adset.bid_strategy) === 'COST_CAP' ? { bid: 'cap' as const, costCapCents: Number(adset.bid_amount) || 0 } : { bid: 'volume' as const, costCapCents: 0 }),
    worldwide: groups.includes('worldwide'), countries: t.geo_locations?.countries || [], excluded: t.excluded_geo_locations?.countries || [],
    locales: t.locales || [], ageMin, ageMax, gender: t.genders?.length === 1 ? t.genders[0] : 0,
    advantage: Number(t.targeting_automation?.advantage_audience) === 1,
    ...(placements.length ? { placements } : {}), mobileOnly: t.device_platforms?.length === 1 && t.device_platforms[0] === 'mobile',
    ...(ad?.creative?.url_tags ? { urlTags: String(ad.creative.url_tags) } : {}),
    regional: adset.regional_regulated_categories?.length ? { categories: adset.regional_regulated_categories, identities } : null,
  }
}

/** Remove sufixos de copia anteriores (" (cópia)", " (cópia 2)", " #2") ao duplicar de novo. */
export function stripCopySuffix(name: string): string {
  return String(name || '').trim().replace(/(?:\s+\(c[oó]pia(?:\s+\d+)?\)|\s+#\d+)+$/i, '').trim()
}

/** Calcula nomes livres para 1 a 10 copias de um rascunho. */
export function previewDuplicateNames(baseName: string, count: number, existingNames?: Iterable<string>): string[] {
  const n = Math.min(Math.max(Math.trunc(Number(count) || 1), 1), 10)
  const clean = stripCopySuffix(baseName).trim() || 'Sem nome'
  const used = new Set(Array.from(existingNames ?? [], (s) => String(s).trim().toLowerCase()))
  const clip = (v: string) => v.slice(0, 120)
  if (n === 1) {
    const first = clip(`${clean} (cópia)`)
    if (!used.has(first.toLowerCase())) return [first]
  }
  const out: string[] = []
  let idx = 2
  while (out.length < n) {
    const suffix = ` #${idx++}`
    const candidate = `${clean.slice(0, 120 - suffix.length).trimEnd()}${suffix}`
    const key = candidate.toLowerCase()
    if (used.has(key)) continue
    used.add(key)
    out.push(candidate)
  }
  return out
}

export type LaunchPageOption = {
  id: string
  name: string
  instagramId: string
  used: boolean
  personal?: boolean
  saved?: boolean
}

export type SavedLaunchPage = { id: string; name: string }

/** Limpa lista de paginas salvas manualmente (somente ID numerico valido + nome). */
export function cleanSavedLaunchPages(raw: unknown): SavedLaunchPage[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: SavedLaunchPage[] = []
  for (const item of raw) {
    const id = extractFacebookPageId(String(loose(item).id ?? ''))
    const name = String(loose(item).name ?? '').trim().slice(0, 120)
    if (!id || !name || seen.has(id)) continue
    seen.add(id)
    out.push({ id, name })
    if (out.length >= 100) break
  }
  return out
}

/** Adiciona ou atualiza uma pagina salva manualmente no topo da lista. */
export function upsertSavedLaunchPage(list: SavedLaunchPage[], input: { id: string; name: string }): { pages: SavedLaunchPage[]; page: SavedLaunchPage } {
  const id = extractFacebookPageId(input.id)
  if (!id) throw new Error('Informe um ID numérico ou link válido de página do Facebook.')
  const name = String(input.name ?? '').trim().slice(0, 120)
  if (!name) throw new Error('Dê um nome para identificar esta página.')
  const page: SavedLaunchPage = { id, name }
  const pages = [page, ...list.filter((p) => p.id !== id)].slice(0, 100)
  return { pages, page }
}

/** Remove uma pagina salva manualmente pelo ID. */
export function removeSavedLaunchPage(list: SavedLaunchPage[], id: string): SavedLaunchPage[] {
  const target = extractFacebookPageId(id) || String(id || '').trim()
  return list.filter((p) => p.id !== target)
}

/** Junta paginas usadas recentemente com todas as fontes de nomes da Meta e salvas manualmente, sem duplicar. */
export function mergeLaunchPages(input: {
  recent: { name: string; config: Partial<LaunchConfig> }[]
  promotePages?: { id: string; name?: string }[]
  businessPages?: { id: string; name?: string }[]
  accountPages?: { id: string; name?: string }[]
  assignedPages?: { id: string; name?: string }[]
  savedPages?: { id: string; name?: string }[]
  creativePages?: { id: string; instagramId?: string }[]
  directPages?: { id: string; name?: string }[]
}): LaunchPageOption[] {
  const names = new Map<string, string>()
  const add = (list?: { id: string; name?: string }[]) => {
    for (const p of list ?? []) {
      const id = String(p?.id || '').trim()
      const name = String(p?.name || '').trim()
      if (id && name && !names.has(id)) names.set(id, name)
    }
  }
  add(input.savedPages)
  add(input.promotePages)
  add(input.accountPages)
  add(input.assignedPages)
  add(input.businessPages)
  add(input.directPages)

  const instagram = new Map<string, string>()
  const usedIn = new Map<string, string>()
  const used: string[] = []
  for (const r of input.recent) {
    const id = String(r.config.pageId || '').trim()
    if (!id) continue
    if (!used.includes(id)) used.push(id)
    if (r.config.instagramId && !instagram.has(id)) instagram.set(id, String(r.config.instagramId))
    if (r.name && !usedIn.has(id)) usedIn.set(id, r.name)
  }

  const creativeIds: string[] = []
  for (const cp of input.creativePages ?? []) {
    const id = String(cp?.id || '').trim()
    if (!id) continue
    if (!creativeIds.includes(id)) creativeIds.push(id)
    if (cp.instagramId && !instagram.has(id)) instagram.set(id, String(cp.instagramId))
  }

  const savedIds = (input.savedPages ?? []).map((p) => String(p?.id || '').trim()).filter(Boolean)
  const accountIds = (input.accountPages ?? []).map((p) => String(p?.id || '').trim()).filter(Boolean)
  const promoteIds = (input.promotePages ?? []).map((p) => String(p?.id || '').trim()).filter(Boolean)
  const businessIds = new Set((input.businessPages ?? []).map((p) => String(p?.id || '').trim()).filter(Boolean))
  const savedSet = new Set(savedIds)
  const accountSet = new Set(accountIds)
  const usedSet = new Set(used)

  const ordered = [...new Set([...used, ...savedIds, ...accountIds, ...promoteIds, ...creativeIds, ...names.keys()])]
  return ordered.map((id) => ({
    id,
    name: names.get(id) ?? (usedIn.has(id) ? `Sem nome (${id} · usada em ${usedIn.get(id)})` : `Página ${id}`),
    instagramId: instagram.get(id) ?? '',
    used: usedSet.has(id),
    personal: accountSet.has(id) && !businessIds.has(id),
    saved: savedSet.has(id),
  }))
}

/** Calcula o proximo nome livre para uma campanha duplicada (ex.: CT2 -> CT3, PILATES -> PILATES-2). */
export function nextCampaignLeadName(leadName: string, usedNames: Set<string>): string {
  const clean = String(leadName || '').trim() || 'CT1'
  const used = new Set(Array.from(usedNames, (s) => String(s).trim().toLowerCase()))
  const m = /^(.*?)(\d+)$/.exec(clean)
  if (m) {
    const prefix = m[1]
    let n = Number(m[2]) + 1
    while (used.has(`${prefix}${n}`.toLowerCase())) n++
    return `${prefix}${n}`.slice(0, 100)
  }
  let n = 2
  while (used.has(`${clean}-${n}`.toLowerCase())) n++
  return `${clean.slice(0, 100 - String(n).length - 1)}-${n}`
}

/** Duplica uma campanha inteira (com todos os anuncios do conjunto) usando a proxima nomenclatura livre. */
export function duplicateCampaignInConfig(
  c: LaunchConfig,
  campaignKey: string,
  makeId?: () => string,
): { config: LaunchConfig; leadId: string } {
  const idGen = makeId ?? (() => Math.random().toString(36).slice(2, 10))
  const cloneCards = (cards?: LaunchCard[]) => cards?.map((card) => ({ ...card, id: idGen() }))

  let baseAds: LaunchAd[]
  let groupAds: LaunchAd[]
  let nextStructure = c.structure

  if (c.structure === 'campaigns') {
    const group = campaignKey.slice(2)
    baseAds = c.ads
    groupAds = c.ads.filter((a) => (a.group || a.id) === group)
  } else if (c.structure === 'single') {
    if (!c.ads.length) return { config: c, leadId: '' }
    const firstId = c.ads[0].id
    baseAds = c.ads.map((a, i) => ({ ...a, group: i === 0 ? undefined : firstId }))
    groupAds = baseAds
    nextStructure = 'campaigns'
  } else {
    return { config: c, leadId: '' }
  }

  if (!groupAds.length || baseAds.length >= 50) return { config: c, leadId: '' }

  const used = new Set(baseAds.map((a) => a.name.trim().toLowerCase()))
  const lead = groupAds[0]
  const newLeadId = idGen()
  const newLeadName = nextCampaignLeadName(lead.name, used)
  used.add(newLeadName.toLowerCase())

  const clones: LaunchAd[] = [
    { ...lead, id: newLeadId, name: newLeadName, group: undefined, ...(lead.cards ? { cards: cloneCards(lead.cards) } : {}) },
  ]
  for (const extra of groupAds.slice(1)) {
    let nextName = ''
    if (extra.name.startsWith(`${lead.name}-`)) {
      const candidate = `${newLeadName}-${extra.name.slice(lead.name.length + 1)}`.slice(0, 100)
      if (!used.has(candidate.toLowerCase())) nextName = candidate
    }
    if (!nextName) {
      let k = 1
      while (used.has(`${newLeadName}-${k}`.toLowerCase())) k++
      nextName = `${newLeadName}-${k}`.slice(0, 100)
    }
    used.add(nextName.toLowerCase())
    clones.push({ ...extra, id: idGen(), name: nextName, group: newLeadId, ...(extra.cards ? { cards: cloneCards(extra.cards) } : {}) })
  }

  const groupId = lead.group || lead.id
  const insertAt = baseAds.reduce((last, a, i) => ((a.group || a.id) === groupId ? i : last), -1) + 1
  const nextAds = [...baseAds.slice(0, insertAt), ...clones, ...baseAds.slice(insertAt)].slice(0, 50)
  return { config: { ...c, structure: nextStructure, ads: nextAds }, leadId: newLeadId }
}

/** Remove todos os anuncios de uma campanha da arvore. */
export function removeCampaignInConfig(c: LaunchConfig, campaignKey: string): LaunchConfig {
  if (c.structure === 'campaigns') {
    const group = campaignKey.slice(2)
    return { ...c, ads: c.ads.filter((a) => (a.group || a.id) !== group) }
  }
  return { ...c, ads: [] }
}

/** Remove um anuncio e, se ele for o principal do grupo, promove o proximo irmao. */
export function removeAdInConfig(c: LaunchConfig, adId: string): LaunchConfig {
  const remaining = c.ads.filter((a) => a.id !== adId)
  const siblings = remaining.filter((a) => a.group === adId)
  if (!siblings.length) return { ...c, ads: remaining }
  const promotedId = siblings[0].id
  return {
    ...c,
    ads: remaining.map((a) => {
      if (a.id === promotedId) return { ...a, group: undefined }
      if (a.group === adId) return { ...a, group: promotedId }
      return a
    }),
  }
}

/** Extrai um ID numerico de pagina a partir de numero puro ou URL do Facebook. */
export function extractFacebookPageId(raw: string): string | null {
  const value = String(raw || '').trim()
  if (!value) return null
  if (/^\d{5,25}$/.test(value)) return value
  if (!/(?:facebook|fb)\.com/i.test(value)) return null
  const normalized = /^https?:\/\//i.test(value) ? value : `https://${value}`
  try {
    const u = new URL(normalized)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
    const qId = u.searchParams.get('id')
    if (qId && /^\d{5,25}$/.test(qId)) return qId
    const seg = u.pathname.split('/').filter(Boolean).pop() || ''
    if (/^\d{5,25}$/.test(seg)) return seg
    const tail = /-(\d{5,25})$/.exec(seg)
    return tail ? tail[1] : null
  } catch {
    return null
  }
}

const foldText = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/** Filtra paginas por nome (sem acento), trecho do ID ou link do Facebook colado. */
export function filterLaunchPages(pages: LaunchPageOption[], query: string): LaunchPageOption[] {
  const q = String(query || '').trim()
  if (!q) return pages
  const normQ = foldText(q)
  const pastedId = extractFacebookPageId(q)
  return pages.filter((p) => foldText(p.name).includes(normQ) || p.id.includes(normQ) || (pastedId != null && p.id === pastedId))
}
