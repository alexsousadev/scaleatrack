import { unseal } from '../auth/secret-box'
import type { MetaAdAccountInfo, MetaAdImage, MetaAdVideo, MetaBusinessWithPages, MetaCampaignTree, MetaCreativeRef, MetaMe, MetaNamed, MetaPaging, MetaVideoInfo } from '../meta/types'
import { typedRows, type DbRow } from '../db/query'
import { errMessage } from '../errors'
import { db, initDb } from '../db'
import {
  adsetBody, campaignBody, cleanSavedLaunchPages, creativeBody, launchFromAdset, launchPlan, launchProblems, mergeLaunchPages, normalizeLaunch, removeSavedLaunchPage, startTimeOf, upsertSavedLaunchPage, videosOf, EXTRAS,
  type LaunchConfig,
  type SavedLaunchPage,
} from './launch'
import { GRAPH, graph, graphAll } from '../meta/meta'
import { MetaApiError, VIDEO_GRAPH, metaRequest } from '../meta/client'
import { budgetRoom } from '../rules/budget-cap'

type Result = { ids: Record<string, string>; warnings: string[]; active?: boolean; error?: string }

/** Erro que a pessoa consegue resolver; a tela mostra `help` junto. */
export class LaunchError extends Error {
  constructor(message: string, public help?: string) { super(message) }
}

const DEV_MODE = 1885183

/**
 * POST na Meta. Nunca repete sozinho: se a resposta se perder, o item pode ter sido criado
 * e uma segunda tentativa duplicaria.
 */
async function post<T = unknown>(path: string, token: string, body: Record<string, unknown> | FormData, base = GRAPH): Promise<T> {
  let payload: URLSearchParams | FormData
  if (body instanceof FormData) payload = body
  else {
    payload = new URLSearchParams()
    for (const [k, v] of Object.entries(body)) if (v !== undefined) payload.set(k, typeof v === 'object' ? JSON.stringify(v) : String(v))
  }
  payload.set('access_token', token)
  try {
    return await metaRequest<T>(`${base}/${path}`, { method: 'POST', body: payload })
  } catch (err) {
    if (!(err instanceof MetaApiError) || err.network) {
      throw new LaunchError('A Meta não respondeu a tempo.', 'O último item pode ter sido criado mesmo assim. Confira no Gerenciador de Anúncios antes de continuar, para não duplicar.')
    }
    throw metaFailure(err)
  }
}

function metaFailure(e: MetaApiError) {
  if (e.subcode === DEV_MODE) {
    return new LaunchError(
      'O aplicativo da Meta ligado a este painel está em modo de desenvolvimento, e a Meta não deixa criar anúncios assim.',
      'Em developers.facebook.com, abra o aplicativo, preencha a URL da política de privacidade em Configurações > Básico e mude o modo do aplicativo para Ativo. Depois clique em publicar de novo.',
    )
  }
  if (e.code === 190) return new LaunchError('O token da Meta venceu ou foi trocado.', 'Conecte a conta de novo em Integrações.')
  if ([10, 200, 294].includes(e.code as number)) return new LaunchError(`A Meta negou a permissão: ${e.userMessage || e.message}`, 'O token precisa de ads_management e de acesso à conta, à página e ao pixel.')
  return new LaunchError([e.userTitle, e.userMessage].filter(Boolean).join(': ') || `Meta: ${e.message}`)
}

export async function launchAccount(dashboardId: string, accountId: string) {
  await initDb()
  const r = await db.execute({
    sql: `SELECT a.account_id, a.name, a.currency, a.access_token, d.tz_offset FROM ad_accounts a JOIN dashboards d ON d.id = a.dashboard_id
          WHERE a.dashboard_id = ? AND a.account_id = ? AND a.platform = 'meta'`,
    args: [dashboardId, accountId],
  })
  const a: DbRow | undefined = r.rows[0]
  if (!a?.access_token) throw new LaunchError('Conta de anúncio não encontrada nesta operação.')
  return { id: String(a.account_id), name: String(a.name), currency: String(a.currency), token: unseal(a.access_token), tzOffset: Number(a.tz_offset ?? -3) }
}

const CREATIVE = 'creative{object_story_spec,url_tags}'

const savedPagesKey = (dashboardId: string) => `launch_pages:${dashboardId}`

export async function getSavedLaunchPages(dashboardId: string): Promise<SavedLaunchPage[]> {
  if (!dashboardId) return []
  await initDb()
  const row = typedRows<DbRow>(await db.execute({ sql: `SELECT value FROM settings WHERE key = ?`, args: [savedPagesKey(dashboardId)] }))[0]
  try {
    return cleanSavedLaunchPages(JSON.parse(String(row?.value || '[]')))
  } catch {
    return []
  }
}

