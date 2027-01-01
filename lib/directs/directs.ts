import { db, initDb, newId } from '../db'
import { buildMessage, dmVariants, fillName, matchRule, pick, replyVariants, type Incoming, type Rule, type Trigger } from './dm-rules'
import { seal, unseal } from '../auth/secret-box'

export const API = 'https://graph.facebook.com/v27.0'

type Account = { profile_id: string; dashboard_id: string; ig_user_id: string; username: string; token: string }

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

export async function accountsOf(dashboardId: string) {
  await initDb()
  const r = await db.execute({ sql: `SELECT * FROM ig_accounts WHERE dashboard_id = ? ORDER BY username`, args: [dashboardId] })
  return r.rows as unknown as Account[]
}

export type IgAccount = { igId: string; pageId: string; token: string; username: string; name: string; followers: number | null }

/** Assina os avisos na Pagina. Os campos do Instagram sao marcados no painel do app. */
async function subscribePage(a: IgAccount) {
  const subscribe = (fields: string) => call(`${API}/${a.pageId}/subscribed_apps?subscribed_fields=${fields}`, a.token, {})
  await subscribe('comments,messages').catch(() => subscribe('messages,feed'))
}

/** Grava a conta no perfil organico. O token e o da Pagina ligada a ela. */
export async function connectAccount(dashboardId: string, profileId: string, a: IgAccount) {
  await initDb()
  const other = await findAccount('ig_user_id', a.igId)
  if (other && other.profile_id !== profileId) throw new Error(`@${a.username} já está conectada em outro perfil.`)
  await subscribePage(a)
  await db.execute({
    sql: `INSERT OR REPLACE INTO ig_accounts (profile_id, dashboard_id, ig_user_id, username, token) VALUES (?, ?, ?, ?, ?)`,
    args: [profileId, dashboardId, a.igId, a.username, seal(a.token)],
  })
  await db.execute({
    sql: `UPDATE organic_profiles SET handle = ?, name = CASE WHEN name = '' THEN ? ELSE name END,
          followers = COALESCE(?, followers), updated_at = datetime('now') WHERE id = ? AND dashboard_id = ?`,
    args: [a.username, a.name, a.followers, profileId, dashboardId],
  })
}

/**
 * Uma autorizacao conecta todos os perfis cujo @ bate com uma conta liberada.
 * O perfil em que se clicou tambem aceita a conta quando ela e a unica.
 */
export async function connectProfiles(dashboardId: string, profileId: string, accounts: IgAccount[]) {
  await initDb()
  const r = await db.execute({ sql: `SELECT id, handle FROM organic_profiles WHERE dashboard_id = ? AND platform = 'instagram'`, args: [dashboardId] })
  const profiles = (r.rows as any[]).map((p) => ({ id: String(p.id), handle: String(p.handle).toLowerCase() }))
  const found = accounts.map((a) => `@${a.username}`).join(', ')
  if (!accounts.length) throw new Error('Nenhuma conta do Instagram ligada às Páginas autorizadas.')

  const done: string[] = []
  const clicked = profiles.find((p) => p.id === profileId)
  const target = accounts.find((a) => a.username.toLowerCase() === clicked?.handle) ?? (accounts.length === 1 ? accounts[0] : undefined)
  if (clicked && target) {
    await connectAccount(dashboardId, clicked.id, target)
    done.push(target.username)
  }
  for (const p of profiles) {
    const a = accounts.find((x) => x.username.toLowerCase() === p.handle)
    if (!a || p.id === profileId || done.includes(a.username)) continue
    try { await connectAccount(dashboardId, p.id, a); done.push(a.username) } catch (e) { console.error('Direct:', (e as Error).message) }
  }
  if (!target) throw new Error(`Ajuste o @ do perfil para uma destas contas: ${found}.${done.length ? ` Já conectadas: ${done.map((u) => `@${u}`).join(', ')}.` : ''}`)
  return done
}

