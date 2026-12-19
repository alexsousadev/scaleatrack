import { db, initDb } from './db'
import { classifyComment, cleanComments, type CommentSettings } from './comments-config'
import { GRAPH, graph, graphAll } from './meta'
import { unseal } from './secret-box'

/* Moderacao de comentarios dos anuncios ativos: oculta palavra proibida e link, responde pergunta simples. Desligado por padrao. */

const MAX_ADS_PER_ACCOUNT = 60
const MAX_NEW_PER_RUN = 150
const KEEP_DAYS = 30
const LOOKBACK_MS = 3 * 864e5

const key = (dashboardId: string) => `comments:${dashboardId}`
const statusKey = (dashboardId: string) => `comments_status:${dashboardId}`

export async function getCommentSettings(dashboardId: string): Promise<CommentSettings> {
  await initDb()
  const r = await db.execute({ sql: `SELECT value FROM settings WHERE key = ?`, args: [key(dashboardId)] })
  try { return cleanComments(JSON.parse(String((r.rows[0] as any)?.value || '{}'))) } catch { return cleanComments({}) }
}

export async function saveCommentSettings(dashboardId: string, input: unknown) {
  await initDb()
  const settings = cleanComments(input)
  await db.execute({ sql: `INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`, args: [key(dashboardId), JSON.stringify(settings)] })
  return settings
}

export type CommentStatus = { at: string; checked: number; hidden: number; replied: number; errors: string[] }

export async function getCommentStatus(dashboardId: string): Promise<CommentStatus | null> {
  const r = await db.execute({ sql: `SELECT value FROM settings WHERE key = ?`, args: [statusKey(dashboardId)] })
  try { return JSON.parse(String((r.rows[0] as any)?.value)) } catch { return null }
}

export async function listComments(dashboardId: string) {
  await initDb()
  const r = await db.execute({
    sql: `SELECT c.id, c.ad_id, c.text, c.author, c.hidden, c.replied, c.reason, c.created_at, o.name AS ad
          FROM ad_comments c LEFT JOIN ad_objects o ON o.dashboard_id = c.dashboard_id AND o.object_id = c.ad_id AND o.level = 'ad'
          WHERE c.dashboard_id = ? ORDER BY c.created_at DESC LIMIT 150`,
    args: [dashboardId],
  })
  return (r.rows as any[]).map((x) => ({ id: String(x.id), adId: String(x.ad_id), ad: x.ad ? String(x.ad) : '', text: String(x.text), author: String(x.author), hidden: !!Number(x.hidden), replied: !!Number(x.replied), reason: String(x.reason), createdAt: String(x.created_at) }))
}