export async function saveLaunchPage(dashboardId: string, input: { id: string; name: string }): Promise<{ page: SavedLaunchPage; pages: SavedLaunchPage[] }> {
  if (!dashboardId) throw new LaunchError('Operação ausente.')
  const current = await getSavedLaunchPages(dashboardId)
  let updated: { pages: SavedLaunchPage[]; page: SavedLaunchPage }
  try {
    updated = upsertSavedLaunchPage(current, input)
  } catch (e) {
    throw new LaunchError(errMessage(e) || 'Dados da página inválidos.')
  }
  await db.execute({
    sql: `INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
    args: [savedPagesKey(dashboardId), JSON.stringify(updated.pages)],
  })
  return updated
}

export async function deleteLaunchPage(dashboardId: string, pageId: string): Promise<SavedLaunchPage[]> {
  if (!dashboardId) throw new LaunchError('Operação ausente.')
  const current = await getSavedLaunchPages(dashboardId)
  const pages = removeSavedLaunchPage(current, pageId)
  await db.execute({
    sql: `INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
    args: [savedPagesKey(dashboardId), JSON.stringify(pages)],
  })
  return pages
}

/** Paginas, pixels e conjuntos recentes da conta: tudo que preenche a tela. So leitura. */
export async function launchOptions(dashboardId: string, accountId: string) {
  const { token, currency } = await launchAccount(dashboardId, accountId)
  const auth = `access_token=${encodeURIComponent(token)}`
  const warnings: string[] = []
  const safe = <T>(label: string, p: Promise<T>, fallback: T) => p.catch((e: Error) => { warnings.push(`${label}: ${e.message}`); return fallback })
  const pagesOf = 'id,name'
  let businessWarning = ''
  let promoteError = ''
  let accountsError = ''
  const [info, pixels, businesses, promotePages, accountPages, assignedPages, perms, meInfo, creatives, savedPages, campaigns] = await Promise.all([
    graph<MetaAdAccountInfo>(`${GRAPH}/act_${accountId}?fields=min_daily_budget,business{id,name}&${auth}`),
    safe('Pixels', graphAll<MetaNamed>(`${GRAPH}/act_${accountId}/adspixels?fields=id,name&limit=100&${auth}`), []),
    graphAll<MetaBusinessWithPages>(`${GRAPH}/me/businesses?fields=id,name,owned_pages.limit(100){${pagesOf}},client_pages.limit(100){${pagesOf}}&limit=50&${auth}`)
      .catch((e: Error) => { businessWarning = `Páginas: ${e.message}`; return [] as MetaBusinessWithPages[] }),
    graphAll<MetaNamed>(`${GRAPH}/act_${accountId}/promote_pages?fields=id,name&limit=100&${auth}`)
      .catch((e: Error) => { promoteError = e.message; return [] as MetaNamed[] }),
    graphAll<MetaNamed>(`${GRAPH}/me/accounts?fields=id,name&limit=100&${auth}`)
      .catch((e: Error) => { accountsError = e.message; return [] as MetaNamed[] }),
    graphAll<MetaNamed>(`${GRAPH}/me/assigned_pages?fields=id,name&limit=100&${auth}`).catch(() => [] as MetaNamed[]),
    graph<{ data?: Array<{ permission: string; status: string }> }>(`${GRAPH}/me/permissions?${auth}`).catch(() => ({ data: [] })),
    graph<MetaMe>(`${GRAPH}/me?fields=id,name&metadata=1&${auth}`).catch(() => null),
    graph<Partial<MetaPaging<MetaCreativeRef>>>(`${GRAPH}/act_${accountId}/adcreatives?fields=actor_id,object_story_spec{page_id,instagram_user_id}&limit=100&${auth}`)
      .then((r) => r.data || [])
      .catch(() => [] as MetaCreativeRef[]),
    getSavedLaunchPages(dashboardId),
    safe('Campanhas recentes', graph<Partial<MetaPaging<MetaCampaignTree>>>(
      `${GRAPH}/act_${accountId}/campaigns?fields=id,name,daily_budget,bid_strategy,objective,adsets.limit(1){id,name,daily_budget,bid_strategy,bid_amount,promoted_object,targeting,regional_regulated_categories,regional_regulation_identities,ads.limit(1){${CREATIVE}}}&limit=25&${auth}`,
    ).then((r) => r.data || []), [] as MetaCampaignTree[]),
  ])
  if (businessWarning && !promotePages.length && !accountPages.length && !assignedPages.length) warnings.push(businessWarning)

  // Se este token nao listar paginas pessoais, tenta ate 3 outros tokens Meta da mesma operacao.
  let extraAccountPages: MetaNamed[] = []
  if (accountPages.length === 0) {
    const otherRows = await db.execute({
      sql: `SELECT DISTINCT access_token FROM ad_accounts WHERE dashboard_id = ? AND platform = 'meta' AND access_token <> ''`,
      args: [dashboardId],
    }).catch(() => ({ rows: [] as DbRow[] }))
    const otherTokens = [...new Set(
      otherRows.rows.map((r) => unseal(r.access_token as string | null)).filter((t) => !!t && t !== token),
    )].slice(0, 3)
    if (otherTokens.length) {
      extraAccountPages = (await Promise.all(
        otherTokens.map((t) => graphAll<MetaNamed>(`${GRAPH}/me/accounts?fields=id,name&limit=100&access_token=${encodeURIComponent(t)}`).catch(() => [] as MetaNamed[])),
      )).flat()
    }
  }
  const allAccountPages = [...accountPages, ...extraAccountPages]

  const recent = campaigns
    .flatMap((c) => (c.objective === 'OUTCOME_SALES' && c.adsets?.data?.[0] ? [{ id: String(c.id), name: String(c.name), config: launchFromAdset(c, c.adsets.data[0]) }] : []))

  const creativePages: { id: string; instagramId?: string }[] = []
  for (const cr of creatives) {
    const pid = String(cr?.object_story_spec?.page_id || cr?.actor_id || '').trim()
    if (!/^\d{5,25}$/.test(pid)) continue
    const ig = String(cr?.object_story_spec?.instagram_user_id || '').trim()
    creativePages.push({ id: pid, ...(ig ? { instagramId: ig } : {}) })
  }

  const extraPageFetches: Promise<MetaNamed[]>[] = []
  const seenBusinesses = new Set<string>()
  for (const b of businesses) {
    if (b?.id) seenBusinesses.add(String(b.id))
    if (b?.owned_pages?.paging?.next) extraPageFetches.push(graphAll<MetaNamed>(String(b.owned_pages.paging.next)).catch(() => [] as MetaNamed[]))
    if (b?.client_pages?.paging?.next) extraPageFetches.push(graphAll<MetaNamed>(String(b.client_pages.paging.next)).catch(() => [] as MetaNamed[]))
  }
  const accountBizId = info?.business?.id ? String(info.business.id) : ''
  if (accountBizId && !seenBusinesses.has(accountBizId)) {
    extraPageFetches.push(
      graphAll<MetaNamed>(`${GRAPH}/${encodeURIComponent(accountBizId)}/owned_pages?fields=${pagesOf}&limit=100&${auth}`).catch(() => [] as MetaNamed[]),
      graphAll<MetaNamed>(`${GRAPH}/${encodeURIComponent(accountBizId)}/client_pages?fields=${pagesOf}&limit=100&${auth}`).catch(() => [] as MetaNamed[]),
    )
  }
  const extraBusinessPages = extraPageFetches.length ? (await Promise.all(extraPageFetches)).flat() : []
  const businessPages = [
    ...businesses.flatMap((b) => [...(b.owned_pages?.data || []), ...(b.client_pages?.data || [])]),
    ...extraBusinessPages,
  ]
  const known = new Set(
    [...savedPages, ...promotePages, ...businessPages, ...allAccountPages, ...assignedPages]
      .filter((p) => p?.id && p?.name)
      .map((p) => String(p.id)),
  )
  const missing = [...new Set([
    ...recent.map((r) => r.config.pageId).filter((id): id is string => !!id),
    ...creativePages.map((p) => p.id),
  ].filter((id) => !known.has(id)))].slice(0, 15)
  const directPages = (await Promise.all(
    missing.map((id) => graph<MetaNamed>(`${GRAPH}/${encodeURIComponent(id)}?fields=id,name&${auth}`).catch(() => null)),
  )).filter((p): p is { id: string; name?: string } => Boolean(p?.id && p?.name))

  const pages = mergeLaunchPages({
    recent,
    promotePages,
    businessPages,
    accountPages: allAccountPages,
    assignedPages,
    savedPages,
    creativePages,
    directPages,
  })

  const granted = new Set((perms.data || []).filter((p) => p.status === 'granted').map((p) => String(p.permission)))
  const missingPermissions = perms.data?.length
    ? ['pages_show_list', 'pages_read_engagement'].filter((p) => !granted.has(p))
    : []
  const isSystemUser = String(meInfo?.metadata?.type || '').toLowerCase() === 'system_user'
  const pageDiagnostics = {
    isSystemUser,
    missingPermissions,
    personalCount: allAccountPages.length,
    promoteCount: promotePages.length,
    errors: [accountsError, promoteError].filter(Boolean),
  }

  return {
    business: info.business ? { id: String(info.business.id), name: String(info.business.name) } : null,
    currency, minBudget: Number(info.min_daily_budget) || 0, pages, recent, warnings, pageDiagnostics,
    pixels: pixels.map((p) => ({ id: String(p.id), name: String(p.name) })),
  }
}