/** Conecta todas as contas liberadas, criando o perfil organico das que ainda nao tem. */
export async function importProfiles(dashboardId: string, accounts: IgAccount[]) {
  await initDb()
  if (!accounts.length) throw new Error('Nenhuma conta do Instagram ligada às Páginas autorizadas.')
  const r = await db.execute({ sql: `SELECT id, handle FROM organic_profiles WHERE dashboard_id = ? AND platform = 'instagram'`, args: [dashboardId] })
  const byHandle = new Map((r.rows as any[]).map((p) => [String(p.handle).toLowerCase(), String(p.id)]))
  const done: string[] = []
  const failed: string[] = []
  for (const a of accounts) {
    try {
      // Conta ja conectada fica no perfil em que esta, mesmo que o @ tenha sido editado.
      const linked = await findAccount('ig_user_id', a.igId)
      let id = linked?.dashboard_id === dashboardId ? linked.profile_id : byHandle.get(a.username.toLowerCase())
      if (linked && linked.dashboard_id !== dashboardId) throw new Error(`@${a.username} já está conectada em outra operação.`)
      const created = !id
      id ??= newId()
      if (created) {
        await db.execute({
          sql: `INSERT INTO organic_profiles (id, dashboard_id, handle, name) VALUES (?, ?, ?, ?)`,
          args: [id, dashboardId, a.username, a.name],
        })
      }
      try {
        await connectAccount(dashboardId, id, a)
      } catch (e) {
        if (created) await db.execute({ sql: `DELETE FROM organic_profiles WHERE id = ?`, args: [id] })
        throw e
      }
      byHandle.set(a.username.toLowerCase(), id)
      done.push(a.username)
    } catch (e) {
      failed.push(`@${a.username}: ${(e as Error).message}`)
    }
  }
  if (!done.length) throw new Error(failed.join(' '))
  return { done, failed }
}

const pendingKey = (dashboardId: string) => `ig_pending:${dashboardId}`

/** Guarda por 15 minutos o que o Facebook liberou, ate voce escolher. Os tokens ficam cifrados. */
export async function savePending(dashboardId: string, accounts: IgAccount[]) {
  await initDb()
  if (!accounts.length) throw new Error('Nenhuma conta do Instagram ligada às Páginas autorizadas.')
  const value = JSON.stringify({ expires: Date.now() + 15 * 60_000, accounts: seal(JSON.stringify(accounts)) })
  await db.execute({ sql: `INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)`, args: [pendingKey(dashboardId), value] })
}

async function readPending(dashboardId: string): Promise<IgAccount[]> {
  await initDb()
  const r = await db.execute({ sql: `SELECT value FROM settings WHERE key = ?`, args: [pendingKey(dashboardId)] })
  const saved = r.rows.length ? JSON.parse(String((r.rows[0] as any).value)) : null
  return saved && saved.expires > Date.now() ? JSON.parse(unseal(saved.accounts)) : []
}

export async function clearPending(dashboardId: string) {
  await initDb()
  await db.execute({ sql: `DELETE FROM settings WHERE key = ?`, args: [pendingKey(dashboardId)] })
}

/** O que a tela mostra para escolher: sem tokens. */
export async function listPending(dashboardId: string) {
  const [pending, connected] = await Promise.all([readPending(dashboardId), accountsOf(dashboardId)])
  const done = new Set(connected.map((a) => a.ig_user_id))
  return pending
    .map((a) => ({ id: a.igId, username: a.username, name: a.name, connected: done.has(a.igId) }))
    .sort((a, b) => a.username.localeCompare(b.username))
}

