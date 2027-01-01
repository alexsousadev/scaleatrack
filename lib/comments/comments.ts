import { db, initDb } from '../db'
import type { MetaComment, MetaMe, MetaPageToken, MetaPageTokenBusiness, MetaPaging } from '../meta/types'
import type { DbRow } from '../db/query'
import { errMessage } from '../errors'
import {
  classifyComment,
  cleanComments,
  REQUIRED_COMMENT_PERMS,
  type CommentDiagnostic,
  type CommentErrorStep,
  type CommentPageError,
  type CommentSettings,
  type CommentStatus,
} from './comments-config'
import { GRAPH, graph, graphAll } from '../meta/meta'
import { MetaApiError, metaRequest } from '../meta/client'
import { unseal } from '../auth/secret-box'
import { matchRule } from '../directs/dm-rules'
import { commentRules } from '../directs/directs'

export { REQUIRED_COMMENT_PERMS, type CommentDiagnostic, type CommentPageError, type CommentStatus }

/* Moderacao de comentarios dos anuncios ativos: oculta palavra proibida e link, responde pergunta simples. Desligado por padrao. */

const MAX_ADS_PER_ACCOUNT = 60
const MAX_NEW_PER_RUN = 150
const MAX_PAGE_ERRORS_PER_ACCOUNT = 8
const KEEP_DAYS = 30
const LOOKBACK_MS = 3 * 864e5

const COMMENT_FIELD_SETS = [
  'id,message,from{id,name},created_time,is_hidden',
  'id,message,created_time,is_hidden',
  'id,message,created_time',
] as const

type GraphFn = <T>(url: string) => Promise<T>
type GraphAllFn = <T>(url: string) => Promise<T[]>

type TokenDirectory = {
  pages: Map<string, string>
  tokenType: string
  grantedPermissions: string[]
  missingPermissions: string[]
}

type PageTokenCacheEntry = {
  token: string | null
  error?: unknown
}

const key = (dashboardId: string) => `comments:${dashboardId}`
const statusKey = (dashboardId: string) => `comments_status:${dashboardId}`

export async function getCommentSettings(dashboardId: string): Promise<CommentSettings> {
  await initDb()
  const r = await db.execute({ sql: `SELECT value FROM settings WHERE key = ?`, args: [key(dashboardId)] })
  try { return cleanComments(JSON.parse(String((r.rows[0] as DbRow)?.value || '{}'))) } catch { return cleanComments({}) }
}

export async function saveCommentSettings(dashboardId: string, input: unknown) {
  await initDb()
  const settings = cleanComments(input)
  await db.execute({ sql: `INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`, args: [key(dashboardId), JSON.stringify(settings)] })
  return settings
}

export async function getCommentStatus(dashboardId: string): Promise<CommentStatus | null> {
  const r = await db.execute({ sql: `SELECT value FROM settings WHERE key = ?`, args: [statusKey(dashboardId)] })
  try { return JSON.parse(String((r.rows[0] as DbRow)?.value)) } catch { return null }
}

export async function listComments(dashboardId: string) {
  await initDb()
  const r = await db.execute({
    sql: `SELECT c.id, c.ad_id, c.text, c.author, c.hidden, c.replied, c.reason, c.created_at, o.name AS ad
          FROM ad_comments c LEFT JOIN ad_objects o ON o.dashboard_id = c.dashboard_id AND o.object_id = c.ad_id AND o.level = 'ad'
          WHERE c.dashboard_id = ? ORDER BY c.created_at DESC LIMIT 150`,
    args: [dashboardId],
  })
  return r.rows.map((x) => ({ id: String(x.id), adId: String(x.ad_id), ad: x.ad ? String(x.ad) : '', text: String(x.text), author: String(x.author), hidden: !!Number(x.hidden), replied: !!Number(x.replied), reason: String(x.reason), createdAt: String(x.created_at) }))
}