/**
 * Cria o pixel na BM da conta e libera para a conta. A Meta nao tem como apagar pixel depois.
 * Conta pessoal, sem BM, cria nela mesma.
 */
export async function createPixel(dashboardId: string, accountId: string, rawName: string) {
  const name = rawName.trim()
  if (!name || name.length > 100) throw new LaunchError('Dê um nome de até 100 letras para o pixel.')
  const { token } = await launchAccount(dashboardId, accountId)
  const auth = `access_token=${encodeURIComponent(token)}`
  const [info, existing] = await Promise.all([
    graph<MetaAdAccountInfo>(`${GRAPH}/act_${accountId}?fields=business{id,name}&${auth}`),
    graphAll<MetaNamed>(`${GRAPH}/act_${accountId}/adspixels?fields=id,name&limit=100&${auth}`),
  ])
  if (existing.some((p) => String(p.name).toLowerCase() === name.toLowerCase())) throw new LaunchError(`Esta conta já tem um pixel chamado "${name}".`, 'Escolha outro nome ou use o que já existe.')
  const business = info.business?.id ? String(info.business.id) : null
  const created = await post<{ id: string }>(business ? `${business}/adspixels` : `act_${accountId}/adspixels`, token, { name })
  const id = String(created.id)
  let warning: string | undefined
  if (business) {
    await post(`${id}/shared_accounts`, token, { business, account_id: accountId }).catch((e: Error) => {
      warning = `O pixel foi criado na BM ${info.business?.name}, mas não foi liberado para esta conta: ${e.message} Libere em Configurações do negócio > Fontes de dados.`
    })
  }
  return { id, name, warning, eventsManager: `https://business.facebook.com/events_manager2/list/dataset/${id}/settings${business ? `?business_id=${business}` : ''}` }
}