export async function importPending(dashboardId: string, ids: string[]) {
  const chosen = (await readPending(dashboardId)).filter((a) => ids.includes(a.igId))
  if (!chosen.length) throw new Error('A escolha expirou. Clique em Importar do Instagram de novo.')
  const result = await importProfiles(dashboardId, chosen)
  await clearPending(dashboardId)
  return result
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

/** Cria, ou altera quando recebe o id. */
export async function saveAutomation(dashboardId: string, input: any, id?: number) {
  await initDb()
  const trigger: Trigger = input?.trigger === 'story' || input?.trigger === 'dm' ? input.trigger : 'comment'
  const keyword = input?.any ? '*' : clean(input?.keyword, 300)
  const dm = clean(input?.dm, 7000)
  const url = clean(input?.buttonUrl, 500)
  const profileId = clean(input?.profileId, 40)
  if (!(await accountsOf(dashboardId)).some((a) => a.profile_id === profileId)) return 'Escolha um perfil conectado.'
  if (!keyword) return 'Informe a palavra-chave.'
  if (!dmVariants(dm).length) return 'Escreva a mensagem.'
  // Limites da Meta: 640 no texto com botao; 1000 bytes na mensagem simples (emoji e acento contam mais de um).
  if (url && dmVariants(dm).some((v) => v.length > 640)) return 'Com botão, cada versão da mensagem pode ter até 640 caracteres.'
  if (!url && dmVariants(dm).some((v) => Buffer.byteLength(v) > 1000)) return 'Cada versão da mensagem pode ter até 1000 caracteres (emojis e acentos contam mais).'
  if (replyVariants(clean(input?.reply, 7000)).some((v) => v.length > 2200)) return 'Cada resposta pode ter até 2200 caracteres.'
  if (url && !URL.canParse(url)) return 'Link inválido.'
  if (url && !url.startsWith('https://')) return 'O link precisa começar com https://.'
  const values = [
    profileId, trigger, keyword, trigger === 'comment' ? clean(input?.mediaId, 40) : '', dm,
    trigger === 'comment' ? clean(input?.reply, 7000) : '', url ? clean(input?.buttonTitle, 20) || 'Abrir' : '', url,
    input?.typos ? 1 : 0,
  ]
  if (id) {
    const r = await db.execute({
      sql: `UPDATE dm_automations SET profile_id = ?, trigger = ?, keyword = ?, media_id = ?, dm = ?, reply = ?,
            button_title = ?, button_url = ?, typos = ? WHERE id = ? AND dashboard_id = ?`,
      args: [...values, id, dashboardId],
    })
    return r.rowsAffected ? null : 'Automação não encontrada.'
  }
  await db.execute({
    sql: `INSERT INTO dm_automations (profile_id, trigger, keyword, media_id, dm, reply, button_title, button_url, typos, dashboard_id)
          VALUES (?,?,?,?,?,?,?,?,?,?)`,
    args: [...values, dashboardId],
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
      ? Promise.resolve()
          .then(() => call<{ data?: any[] }>(`${API}/${acc.ig_user_id}/media?fields=id,caption,thumbnail_url,media_url&limit=24`, unseal(acc.token)))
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
  await deliver(acc, rule, c)
}

/** Envia uma vez por evento. So um envio que deu erro pode ser tentado de novo. */
async function deliver(acc: Account, rule: Rule, c: Incoming) {
  const claim = await db.execute({
    sql: `INSERT OR IGNORE INTO dm_events (event_id, dashboard_id, automation_id, from_id, username, text, status)
          VALUES (?,?,?,?,?,?,'enviando')`,
    args: [c.id, acc.dashboard_id, rule.id, c.fromId, c.username, c.text.slice(0, 500)],
  })
  if (!claim.rowsAffected) {
    const retry = await db.execute({
      sql: `UPDATE dm_events SET status = 'enviando', automation_id = ? WHERE event_id = ? AND status LIKE 'erro%'`,
      args: [rule.id, c.id],
    })
    if (!retry.rowsAffected) return 'Essa pessoa já recebeu.'
  }

  let status = 'enviado'
  try {
    const token = unseal(acc.token)
    const recipient = c.trigger === 'comment' ? { comment_id: c.id } : { id: c.fromId }
    await call(`${API}/${acc.ig_user_id}/messages`, token, { recipient, message: buildMessage(rule, c.username) })
    const reply = fillName(pick(replyVariants(rule.reply)), c.username)
    if (c.trigger === 'comment' && reply) {
      await call(`${API}/${encodeURIComponent(c.id)}/replies`, token, { message: reply }).catch((e) => {
        status = `DM enviada, resposta pública falhou: ${e.message}`
      })
    }
  } catch (e) {
    status = `erro: ${(e as Error).message}`
  }
  await db.execute({ sql: `UPDATE dm_events SET status = ? WHERE event_id = ?`, args: [status, c.id] })
  return status
}

/* ---------- Quem comentou e ainda nao recebeu ---------- */

// A Meta so aceita resposta no direct ate 7 dias depois do comentario.
const WINDOW = 7 * 24 * 60 * 60 * 1000
const COMMENT_FIELDS = 'id,text,username,timestamp,from'

type GraphComment = { id: string; text?: string; username?: string; timestamp?: string; from?: { id?: string; username?: string } }

const asIncoming = (acc: Account, c: GraphComment, mediaId: string): Incoming => ({
  id: String(c.id), trigger: 'comment', text: String(c.text ?? ''), fromId: String(c.from?.id ?? c.username ?? ''),
  username: String(c.username ?? c.from?.username ?? ''), mediaId, ownerId: acc.ig_user_id,
})

const isOwn = (acc: Account, c: Incoming) => c.fromId === acc.ig_user_id || c.username.toLowerCase() === acc.username.toLowerCase()

export async function listMissed(dashboardId: string, profileId: string) {
  const acc = (await accountsOf(dashboardId)).find((a) => a.profile_id === profileId)
  if (!acc) return []
  const rules = (await rulesOf(dashboardId)).filter((r) => r.profile_id === profileId && r.trigger === 'comment' && r.active)
  if (!rules.length) return []
  const json = await call<{ data?: any[] }>(
    `${API}/${acc.ig_user_id}/media?fields=id,permalink,comments.limit(50){${COMMENT_FIELDS}}&limit=25`, unseal(acc.token))
  const found: { id: string; mediaId: string; permalink: string; username: string; text: string; at: string; error: string }[] = []
  for (const media of json.data ?? []) {
    for (const raw of (media.comments?.data ?? []) as GraphComment[]) {
      if (!(Date.parse(raw.timestamp ?? '') > Date.now() - WINDOW)) continue
      const c = asIncoming(acc, raw, String(media.id))
      if (isOwn(acc, c) || !matchRule(rules, c)) continue
      found.push({ id: c.id, mediaId: c.mediaId, permalink: String(media.permalink ?? ''), username: c.username, text: c.text, at: raw.timestamp!, error: '' })
    }
  }
  if (!found.length) return []
  const known = await db.execute({
    sql: `SELECT event_id, status FROM dm_events WHERE event_id IN (SELECT value FROM json_each(?))`,
    args: [JSON.stringify(found.map((f) => f.id))],
  })
  const status = new Map((known.rows as any[]).map((r) => [String(r.event_id), String(r.status)]))
  return found
    .filter((f) => !status.has(f.id) || status.get(f.id)!.startsWith('erro'))
    .map((f) => ({ ...f, error: status.get(f.id) ?? '' }))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
}

/** Botao "Enviar": confere o comentario na Meta antes de mandar. */
export async function sendMissed(dashboardId: string, profileId: string, commentId: string, mediaId: string) {
  const acc = (await accountsOf(dashboardId)).find((a) => a.profile_id === profileId)
  if (!acc) throw new Error('Conta desconectada.')
  const raw = await call<GraphComment>(`${API}/${encodeURIComponent(commentId)}?fields=${COMMENT_FIELDS}`, unseal(acc.token))
  const c = asIncoming(acc, raw, mediaId)
  const rules = (await rulesOf(dashboardId)).filter((r) => r.profile_id === profileId)
  const rule = isOwn(acc, c) ? undefined : matchRule(rules, c)
  if (!rule) throw new Error('Nenhuma automação ligada combina com esse comentário.')
  const status = await deliver(acc, rule, c)
  if (status !== 'enviado' && !status.startsWith('DM enviada')) throw new Error(status)
}