/** Limpa qualquer token exposto e resume a mensagem retornada pela Meta. */
export function sanitizeMetaMessage(raw: string): string {
  return String(raw || '')
    .replace(/access_token=[^&\s]+/g, 'access_token=***')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 260)
}

/** Traduz o erro da Meta mantendo conta, pagina, etapa e o motivo real para diagnostico. */
export function explainCommentError(
  e: unknown,
  context?: { accountName?: string; pageId?: string; step?: CommentErrorStep },
): string {
  const raw = sanitizeMetaMessage(String(errMessage(e) || e || 'erro desconhecido'))
  const parts = [
    context?.accountName,
    context?.pageId ? `Página ${context.pageId}` : '',
    context?.step,
  ].filter(Boolean)
  const prefix = parts.length ? `[${parts.join(' · ')}] ` : ''

  if (/\b190\b|invalid oauth|error validating access token|session has expired/i.test(raw)) {
    return `${prefix}O token da Meta venceu ou foi trocado. Reconecte a conta em Integrações. (Meta: ${raw})`
  }
  if (/\(#?(10|200|283)\)|permission|pages_manage_engagement|pages_read_engagement|pages_read_user_content|pages_show_list|not authorized|does not have|não administra esta página/i.test(raw)) {
    return `${prefix}Sem permissão para ler ou moderar comentários. Confira se o token tem ${REQUIRED_COMMENT_PERMS.join(', ')} e se o usuário administra a página. (Meta: ${raw})`
  }
  return `${prefix}${raw}`
}

function explain(e: unknown, context?: { accountName?: string; pageId?: string; step?: CommentErrorStep }) {
  return explainCommentError(e, context)
}

function isFatalCommentError(message: string): boolean {
  return /\b190\b|invalid oauth|error validating access token|session has expired|\(#?(4|17|32|613)\)|request limit|Meta API sem resposta/i.test(message)
}

async function metaPost(path: string, token: string, body: Record<string, string>) {
  const payload = new URLSearchParams({ ...body, access_token: token })
  try {
    return await metaRequest(`${GRAPH}/${path}`, { method: 'POST', body: payload, timeoutMs: 20000 })
  } catch (e) {
    if (e instanceof MetaApiError && !e.network) throw e.withMessage(`Meta API: ${e.message}`)
    throw e
  }
}

function registerPages(target: Map<string, string>, list: MetaPageToken[]) {
  for (const p of list) {
    const id = String(p?.id || '').trim()
    const token = typeof p?.access_token === 'string' ? p.access_token.trim() : ''
    if (id && token && !target.has(id)) target.set(id, token)
  }
}

/**
 * Carrega e cacheia por token as permissoes, tipo de usuario e tokens de pagina
 * vindos de /me/accounts, /me/assigned_pages e BMs (owned_pages/client_pages).
 */
export async function loadTokenDirectory(
  userToken: string,
  bizIds: string[],
  dirCache: Map<string, TokenDirectory>,
  graphFn: GraphFn = graph,
  graphAllFn: GraphAllFn = graphAll,
): Promise<TokenDirectory> {
  const cached = dirCache.get(userToken)
  if (cached) return cached

  const auth = `access_token=${encodeURIComponent(userToken)}`
  const [permsRes, meRes, accountPages, assignedPages, businesses] = await Promise.all([
    graphFn<{ data?: Array<{ permission?: string; status?: string }> }>(`${GRAPH}/me/permissions?${auth}`).catch(() => null),
    graphFn<MetaMe>(`${GRAPH}/me?fields=id,name&metadata=1&${auth}`).catch(() => null),
    graphAllFn<MetaPageToken>(`${GRAPH}/me/accounts?fields=id,access_token&limit=100&${auth}`).catch(() => [] as MetaPageToken[]),
    graphAllFn<MetaPageToken>(`${GRAPH}/me/assigned_pages?fields=id,access_token&limit=100&${auth}`).catch(() => [] as MetaPageToken[]),
    graphAllFn<MetaPageTokenBusiness>(`${GRAPH}/me/businesses?fields=id,owned_pages.limit(100){id,access_token},client_pages.limit(100){id,access_token}&limit=50&${auth}`).catch(() => [] as MetaPageTokenBusiness[]),
  ])

  const pages = new Map<string, string>()
  registerPages(pages, accountPages)
  registerPages(pages, assignedPages)

  const seenBusinesses = new Set<string>()
  const extraPageFetches: Promise<MetaPageToken[]>[] = []
  for (const biz of businesses) {
    const id = String(biz?.id || '').trim()
    if (id) seenBusinesses.add(id)
    registerPages(pages, biz?.owned_pages?.data || [])
    registerPages(pages, biz?.client_pages?.data || [])
    if (biz?.owned_pages?.paging?.next) extraPageFetches.push(graphAllFn<MetaPageToken>(String(biz.owned_pages.paging.next)).catch(() => [] as MetaPageToken[]))
    if (biz?.client_pages?.paging?.next) extraPageFetches.push(graphAllFn<MetaPageToken>(String(biz.client_pages.paging.next)).catch(() => [] as MetaPageToken[]))
  }
  for (const rawBizId of bizIds) {
    const bizId = String(rawBizId || '').trim()
    if (!bizId || seenBusinesses.has(bizId)) continue
    seenBusinesses.add(bizId)
    extraPageFetches.push(
      graphAllFn<MetaPageToken>(`${GRAPH}/${encodeURIComponent(bizId)}/owned_pages?fields=id,access_token&limit=100&${auth}`).catch(() => [] as MetaPageToken[]),
      graphAllFn<MetaPageToken>(`${GRAPH}/${encodeURIComponent(bizId)}/client_pages?fields=id,access_token&limit=100&${auth}`).catch(() => [] as MetaPageToken[]),
    )
  }
  if (extraPageFetches.length) {
    const extraLists = await Promise.all(extraPageFetches)
    for (const list of extraLists) registerPages(pages, list)
  }

  let grantedPermissions: string[] = []
  let missingPermissions: string[] = []
  if (permsRes && Array.isArray(permsRes.data)) {
    const grantedSet = new Set(
      permsRes.data
        .filter((p) => p?.status === 'granted' && typeof p?.permission === 'string')
        .map((p) => String(p.permission)),
    )
    grantedPermissions = [...grantedSet].sort()
    missingPermissions = REQUIRED_COMMENT_PERMS.filter((p) => !grantedSet.has(p))
  }

  const dir: TokenDirectory = {
    pages,
    tokenType: String(meRes?.metadata?.type || '').toLowerCase() || 'unknown',
    grantedPermissions,
    missingPermissions,
  }
  dirCache.set(userToken, dir)
  return dir
}

/**
 * Resolve o token da pagina tentando todos os tokens candidatos da operacao
 * (diretorio em cache primeiro e lookup direto /{pageId}?fields=access_token depois).
 */
export async function resolvePageToken(
  pageId: string,
  candidateTokens: string[],
  bizIds: string[],
  dirCache: Map<string, TokenDirectory>,
  pageCache: Map<string, PageTokenCacheEntry>,
  graphFn: GraphFn = graph,
  graphAllFn: GraphAllFn = graphAll,
): Promise<{ token: string | null; error?: unknown; cached: boolean }> {
  const prev = pageCache.get(pageId)
  if (prev) return { ...prev, cached: true }

  let failure: unknown
  for (const userToken of candidateTokens) {
    const dir = await loadTokenDirectory(userToken, bizIds, dirCache, graphFn, graphAllFn)
    const fromDir = dir.pages.get(pageId)
    if (fromDir) {
      pageCache.set(pageId, { token: fromDir })
      return { token: fromDir, cached: false }
    }
    try {
      const res = await graphFn<{ access_token?: string }>(`${GRAPH}/${encodeURIComponent(pageId)}?fields=access_token&access_token=${encodeURIComponent(userToken)}`)
      const direct = typeof res?.access_token === 'string' ? res.access_token.trim() : ''
      if (direct) {
        dir.pages.set(pageId, direct)
        pageCache.set(pageId, { token: direct })
        return { token: direct, cached: false }
      }
    } catch (e) {
      failure ??= e
    }
  }

  const error = failure ?? new Error(
    `permission: nenhum token conectado devolveu access_token para a página ${pageId} (verifique se o usuário administra a página e liberou acesso a ela)`,
  )
  pageCache.set(pageId, { token: null, error })
  return { token: null, error, cached: false }
}

/** Le comentarios do post com fallback de campos quando a Meta restringe from ou is_hidden. */
export async function fetchStoryComments(
  story: string,
  pageAccessToken: string,
  graphFn: GraphFn = graph,
): Promise<any[]> {
  let firstError: unknown
  const auth = `access_token=${encodeURIComponent(pageAccessToken)}`
  for (const fields of COMMENT_FIELD_SETS) {
    try {
      const res = await graphFn<Partial<MetaPaging<MetaComment>>>(
        `${GRAPH}/${encodeURIComponent(story)}/comments?fields=${fields}&filter=stream&order=reverse_chronological&limit=50&${auth}`,
      )
      return res?.data || []
    } catch (e) {
      firstError ??= e
      if (isFatalCommentError(String(errMessage(e) || e || ''))) throw e
    }
  }
  throw firstError ?? new Error('Não foi possível ler os comentários da publicação.')
}

/** Comentario de anuncio nao tem o id do post organico: compara so as palavras. */
const asIncoming = { id: '', trigger: 'comment' as const, fromId: '', username: '', mediaId: '', ownerId: '' }

async function moderate(dashboardId: string, s: CommentSettings, status: CommentStatus) {
  const [accountRows, tokenRows] = await Promise.all([
    db.execute({
      sql: `SELECT account_id, name, business_id, access_token FROM ad_accounts WHERE dashboard_id = ? AND platform = 'meta' AND enabled = 1`,
      args: [dashboardId],
    }),
    db.execute({
      sql: `SELECT DISTINCT access_token, business_id FROM ad_accounts WHERE dashboard_id = ? AND platform = 'meta' AND COALESCE(access_token, '') <> ''`,
      args: [dashboardId],
    }),
  ])

  const accounts = accountRows.rows
  const envToken = String(process.env.META_ACCESS_TOKEN || '').trim()
  const dashboardTokens = [
    ...new Set([
      ...(tokenRows.rows).map((r) => unseal(r.access_token).trim()).filter(Boolean),
      ...(envToken ? [envToken] : []),
    ]),
  ]
  const allBizIds = [
    ...new Set((tokenRows.rows).map((r) => String(r.business_id || '').trim()).filter(Boolean)),
  ]

  const dirCache = new Map<string, TokenDirectory>()
  const pageCache = new Map<string, PageTokenCacheEntry>()
  const seenStories = new Set<string>()
  const errors = new Set<string>()
  const diagnostics: CommentDiagnostic[] = []
  const since = Date.now() - LOOKBACK_MS
  const replyNorm = s.replyText.trim().toLowerCase()
  const dmRules = await commentRules(dashboardId)
  let fresh = 0

  for (const acc of accounts) {
    const accountId = String(acc.account_id)
    const accountName = String(acc.name || accountId)
    const userToken = (unseal(acc.access_token) || envToken).trim()

    if (!userToken) {
      const msg = 'Token da Meta ausente nesta conta.'
      diagnostics.push({
        accountId,
        accountName,
        tokenType: 'unknown',
        tokenSuffix: '',
        grantedPermissions: [],
        missingPermissions: [],
        visiblePages: 0,
        activeAds: 0,
        checkedStories: 0,
        pageErrors: [{ pageId: '', step: 'anúncios', message: msg }],
      })
      errors.add(explain(new Error(msg), { accountName, step: 'anúncios' }))
      continue
    }

    const candidateTokens = [...new Set([userToken, ...dashboardTokens])].slice(0, 5)
    const bizIds = [...new Set([String(acc.business_id || '').trim(), ...allBizIds].filter(Boolean))]
    const primaryDir = await loadTokenDirectory(userToken, bizIds, dirCache)

    const diag: CommentDiagnostic = {
      accountId,
      accountName,
      tokenType: primaryDir.tokenType,
      tokenSuffix: userToken.slice(-6),
      grantedPermissions: primaryDir.grantedPermissions,
      missingPermissions: primaryDir.missingPermissions,
      visiblePages: primaryDir.pages.size,
      activeAds: 0,
      checkedStories: 0,
      pageErrors: [],
    }
    diagnostics.push(diag)

    const addPageError = (pageId: string, step: CommentErrorStep, err: unknown) => {
      if (diag.pageErrors.length >= MAX_PAGE_ERRORS_PER_ACCOUNT) return
      diag.pageErrors.push({ pageId, step, message: sanitizeMetaMessage(String(errMessage(err) || err || '')) })
    }

    const ads = (await db.execute({
      sql: `SELECT object_id FROM ad_objects WHERE dashboard_id = ? AND level = 'ad' AND account_id = ? AND effective_status = 'ACTIVE' ORDER BY updated_at DESC LIMIT ${MAX_ADS_PER_ACCOUNT}`,
      args: [dashboardId, accountId],
    })).rows.map((r) => String(r.object_id))
    diag.activeAds = ads.length
    if (!ads.length) continue

    const stories = new Map<string, { story: string; specPageId: string }>()
    try {
      for (let i = 0; i < ads.length; i += 50) {
        const batch = ads.slice(i, i + 50)
        const filter = encodeURIComponent(JSON.stringify([{ field: 'ad.id', operator: 'IN', value: batch }]))
        const page = await graph<Partial<MetaPaging<{ id?: string; creative?: { effective_object_story_id?: string; object_story_id?: string; object_story_spec?: { page_id?: string } } }>>>(
          `${GRAPH}/act_${accountId}/ads?filtering=${filter}&fields=id,creative{effective_object_story_id,object_story_id,object_story_spec{page_id}}&limit=50&access_token=${encodeURIComponent(userToken)}`,
        )
        for (const ad of page.data || []) {
          if (!ad?.id) continue
          stories.set(String(ad.id), {
            story: String(ad.creative?.effective_object_story_id || ad.creative?.object_story_id || ''),
            specPageId: String(ad.creative?.object_story_spec?.page_id || ''),
          })
        }
      }
    } catch (e) {
      addPageError('', 'anúncios', e)
      errors.add(explain(e, { accountName, step: 'anúncios' }))
      continue
    }

    for (const adId of ads) {
      if (fresh >= MAX_NEW_PER_RUN) break
      const meta = stories.get(adId)
      const story = meta?.story || ''
      const specPageId = meta?.specPageId || ''
      if (!story || !story.includes('_')) continue
      const [storyPageId] = story.split('_')
      if (!storyPageId) continue
      if (seenStories.has(story)) {
        status.checked++
        diag.checkedStories++
        continue
      }

      let resolved = await resolvePageToken(storyPageId, candidateTokens, bizIds, dirCache, pageCache)
      if (!resolved.token && specPageId && specPageId !== storyPageId) {
        resolved = await resolvePageToken(specPageId, candidateTokens, bizIds, dirCache, pageCache)
      }
      diag.visiblePages = Math.max(diag.visiblePages, primaryDir.pages.size)

      if (!resolved.token) {
        if (!resolved.cached) {
          addPageError(storyPageId, 'token da página', resolved.error)
          errors.add(explain(resolved.error, { accountName, pageId: storyPageId, step: 'token da página' }))
        }
        continue
      }

      const token = resolved.token
      let comments: MetaComment[]
      try {
        comments = await fetchStoryComments(story, token)
      } catch (e) {
        addPageError(storyPageId, 'ler comentários', e)
        errors.add(explain(e, { accountName, pageId: storyPageId, step: 'ler comentários' }))
        continue
      }

      seenStories.add(story)
      status.checked++
      diag.checkedStories++

      const recent = comments.filter((c) => {
        if (!c?.id || !(Date.parse(c.created_time) >= since)) return false
        const fromId = String(c.from?.id || '')
        if (fromId && (fromId === storyPageId || (specPageId && fromId === specPageId))) return false
        if (!fromId && s.autoReply && replyNorm && String(c.message || '').trim().toLowerCase() === replyNorm) return false
        return true
      })
      if (!recent.length) continue

      const known = new Set(
        (await db.execute({
          sql: `SELECT id FROM ad_comments WHERE id IN (SELECT value FROM json_each(?))`,
          args: [JSON.stringify(recent.map((c) => String(c.id)))],
        })).rows.map((r) => String(r.id)),
      )

      for (const c of recent) {
        const id = String(c.id)
        if (known.has(id)) continue
        const text = String(c.message || '')
        const verdict = classifyComment(text, s)
        let hidden = !!c.is_hidden
        let replied = false
        try {
          if (verdict.hide && !hidden) { await metaPost(id, token, { is_hidden: 'true' }); hidden = true; status.hidden++ }
          // Quem tem automacao de direct ja e respondido por ela: nao responder duas vezes.
          if (verdict.reply && !matchRule(dmRules, { ...asIncoming, text })) { await metaPost(`${id}/comments`, token, { message: s.replyText }); replied = true; status.replied++ }
        } catch (e) {
          addPageError(storyPageId, 'moderar comentário', e)
          errors.add(explain(e, { accountName, pageId: storyPageId, step: 'moderar comentário' }))
          continue
        }
        await db.execute({
          sql: `INSERT OR IGNORE INTO ad_comments (id, dashboard_id, ad_id, text, author, hidden, replied, reason, created_at) VALUES (?,?,?,?,?,?,?,?,?)`,
          args: [id, dashboardId, adId, text.slice(0, 1000), String(c.from?.name || '').slice(0, 100), hidden ? 1 : 0, replied ? 1 : 0, verdict.hide ?? (replied ? 'pergunta respondida' : ''), new Date(c.created_time).toISOString()],
        })
        fresh++
      }
    }
  }

  status.errors = [...errors].slice(0, 8)
  status.diagnostics = diagnostics
}

/** Confere uma operacao agora. Ignora o "ligado" so quando chamado pelo botao da tela. */
export async function runCommentsFor(dashboardId: string, force = false) {
  const s = await getCommentSettings(dashboardId)
  if (!s.enabled && !force) return null
  const status: CommentStatus = { at: new Date().toISOString(), checked: 0, hidden: 0, replied: 0, errors: [] }
  try { await moderate(dashboardId, s, status) } catch (e) { status.errors = [explain(e)] }
  await db.execute({ sql: `INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`, args: [statusKey(dashboardId), JSON.stringify(status)] })
  await db.execute({ sql: `DELETE FROM ad_comments WHERE dashboard_id = ? AND created_at < ?`, args: [dashboardId, new Date(Date.now() - KEEP_DAYS * 864e5).toISOString()] })
  return status
}

export async function runComments() {
  await initDb()
  const rows = (await db.execute(`SELECT key FROM settings WHERE key LIKE 'comments:%'`)).rows
  const out: Record<string, CommentStatus> = {}
  for (const r of rows) {
    const id = String(r.key).slice('comments:'.length)
    try { const s = await runCommentsFor(id); if (s) out[id] = s } catch (e) { console.warn('Comentarios:', errMessage(e)) }
  }
  return out
}