/* ---------------- arquivos ---------------- */

export async function uploadImage(accountId: string, token: string, bytes: Buffer) {
  const r = await post<{ images: Record<string, { hash: string }> }>(`act_${accountId}/adimages`, token, { bytes: bytes.toString('base64') })
  const hash = Object.values(r.images || {})[0]?.hash
  if (!hash) throw new LaunchError('A Meta não confirmou o envio da imagem.')
  return { hash }
}

export const videoStart = (accountId: string, token: string, size: number) =>
  post(`act_${accountId}/advideos`, token, { upload_phase: 'start', file_size: size }, VIDEO_GRAPH)

export async function videoChunk(accountId: string, token: string, session: string, offset: string, bytes: Buffer) {
  const form = new FormData()
  form.set('upload_phase', 'transfer')
  form.set('upload_session_id', session)
  form.set('start_offset', offset)
  form.set('video_file_chunk', new Blob([new Uint8Array(bytes)]), 'chunk')
  return post(`act_${accountId}/advideos`, token, form, VIDEO_GRAPH)
}

export const videoFinish = (accountId: string, token: string, session: string, title: string) =>
  post(`act_${accountId}/advideos`, token, { upload_phase: 'finish', upload_session_id: session, title }, VIDEO_GRAPH)

export async function uploadVideoByUrl(accountId: string, token: string, fileUrl: string, title: string): Promise<{ videoId: string }> {
  const r = await post<{ id: string }>(`act_${accountId}/advideos`, token, { file_url: fileUrl, title: title.slice(0, 100) || 'Vídeo' }, VIDEO_GRAPH)
  if (!r.id) throw new LaunchError('A Meta não confirmou o envio do vídeo.')
  return { videoId: String(r.id) }
}

/** Lista imagens e/ou videos ja enviados para a conta de anuncio na Meta. */
export async function listAccountMedia(
  dashboardId: string,
  accountId: string,
  kind: 'all' | 'image' | 'video' = 'all',
  limit = 25,
) {
  const { token, currency, name } = await launchAccount(dashboardId, accountId)
  const cap = Math.min(Math.max(Math.trunc(Number(limit) || 25), 1), 100)
  const auth = `access_token=${encodeURIComponent(token)}`
  const avisos: string[] = []
  const wantImages = kind === 'all' || kind === 'image'
  const wantVideos = kind === 'all' || kind === 'video'

  const [imagesRes, videosRes] = await Promise.all([
    wantImages
      ? graph<Partial<MetaPaging<MetaAdImage>>>(`${GRAPH}/act_${accountId}/adimages?fields=hash,name,width,height,created_time&limit=${cap}&${auth}`)
          .then((r) => r.data || [])
          .catch((e: Error) => { avisos.push(`Imagens: ${e.message}`); return [] as MetaAdImage[] })
      : Promise.resolve([] as MetaAdImage[]),
    wantVideos
      ? graph<Partial<MetaPaging<MetaAdVideo>>>(`${GRAPH}/act_${accountId}/advideos?fields=id,title,length,created_time,status&limit=${cap}&${auth}`)
          .then((r) => r.data || [])
          .catch((e: Error) => { avisos.push(`Vídeos: ${e.message}`); return [] as MetaAdVideo[] })
      : Promise.resolve([] as MetaAdVideo[]),
  ])

  return {
    conta: { id: accountId, nome: name, moeda: currency },
    imagens: imagesRes.map((img) => ({
      hash: String(img.hash),
      nome: String(img.name || ''),
      largura: Number(img.width) || null,
      altura: Number(img.height) || null,
      criado_em: img.created_time ? String(img.created_time) : null,
    })),
    videos: videosRes.map((vid) => ({
      video_id: String(vid.id),
      titulo: String(vid.title || ''),
      duracao_s: vid.length != null ? Math.round(Number(vid.length)) : null,
      status: vid.status?.video_status ? String(vid.status.video_status) : null,
      criado_em: vid.created_time ? String(vid.created_time) : null,
    })),
    avisos,
  }
}