/** Traduz o erro da Meta para algo que a pessoa consegue resolver. */
function explain(e: any) {
  const m = String(e?.message || e || '')
  if (/\(#?(10|200|283)\)|permission|pages_manage_engagement|pages_read_engagement|pages_read_user_content|not authorized|does not have/i.test(m)) {
    return 'Sem permissão para ler ou moderar comentários da página. Reconecte a conta em Integrações liberando pages_read_engagement, pages_manage_engagement e pages_show_list, e confira se o usuário administra a página.'
  }
  if (/\b190\b|access token|session/i.test(m)) return 'O token da Meta venceu ou foi trocado. Conecte a conta de novo em Integrações.'
  return m.replace(/access_token=[^&\s]+/g, 'access_token=***').slice(0, 200)
}

async function metaPost(path: string, token: string, body: Record<string, string>) {
  const payload = new URLSearchParams({ ...body, access_token: token })
  const res = await fetch(`${GRAPH}/${path}`, { method: 'POST', body: payload, cache: 'no-store', signal: AbortSignal.timeout(20000) })
  const json: any = await res.json().catch(() => null)
  if (!res.ok || !json || json.error) throw new Error(`Meta API: ${json?.error?.message || `HTTP ${res.status}`}`)
  return json
}

/** Token da pagina: pelo proprio id da pagina e, se a Meta negar, pela lista de paginas do usuario. */
async function pageToken(pageId: string, userToken: string, cache: Map<string, string | null>): Promise<string> {
  const cacheKey = `${userToken}:${pageId}`
  if (cache.has(cacheKey)) { const t = cache.get(cacheKey); if (t) return t; throw new Error('sem token da página') }
  let token: string | null = null
  let failure: unknown
  try { token = (await graph<any>(`${GRAPH}/${pageId}?fields=access_token&access_token=${encodeURIComponent(userToken)}`)).access_token || null } catch (e) { failure = e }
  if (!token) {
    try { token = (await graphAll<any>(`${GRAPH}/me/accounts?fields=id,access_token&limit=100&access_token=${encodeURIComponent(userToken)}`)).find((p) => String(p.id) === pageId)?.access_token || null } catch (e) { failure ??= e }
  }
  cache.set(cacheKey, token)
  if (!token) throw failure ?? new Error('permission: o usuário da conta não administra esta página')
  return token
}

async function moderate(dashboardId: string, s: CommentSettings, status: CommentStatus) {
  const accounts = (await db.execute({ sql: `SELECT account_id, access_token FROM ad_accounts WHERE dashboard_id = ? AND platform = 'meta' AND enabled = 1 AND access_token <> ''`, args: [dashboardId] })).rows as any[]
  const pages = new Map<string, string | null>()
  const seenStories = new Set<string>()
  const errors = new Set<string>()
  const since = Date.now() - LOOKBACK_MS
  let fresh = 0
  for (const acc of accounts) {
    const userToken = unseal(acc.access_token)
    const ads = (await db.execute({
      sql: `SELECT object_id FROM ad_objects WHERE dashboard_id = ? AND level = 'ad' AND account_id = ? AND effective_status = 'ACTIVE' ORDER BY updated_at DESC LIMIT ${MAX_ADS_PER_ACCOUNT}`,
      args: [dashboardId, String(acc.account_id)],
    })).rows.map((r: any) => String(r.object_id))
    if (!ads.length) continue
    const stories = new Map<string, string>()
    try {
      for (let i = 0; i < ads.length; i += 50) {
        const batch = ads.slice(i, i + 50)
        const filter = encodeURIComponent(JSON.stringify([{ field: 'ad.id', operator: 'IN', value: batch }]))
        const page = await graph<{ data?: any[] }>(
          `${GRAPH}/act_${acc.account_id}/ads?filtering=${filter}&fields=id,creative{effective_object_story_id}&limit=50&access_token=${encodeURIComponent(userToken)}`,
        )
        for (const ad of page.data || []) {
          if (ad?.id) stories.set(String(ad.id), String(ad.creative?.effective_object_story_id || ''))
        }
      }
    } catch (e) { errors.add(explain(e)); continue }
    for (const adId of ads) {
      if (fresh >= MAX_NEW_PER_RUN) break
      const story = stories.get(adId) || ''
      const [pageId] = story.split('_')
      if (!pageId || !story.includes('_')) continue
      if (seenStories.has(story)) { status.checked++; continue }
      let token: string
      try { token = await pageToken(pageId, userToken, pages) } catch (e) { errors.add(explain(e)); continue }
      let comments: any[]
      try {
        comments = (await graph<any>(`${GRAPH}/${story}/comments?fields=id,message,from{id,name},created_time,is_hidden&filter=stream&order=reverse_chronological&limit=50&access_token=${encodeURIComponent(token)}`)).data || []
      } catch (e) { errors.add(explain(e)); continue }
      seenStories.add(story)
      status.checked++
      const recent = comments.filter((c) => c?.id && Date.parse(c.created_time) >= since && String(c.from?.id || '') !== pageId)
      if (!recent.length) continue
      const known = new Set((await db.execute({ sql: `SELECT id FROM ad_comments WHERE id IN (SELECT value FROM json_each(?))`, args: [JSON.stringify(recent.map((c) => String(c.id)))] })).rows.map((r: any) => String(r.id)))
      for (const c of recent) {
        const id = String(c.id)
        if (known.has(id)) continue
        const text = String(c.message || '')
        const verdict = classifyComment(text, s)
        let hidden = !!c.is_hidden, replied = false
        try {
          if (verdict.hide && !hidden) { await metaPost(id, token, { is_hidden: 'true' }); hidden = true; status.hidden++ }
          if (verdict.reply) { await metaPost(`${id}/comments`, token, { message: s.replyText }); replied = true; status.replied++ }
        } catch (e) { errors.add(explain(e)); continue }
        await db.execute({
          sql: `INSERT OR IGNORE INTO ad_comments (id, dashboard_id, ad_id, text, author, hidden, replied, reason, created_at) VALUES (?,?,?,?,?,?,?,?,?)`,
          args: [id, dashboardId, adId, text.slice(0, 1000), String(c.from?.name || '').slice(0, 100), hidden ? 1 : 0, replied ? 1 : 0, verdict.hide ?? (replied ? 'pergunta respondida' : ''), new Date(c.created_time).toISOString()],
        })
        fresh++
      }
    }
  }
  status.errors = [...errors].slice(0, 5)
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
  const rows = (await db.execute(`SELECT key FROM settings WHERE key LIKE 'comments:%'`)).rows as any[]
  const out: Record<string, CommentStatus> = {}
  for (const r of rows) {
    const id = String(r.key).slice('comments:'.length)
    try { const s = await runCommentsFor(id); if (s) out[id] = s } catch (e: any) { console.warn('Comentarios:', e?.message) }
  }
  return out
}
