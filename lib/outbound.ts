import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { db, initDb, newId } from './db'
import { seal, unseal } from './secret-box'

export const HOOK_KINDS = ['telegram', 'discord', 'slack', 'webhook'] as const
export const HOOK_EVENTS = ['venda_aprovada', 'reembolso', 'regra_executada', 'stop_loss'] as const
export type HookKind = (typeof HOOK_KINDS)[number]
export type HookEvent = (typeof HOOK_EVENTS)[number]

function privateIp(ip: string) {
  if (ip.includes(':')) {
    const v = ip.toLowerCase()
    if (v.startsWith('::ffff:')) return privateIp(v.slice(7))
    return v === '::1' || v === '::' || /^f[cd]/.test(v) || /^fe[89ab]/.test(v)
  }
  const [a, b] = ip.split('.').map(Number)
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224
}

/** So https, sem credenciais, sem host interno. Devolve a URL limpa ou lanca com mensagem para a tela. */
export function validateHookUrl(raw: string, kind?: string) {
  let u: URL
  try { u = new URL(raw.trim()) } catch { throw new Error('URL inválida.') }
  if (u.protocol !== 'https:') throw new Error('Use uma URL https.')
  if (u.username || u.password) throw new Error('A URL não pode ter usuário e senha.')
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (!host.includes('.') && !isIP(host)) throw new Error('Host inválido.')
  if (/(^|\.)(localhost|local|internal|lan|home|corp)$/.test(host) || (isIP(host) && privateIp(host))) throw new Error('Endereço interno não é permitido.')
  if (u.port && u.port !== '443') throw new Error('Use a porta padrão (443).')
  if (kind === 'telegram' && host !== 'api.telegram.org') throw new Error('O Telegram usa api.telegram.org.')
  if (kind === 'discord' && !/^(discord|discordapp)\.com$/.test(host)) throw new Error('Use a URL do webhook do Discord.')
  if (kind === 'slack' && host !== 'hooks.slack.com') throw new Error('Use a URL do webhook do Slack.')
  return u.href
}

export async function assertSafePublicUrl(raw: string): Promise<string> {
  const url = validateHookUrl(raw)
  const host = new URL(url).hostname.replace(/^\[|\]$/g, '')
  if (!isIP(host)) {
    const found = await lookup(host, { all: true })
    if (!found.length || found.some((a) => privateIp(a.address))) throw new Error('Endereço interno não é permitido.')
  }
  return url
}

export async function fetchSafePublicBytes(
  raw: string,
  opts: { maxBytes: number; contentPrefix?: string; timeoutMs?: number },
): Promise<{ bytes: Buffer; contentType: string; finalUrl: string }> {
  let current = await assertSafePublicUrl(raw)
  const timeoutMs = opts.timeoutMs ?? 20000
  for (let hop = 0; hop <= 3; hop++) {
    const res = await fetch(current, { redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(timeoutMs) })
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location')
      if (!location || hop === 3) throw new Error('Muitos redirecionamentos ao baixar a mídia.')
      current = await assertSafePublicUrl(new URL(location, current).href)
      continue
    }
    if (!res.ok) throw new Error(`Não foi possível baixar a mídia (HTTP ${res.status}).`)
    const contentType = (res.headers.get('content-type') || '').toLowerCase()
    if (opts.contentPrefix && !contentType.startsWith(opts.contentPrefix.toLowerCase())) {
      throw new Error(`Tipo de arquivo inválido (${contentType || 'desconhecido'}). Esperado: ${opts.contentPrefix}*`)
    }
    const len = Number(res.headers.get('content-length') || 0)
    if (len > opts.maxBytes) throw new Error(`Arquivo maior que o limite permitido (${Math.round(opts.maxBytes / (1024 * 1024))} MB).`)
    const bytes = Buffer.from(await res.arrayBuffer())
    if (!bytes.length) throw new Error('O arquivo baixado está vazio.')
    if (bytes.length > opts.maxBytes) throw new Error(`Arquivo maior que o limite permitido (${Math.round(opts.maxBytes / (1024 * 1024))} MB).`)
    return { bytes, contentType, finalUrl: current }
  }
  throw new Error('Não foi possível baixar a mídia.')
}