/** Capa do video, ou null enquanto a Meta processa. */
async function videoCover(videoId: string, token: string) {
  const v = await graph<MetaVideoInfo>(`${GRAPH}/${videoId}?fields=status,picture,thumbnails{uri,is_preferred}&access_token=${encodeURIComponent(token)}`)
  const status = v.status?.video_status
  if (status && ['error', 'upload_failed', 'expired'].includes(status)) throw new LaunchError('A Meta não conseguiu processar um dos vídeos.', 'Remova o vídeo deste rascunho e suba de novo, de preferência em MP4.')
  const list = v.thumbnails?.data || []
  const cover = list.find((t) => t.is_preferred)?.uri || list[0]?.uri || v.picture
  return status === 'ready' && cover ? String(cover) : null
}

/* ---------------- envio ---------------- */

const VALIDATE = { execution_options: ['validate_only'] }

/** Confere tudo na Meta sem criar nada. Devolve false se algum video ainda esta processando. */
/** Cria o conjunto ja em "Obter conversoes de todos os publicos" (ad_set_goal BROAD). Se a Meta recusar o campo
 *  (a escrita dele nao e documentada), cria sem ele e avisa para ajustar a mao. */
const BROAD_GOAL = { ad_set_goal: { type: 0 } }
const GOAL_WARNING = 'A Meta não aceitou definir "Obter conversões de todos os públicos" automaticamente: confira a estratégia de ciclo de vida do cliente no conjunto.'
async function postAdset<T = unknown>(path: string, token: string, body: Record<string, unknown>, warnings: string[]): Promise<T> {
  try {
    return await post<T>(path, token, { ...body, ...BROAD_GOAL })
  } catch (e) {
    const r = await post<T>(path, token, body)
    if (!warnings.includes(GOAL_WARNING)) warnings.push(GOAL_WARNING)
    return r
  }
}

async function preflight(c: LaunchConfig, accountId: string, token: string, startTime: string | undefined, warnings: string[]) {
  const videos = c.ads.flatMap(videosOf)
  const covers: Record<string, string> = {}
  for (const v of videos) {
    const cover = await videoCover(v.videoId!, token)
    if (!cover) return null
    covers[v.id] = cover
  }
  const act = `act_${accountId}`
  await post(`${act}/campaigns`, token, { ...campaignBody(c, c.name.trim()), ...VALIDATE })
  // Conjunto e anuncio so sao validados dentro de um pai que exista. Usa um da propria conta, sem alterar nada nele.
  const parents = await graph<Partial<MetaPaging<MetaCampaignTree>>>(`${GRAPH}/${act}/campaigns?fields=id,objective,daily_budget,lifetime_budget,bid_strategy,adsets.limit(1){id}&limit=50&access_token=${encodeURIComponent(token)}`)
  const sales = (parents.data || []).filter((p) => p.objective === 'OUTCOME_SALES')
  const cbo = c.budgetLevel === 'campaign'
  const parent = sales.find((p) => !!(p.daily_budget || p.lifetime_budget) === cbo && (!cbo || p.bid_strategy === (c.bid === 'cap' ? 'COST_CAP' : 'LOWEST_COST_WITHOUT_CAP')))
  if (parent) await postAdset(`${act}/adsets`, token, { ...adsetBody(c, c.name.trim(), parent.id, startTime), status: 'PAUSED', ...VALIDATE }, warnings)
  const adset = sales.find((p) => p.adsets?.data?.[0])?.adsets?.data[0].id
  if (adset) {
    const check = async (ad: LaunchConfig['ads'][number]) => {
      try {
        await post(`${act}/ads`, token, { name: ad.name, adset_id: adset, status: 'PAUSED', creative: creativeBody(c, ad, covers), ...VALIDATE })
      } catch (e) {
        if (e instanceof LaunchError && !e.help) throw new LaunchError(`Anúncio ${ad.name}: ${e.message}`)
        throw e
      }
    }
    for (let i = 0; i < c.ads.length; i += 5) await Promise.all(c.ads.slice(i, i + 5).map(check))
  }
  if (!parent || !adset) warnings.push('Esta conta ainda não tem campanha de vendas parecida, então não deu para conferir tudo antes de criar.')
  return covers
}

const LOCK = `datetime('now', '-3 minutes')`

/**
 * Cria na Meta um item por vez e grava cada ID na hora. Para antes do limite de tempo do servidor e a tela chama
 * de novo; o que ja tem ID nao e recriado. A campanha nasce pausada e so e ativada no fim.
 */
