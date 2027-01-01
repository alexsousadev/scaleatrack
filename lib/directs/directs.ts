import { db, initDb } from '../db'
import { buildMessage, matchRule, type Incoming, type Rule, type Trigger } from './dm-rules'
import { seal, unseal } from '../auth/secret-box'

export const HOST = 'https://graph.instagram.com'
export const API = `${HOST}/v27.0`
const WEEK = 7 * 24 * 60 * 60 * 1000

type Account = { profile_id: string; dashboard_id: string; ig_user_id: string; username: string; token: string; refreshed_at: string }

export async function call<T = any>(url: string, token: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  })
  const json = await res.json().catch(() => null)
  if (!res.ok) throw new Error(String(json?.error?.message || `Instagram respondeu ${res.status}`).slice(0, 300))
  return json as T
}

export async function findAccount(column: 'profile_id' | 'ig_user_id', value: string) {
  await initDb()
  const r = await db.execute({ sql: `SELECT * FROM ig_accounts WHERE ${column} = ?`, args: [value] })
  return r.rows[0] as unknown as Account | undefined
}

/** Token de longa duracao vale 60 dias: renova quando passa de uma semana. */
async function freshToken(acc: Account) {
  const token = unseal(acc.token)
  if (Date.now() - Date.parse(`${acc.refreshed_at.replace(' ', 'T')}Z`) < WEEK) return token
  try {
    const url = `${HOST}/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(token)}`
    const next = (await call<{ access_token?: string }>(url, token)).access_token
    if (!next) return token
    await db.execute({
      sql: `UPDATE ig_accounts SET token = ?, refreshed_at = datetime('now') WHERE profile_id = ?`,
      args: [seal(next), acc.profile_id],
    })
    return next
  } catch {
    return token // o atual ainda pode valer; tenta de novo na proxima
  }
}

export async function refreshIgTokens() {
  await initDb()
  for (const acc of (await db.execute(`SELECT * FROM ig_accounts`)).rows as unknown as Account[]) await freshToken(acc)
}

export async function accountsOf(dashboardId: string) {
  await initDb()
  const r = await db.execute({ sql: `SELECT * FROM ig_accounts WHERE dashboard_id = ? ORDER BY username`, args: [dashboardId] })
  return r.rows as unknown as Account[]
}

/** Grava a conta no perfil organico e assina os avisos de comentario e mensagem. */
export async function connectAccount(dashboardId: string, profileId: string, token: string) {
  await initDb()
  const me = await call<{ user_id?: string; username?: string; name?: string; followers_count?: number }>(
    `${API}/me?fields=user_id,username,name,followers_count`, token)
  if (!me.user_id || !me.username) throw new Error('Token sem conta profissional do Instagram.')
  const other = await findAccount('ig_user_id', String(me.user_id))
  if (other && other.profile_id !== profileId) throw new Error(`@${me.username} já está conectada em outro perfil.`)
  await call(`${API}/me/subscribed_apps?subscribed_fields=comments,messages`, token, {})
  await db.execute({
    sql: `INSERT OR REPLACE INTO ig_accounts (profile_id, dashboard_id, ig_user_id, username, token) VALUES (?, ?, ?, ?, ?)`,
    args: [profileId, dashboardId, String(me.user_id), me.username, seal(token)],
  })
  await db.execute({
    sql: `UPDATE organic_profiles SET handle = ?, name = CASE WHEN name = '' THEN ? ELSE name END,
          followers = COALESCE(?, followers), updated_at = datetime('now') WHERE id = ? AND dashboard_id = ?`,
    args: [me.username, me.name ?? '', me.followers_count ?? null, profileId, dashboardId],
  })
  return me.username
}

export async function disconnectAccount(dashboardId: string, profileId: string) {
  await initDb()
  await db.execute({ sql: `DELETE FROM ig_accounts WHERE profile_id = ? AND dashboard_id = ?`, args: [profileId, dashboardId] })
}

/** Perfil excluido: sai a conexao e as automacoes dele. */
export async function removeProfileDirects(dashboardId: string, profileId: string) {
  await disconnectAccount(dashboardId, profileId)
  await db.execute({ sql: `DELETE FROM dm_automations WHERE profile_id = ? AND dashboard_id = ?`, args: [profileId, dashboardId] })
}

const clean = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max)

export async function createAutomation(dashboardId: string, input: any) {
  await initDb()
  const trigger: Trigger = input?.trigger === 'story' || input?.trigger === 'dm' ? input.trigger : 'comment'
  const keyword = input?.any ? '*' : clean(input?.keyword, 300)
  const dm = clean(input?.dm, 640)
  const url = clean(input?.buttonUrl, 500)
  const profileId = clean(input?.profileId, 40)
  if (!(await accountsOf(dashboardId)).some((a) => a.profile_id === profileId)) return 'Escolha um perfil conectado.'
  if (!keyword) return 'Informe a palavra-chave.'
  if (!dm) return 'Escreva a mensagem.'
  if (url && !URL.canParse(url)) return 'Link inválido.'
  if (url && !url.startsWith('https://')) return 'O link precisa começar com https://.'
  await db.execute({
    sql: `INSERT INTO dm_automations (dashboard_id, profile_id, trigger, keyword, media_id, dm, reply, button_title, button_url, typos)
          VALUES (?,?,?,?,?,?,?,?,?,?)`,
    args: [
      dashboardId, profileId, trigger, keyword, trigger === 'comment' ? clean(input?.mediaId, 40) : '', dm,
      trigger === 'comment' ? clean(input?.reply, 300) : '', url ? clean(input?.buttonTitle, 20) || 'Abrir' : '', url,
      input?.typos ? 1 : 0,
    ],
  })
  return null
}