export async function sendHook(hook: { kind: string; url: string; chat_id?: string | null }, event: string, payload: Record<string, unknown>, text: string) {
  const url = validateHookUrl(hook.url, hook.kind)
  const host = new URL(url).hostname.replace(/^\[|\]$/g, '')
  if (!isIP(host)) {
    const found = await lookup(host, { all: true })
    if (!found.length || found.some((a) => privateIp(a.address))) throw new Error('Endereço interno não é permitido.')
  }
  const body = hook.kind === 'telegram' ? { chat_id: hook.chat_id, text }
    : hook.kind === 'discord' ? { content: text.slice(0, 1900) }
    : hook.kind === 'slack' ? { text }
    : { event, text, payload, at: new Date().toISOString() }
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(8000) })
  if (!res.ok) throw new Error(`O destino respondeu ${res.status}.`)
}

export const hookText = (event: string, payload: Record<string, unknown>) =>
  [payload.title, payload.body].filter(Boolean).join('\n') || event

/** Dispara os destinos da operacao que escutam o evento. Nunca lanca e nao espera resposta. */
export function dispatchOutbound(dashboardId: string, event: HookEvent, payload: Record<string, unknown>) {
  void (async () => {
    await initDb()
    const r = await db.execute({ sql: `SELECT kind, url, chat_id, events FROM outbound_hooks WHERE dashboard_id = ? AND active = 1`, args: [dashboardId] })
    const text = hookText(event, payload)
    await Promise.all((r.rows as any[]).filter((h) => { try { return JSON.parse(String(h.events)).includes(event) } catch { return false } }).map(async (h) => {
      try { await sendHook({ kind: String(h.kind), url: unseal(String(h.url)), chat_id: h.chat_id ? String(h.chat_id) : null }, event, payload, text) }
      catch (e: any) { console.warn('Webhook de saída:', e?.message) }
    }))
  })().catch((e) => console.warn('Webhook de saída:', e?.message))
}

export async function listHooks(dashboardId: string) {
  await initDb()
  const r = await db.execute({ sql: `SELECT id, kind, name, url, chat_id, events, active FROM outbound_hooks WHERE dashboard_id = ? ORDER BY created_at`, args: [dashboardId] })
  return (r.rows as any[]).map((h) => {
    let host = ''
    try { host = new URL(unseal(String(h.url))).hostname } catch {}
    let events: string[] = []
    try { events = JSON.parse(String(h.events)) } catch {}
    return { id: String(h.id), kind: String(h.kind), name: String(h.name || ''), host, chatId: h.chat_id ? String(h.chat_id) : '', events, active: Number(h.active) === 1 }
  })
}

export async function saveHook(dashboardId: string, input: any) {
  const kind = HOOK_KINDS.find((k) => k === input?.kind)
  if (!kind) throw new Error('Tipo inválido.')
  const events = HOOK_EVENTS.filter((e) => Array.isArray(input.events) && input.events.includes(e))
  if (!events.length) throw new Error('Escolha ao menos um evento.')
  let raw = String(input.url || '').trim()
  if (kind === 'telegram' && raw && !raw.startsWith('http')) raw = `https://api.telegram.org/bot${raw}/sendMessage`
  const url = validateHookUrl(raw, kind)
  const chatId = String(input.chatId || '').trim().slice(0, 64)
  if (kind === 'telegram' && !chatId) throw new Error('Informe o chat_id do Telegram.')
  const id = newId()
  await initDb()
  await db.execute({
    sql: `INSERT INTO outbound_hooks (id, dashboard_id, kind, name, url, chat_id, events) VALUES (?,?,?,?,?,?,?)`,
    args: [id, dashboardId, kind, String(input.name || '').trim().slice(0, 60), seal(url), chatId || null, JSON.stringify(events)],
  })
  return id
}

export async function testHook(dashboardId: string, id: string) {
  await initDb()
  const h: any = (await db.execute({ sql: `SELECT kind, url, chat_id FROM outbound_hooks WHERE dashboard_id = ? AND id = ?`, args: [dashboardId, id] })).rows[0]
  if (!h) throw new Error('Destino não encontrado.')
  await sendHook({ kind: String(h.kind), url: unseal(String(h.url)), chat_id: h.chat_id ? String(h.chat_id) : null }, 'teste', { title: 'Teste do painel', body: 'Este destino está funcionando.' }, 'Teste do painel\nEste destino está funcionando.')
}