export async function publishLaunch(dashboardId: string, id: string, activate: boolean, checkOnly = false): Promise<{ done: boolean; waiting?: string; result: Result }> {
  await initDb()
  const row = typedRows<DbRow>(await db.execute({ sql: `SELECT * FROM launches WHERE id = ? AND dashboard_id = ?`, args: [id, dashboardId] }))[0]
  if (!row || row.status === 'template') throw new LaunchError('Rascunho não encontrado.')
  const result: Result = { ids: {}, warnings: [], ...JSON.parse(String(row.result || '{}')) }
  if (row.status === 'done') return { done: true, result }
  delete result.error

  const c = normalizeLaunch(JSON.parse(String(row.config)))
  const account = await launchAccount(dashboardId, c.accountId)
  const { token } = account
  const fresh = !Object.keys(result.ids).length
  const problems = launchProblems(c)
  if (problems.length) throw new LaunchError(problems[0])
  let startTime = startTimeOf(c.startAt, account.tzOffset)
  if (startTime && !Number.isFinite(Date.parse(startTime))) throw new LaunchError('Horário de início inválido.', 'Escolha a data de novo ou deixe em branco.')
  // So conferir: um envio ja comecado nao pode criar nada na Meta por aqui.
  if (checkOnly && !fresh) return { done: true, result }
  if (startTime && Date.parse(startTime) < Date.now()) {
    if (fresh) throw new LaunchError('O horário de início já passou.', 'Escolha um horário futuro ou deixe em branco.')
    startTime = undefined
  }

  // Dois cliques ou duas abas nao podem criar em dobro.
  const lock = await db.execute({
    sql: `UPDATE launches SET status = 'publishing', updated_at = datetime('now') WHERE id = ? AND (status != 'publishing' OR updated_at < ${LOCK}) AND status != 'done'`,
    args: [id],
  })
  if (!lock.rowsAffected) throw new LaunchError('Este envio já está em andamento em outra aba.')
  const save = (status: string) => db.execute({ sql: `UPDATE launches SET status = ?, result = ?, updated_at = datetime('now') WHERE id = ?`, args: [status, JSON.stringify(result), id] })
  const idle = () => (Object.keys(result.ids).length ? 'partial' : 'draft')
  const until = Date.now() + 25000

  try {
    let covers: Record<string, string> = {}
    if (fresh) {
      result.warnings = []
      const checked = await preflight(c, account.id, token, startTime, result.warnings)
      if (!checked) { await save('draft'); return { done: false, waiting: 'A Meta ainda está processando o vídeo.', result } }
      covers = checked
      if (checkOnly) { await save('draft'); return { done: true, result } }
    }
    /** Cria uma vez e grava o ID antes de seguir. */
    const once = async (key: string, path: string, body: () => Promise<Record<string, unknown>> | Record<string, unknown>) => {
      if (!result.ids[key]) {
        const send = path.endsWith('/adsets') ? (p: string, t: string, b: Record<string, unknown>) => postAdset<{ id: string }>(p, t, b, (result.warnings ??= [])) : post<{ id: string }>
        result.ids[key] = String((await send(path, token, await body())).id)
        await save('publishing')
      }
      return result.ids[key]
    }
    const act = `act_${account.id}`
    const plan = launchPlan(c)
    for (const campaign of plan) {
      const campaignId = await once(campaign.key, `${act}/campaigns`, () => campaignBody(c, campaign.name))
      if (c.offerId) {
        await db.execute({
          sql: `INSERT INTO offer_links (dashboard_id, object_id, level, offer_id) SELECT ?, ?, 'campaign', id FROM offers WHERE id = ? AND dashboard_id = ?
                ON CONFLICT (dashboard_id, object_id) DO NOTHING`,
          args: [dashboardId, campaignId, c.offerId, dashboardId],
        })
      }
      for (const adset of campaign.adsets) {
        const adsetId = await once(adset.key, `${act}/adsets`, () => adsetBody(c, adset.name, campaignId, startTime))
        for (const { key, name, ad } of adset.ads) {
          if (result.ids[key]) continue
          if (Date.now() > until) { await save('partial'); return { done: false, result } }
          for (const v of videosOf(ad)) if (!covers[v.id]) { const cover = await videoCover(v.videoId, token); if (cover) covers[v.id] = cover }
          // Sem capa a Meta recusaria o anuncio: espera o video terminar de processar.
          if (videosOf(ad).some((v) => !covers[v.id])) { await save('partial'); return { done: false, waiting: 'A Meta ainda está processando o vídeo.', result } }
          await once(key, `${act}/ads`, () => ({ name, adset_id: adsetId, status: 'ACTIVE', creative: creativeBody(c, ad, covers) }))
        }
      }
    }
    const added = (await turnedOn(c, act, plan.flatMap((p) => p.adsets.flatMap((s) => s.ads.map((a) => result.ids[a.key]))), token))
    result.warnings = [...new Set([...result.warnings, ...added])]
    if (activate) {
      for (const campaign of plan) await post(result.ids[campaign.key], token, { status: 'ACTIVE' })
      result.active = true
    }
    await save('done')
    return { done: true, result }
  } catch (e) {
    result.error = errMessage(e)
    await save(idle())
    throw e
  }
}