export async function toggleAutomation(dashboardId: string, id: number) {
  await initDb()
  await db.execute({ sql: `UPDATE dm_automations SET active = 1 - active WHERE id = ? AND dashboard_id = ?`, args: [id, dashboardId] })
}

export async function deleteAutomation(dashboardId: string, id: number) {
  await initDb()
  await db.execute({ sql: `DELETE FROM dm_automations WHERE id = ? AND dashboard_id = ?`, args: [id, dashboardId] })
}

async function rulesOf(dashboardId: string) {
  await initDb()
  const r = await db.execute({ sql: `SELECT * FROM dm_automations WHERE dashboard_id = ? ORDER BY id DESC`, args: [dashboardId] })
  return r.rows.map((row: any) => ({ ...row, profile_id: String(row.profile_id), id: Number(row.id), typos: Number(row.typos), active: Number(row.active) })) as (Rule & { profile_id: string })[]
}

/** Automacoes de comentario em vigor, sem filtro de post: usado pela moderacao para nao responder em dobro. */
export async function commentRules(dashboardId: string) {
  if (!(await accountsOf(dashboardId)).length) return []
  return (await rulesOf(dashboardId)).filter((r) => r.trigger === 'comment').map((r) => ({ ...r, media_id: '' }))
}

export async function getDirects(dashboardId: string, profileId = '') {
  const accounts = await accountsOf(dashboardId)
  const acc = accounts.find((a) => a.profile_id === profileId) ?? accounts[0]
  const [automations, events, media] = await Promise.all([
    rulesOf(dashboardId),
    db.execute({ sql: `SELECT * FROM dm_events WHERE dashboard_id = ? ORDER BY created_at DESC LIMIT 50`, args: [dashboardId] }),
    // Miniaturas sao um extra: com a Meta fora do ar a tela continua funcionando.
    acc
      ? freshToken(acc)
          .then((t) => call<{ data?: any[] }>(`${API}/me/media?fields=id,caption,thumbnail_url,media_url&limit=24`, t))
          .then((r) => r.data ?? [])
          .catch(() => [])
      : Promise.resolve([] as any[]),
  ])
  return {
    accounts: accounts.map((a) => ({ profileId: a.profile_id, username: a.username })),
    profileId: acc?.profile_id ?? '', automations, events: events.rows, media }
}

export async function handleIncoming(items: Incoming[]) {
  for (const c of items) {
    try {
      await handleOne(c)
    } catch (e) {
      console.error('Direct:', (e as Error).message)
    }
  }
}

async function handleOne(c: Incoming) {
  const acc = await findAccount('ig_user_id', c.ownerId)
  // Ignora o que vem da propria conta, senao a resposta publica dispara a regra de novo.
  if (!acc || c.fromId === acc.ig_user_id) return
  const rule = matchRule((await rulesOf(acc.dashboard_id)).filter((r) => r.profile_id === acc.profile_id), c)
  if (!rule) return
  // Em Story e DM, a mesma automacao so volta a responder a mesma pessoa depois de 24 h.
  if (c.trigger !== 'comment') {
    const recent = await db.execute({
      sql: `SELECT 1 FROM dm_events WHERE automation_id = ? AND from_id = ? AND created_at > datetime('now', '-1 day')`,
      args: [rule.id, c.fromId],
    })
    if (recent.rows.length) return
  }
  const claim = await db.execute({
    sql: `INSERT OR IGNORE INTO dm_events (event_id, dashboard_id, automation_id, from_id, username, text, status)
          VALUES (?,?,?,?,?,?,'enviando')`,
    args: [c.id, acc.dashboard_id, rule.id, c.fromId, c.username, c.text.slice(0, 500)],
  })
  if (!claim.rowsAffected) return

  let status = 'enviado'
  try {
    const token = await freshToken(acc)
    const recipient = c.trigger === 'comment' ? { comment_id: c.id } : { id: c.fromId }
    await call(`${API}/${acc.ig_user_id}/messages`, token, { recipient, message: buildMessage(rule, c.username) })
    if (c.trigger === 'comment' && rule.reply) {
      await call(`${API}/${encodeURIComponent(c.id)}/replies`, token, { message: rule.reply }).catch((e) => {
        status = `DM enviada, resposta pública falhou: ${e.message}`
      })
    }
  } catch (e) {
    status = `erro: ${(e as Error).message}`
  }
  await db.execute({ sql: `UPDATE dm_events SET status = ? WHERE event_id = ?`, args: [status, c.id] })
}