/** Le os anuncios criados e avisa se a Meta ligou algum extra que nao foi pedido. */
async function turnedOn(c: LaunchConfig, act: string, ids: string[], token: string): Promise<string[]> {
  try {
    const found = new Set<string>()
    const statuses = ['ACTIVE', 'PAUSED', 'CAMPAIGN_PAUSED', 'ADSET_PAUSED', 'PENDING_REVIEW', 'IN_PROCESS']
    for (let i = 0; i < ids.length; i += 50) {
      const batch = ids.slice(i, i + 50).filter(Boolean)
      if (!batch.length) continue
      const filter = encodeURIComponent(JSON.stringify([
        { field: 'ad.id', operator: 'IN', value: batch },
        { field: 'ad.effective_status', operator: 'IN', value: statuses },
      ]))
      const r = await graph<{ data?: { creative?: { degrees_of_freedom_spec?: { creative_features_spec?: Record<string, { enroll_status?: string } | undefined> }; contextual_multi_ads?: { enroll_status?: string } } }[] }>(
        `${GRAPH}/${act}/ads?filtering=${filter}&fields=id,creative{degrees_of_freedom_spec,contextual_multi_ads}&limit=50&access_token=${encodeURIComponent(token)}`,
      )
      for (const ad of r.data || []) {
        for (const [key, v] of Object.entries(ad.creative?.degrees_of_freedom_spec?.creative_features_spec || {})) if (v?.enroll_status === 'OPT_IN' && !c.extras.includes(key)) found.add(EXTRAS.find((e) => e.key === key)?.label ?? key)
        if (!c.multiAdvertiser && ad.creative?.contextual_multi_ads?.enroll_status === 'OPT_IN') found.add('Anúncios com vários anunciantes')
      }
    }
    return found.size ? [`A Meta ligou sozinha: ${[...found].join(', ')}. Desligue no Gerenciador de Anúncios antes de ativar.`] : []
  } catch {
    return ['Não deu para conferir os extras depois de criar. Veja no Gerenciador de Anúncios.']
  }
}

/**
 * Liga ou desliga na Meta e ja acerta o banco, inclusive o que esta dentro. A proxima sincronizacao confirma.
 * `checkOnly`: a Meta valida e nada muda.
 */
export async function setAdStatus(dashboardId: string, id: string, on: boolean, checkOnly = false) {
  await initDb()
  const row = typedRows<{ level: string; account_id: string; effective_status: string | null }>(await db.execute({
    sql: `SELECT level, account_id, effective_status FROM ad_objects WHERE dashboard_id = ? AND object_id = ? AND platform = 'meta' AND level IN ('campaign', 'adset', 'ad')`,
    args: [dashboardId, id],
  }))[0]
  if (!row) throw new LaunchError('Campanha não encontrada nesta operação.')
  if (['ARCHIVED', 'DELETED'].includes(row.effective_status ?? '')) throw new LaunchError('Este item está arquivado na Meta e não pode ser ligado.')
  const { token } = await launchAccount(dashboardId, String(row.account_id))
  const status = on ? 'ACTIVE' : 'PAUSED'
  await post(id, token, { status, ...(checkOnly ? VALIDATE : {}) })
  if (checkOnly) return { status, effective: String(row.effective_status) }

  const own = (level: string, key: string) => `(SELECT p.status FROM ad_objects p WHERE p.dashboard_id = ad_objects.dashboard_id AND p.level = '${level}' AND p.object_id = ad_objects.${key})`
  await db.batch([
    { sql: `UPDATE ad_objects SET status = ?, updated_at = datetime('now') WHERE dashboard_id = ? AND object_id = ?`, args: [status, dashboardId, id] },
    {
      // Em analise, reprovado e arquivado continuam como a Meta informou.
      sql: `UPDATE ad_objects SET effective_status = CASE
              WHEN status = 'PAUSED' THEN 'PAUSED'
              WHEN level <> 'campaign' AND ${own('campaign', 'campaign_id')} = 'PAUSED' THEN 'CAMPAIGN_PAUSED'
              WHEN level = 'ad' AND ${own('adset', 'adset_id')} = 'PAUSED' THEN 'ADSET_PAUSED'
              ELSE 'ACTIVE' END
            WHERE dashboard_id = ? AND (object_id = ? OR campaign_id = ? OR adset_id = ?) AND level IN ('campaign', 'adset', 'ad')
              AND effective_status IN ('ACTIVE', 'PAUSED', 'CAMPAIGN_PAUSED', 'ADSET_PAUSED')`,
      args: [dashboardId, id, id, id],
    },
  ], 'write')
  const now = typedRows<DbRow>(await db.execute({ sql: `SELECT effective_status FROM ad_objects WHERE dashboard_id = ? AND object_id = ?`, args: [dashboardId, id] }))[0]
  return { status, effective: String(now.effective_status) }
}

/** Muda o orcamento ou o lance a partir do valor que esta na Meta agora, nao do ultimo sincronizado. */
export async function changeAmount(dashboardId: string, id: string, kind: 'budget' | 'bid', next: (current: number) => number | null, checkOnly = false, cap: 'refuse' | 'clamp' = 'refuse', allowInactive = false) {
  await initDb()
  const row = typedRows<DbRow>(await db.execute({ sql: `SELECT account_id FROM ad_objects WHERE dashboard_id = ? AND object_id = ? AND platform = 'meta' AND level IN ('campaign', 'adset')`, args: [dashboardId, id] }))[0]
  if (!row) throw new LaunchError('Campanha não encontrada nesta operação.')
  const { token } = await launchAccount(dashboardId, String(row.account_id))
  const now = await graph<Record<string, string | undefined>>(`${GRAPH}/${id}?fields=effective_status,${kind === 'bid' ? 'bid_amount' : 'daily_budget,lifetime_budget'}&access_token=${encodeURIComponent(token)}`)
  // Edicao a mao pode mexer em campanha desligada; regras e sugestoes so em ativas.
  const active = now.effective_status === 'ACTIVE'
  if (!active && !allowInactive) throw new LaunchError('Não está mais ativo na Meta.')
  const field = kind === 'bid' ? 'bid_amount' : Number(now.daily_budget) > 0 ? 'daily_budget' : 'lifetime_budget'
  const from = Number(now[field]) || 0
  if (!from) throw new LaunchError(kind === 'bid' ? 'Este conjunto não usa limite de lance.' : 'O orçamento não fica neste nível.')
  let to = next(from)
  if (to == null) return { from, to: from }
  // Teto diario: aumentar alem dele e recusado (edicao a mao) ou limitado ao que ainda cabe (regras).
  // Desligada nao gasta agora, entao nao entra no teto.
  if (active && kind === 'budget' && to > from && field === 'daily_budget') {
    const room = await budgetRoom(dashboardId, id, String(row.account_id), from)
    if (room != null && to - from > room) {
      if (cap === 'refuse') throw new LaunchError('Passaria do teto diário de verba da operação.', 'Aumente o teto em Regras > Teto diário ou escolha um valor menor.')
      to = from + room
      if (to <= from) return { from, to: from }
    }
  }
  await post(id, token, { [field]: to, ...(checkOnly ? VALIDATE : {}) })
  if (!checkOnly) await db.execute({
    sql: `UPDATE ad_objects SET ${kind === 'bid' ? 'bid_amount_cents = ?1' : `budget_cents = ?1, ${field}_cents = ?1`}, updated_at = datetime('now') WHERE dashboard_id = ?2 AND object_id = ?3`,
    args: [to, dashboardId, id],
  })
  return { from, to }
}

/* ---------------- migracao de midia entre contas ---------------- */

const MAX_IMAGE_BYTES = 25 * 1024 * 1024

/** Leva a imagem para outra conta: copia o hash na Meta ou, se nao deixar, baixa e reenvia. Null = nao deu. */
export async function moveImage(from: { id: string; token: string }, to: { id: string; token: string }, hash: string): Promise<string | null> {
  try {
    const r = await post<{ images: Record<string, { hash: string }> }>(`act_${to.id}/adimages`, to.token, { copy_from: { source_account_id: from.id, hash } })
    const copied = Object.values(r.images || {})[0]?.hash
    if (copied) return copied
  } catch { /* cai para baixar e reenviar */ }
  try {
    const list = await graph<{ data?: { url?: string }[] }>(`${GRAPH}/act_${from.id}/adimages?hashes=${encodeURIComponent(JSON.stringify([hash]))}&fields=hash,url&access_token=${encodeURIComponent(from.token)}`)
    const url = String(list.data?.[0]?.url || '')
    if (!/^https:\/\//.test(url)) return null
    const res = await fetch(url, { signal: AbortSignal.timeout(20000), cache: 'no-store' })
    if (!res.ok) return null
    const bytes = Buffer.from(await res.arrayBuffer())
    if (!bytes.length || bytes.length > MAX_IMAGE_BYTES) return null
    return (await uploadImage(to.id, to.token, bytes)).hash
  } catch {
    return null
  }
}

/** A Meta busca o arquivo pelo link temporario do video original. Null = nao deu. */
export async function moveVideo(from: { id: string; token: string }, to: { id: string; token: string }, videoId: string, title: string): Promise<string | null> {
  try {
    const v = await graph<{ source?: string }>(`${GRAPH}/${encodeURIComponent(videoId)}?fields=source&access_token=${encodeURIComponent(from.token)}`)
    const source = String(v.source || '')
    if (!/^https:\/\//.test(source)) return null
    const r = await post<{ id: string }>(`act_${to.id}/advideos`, to.token, { file_url: source, title: title.slice(0, 100) || 'Vídeo' }, VIDEO_GRAPH)
    return r.id ? String(r.id) : null
  } catch {
    return null
  }
}

export function launchErrorResponse(e: unknown) {
  const known = e instanceof LaunchError
  return Response.json({ error: (e as Error)?.message || 'Erro inesperado.', help: known ? e.help : undefined }, { status: known ? 422 : 500 })
}
