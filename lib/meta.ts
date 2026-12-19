import { seal } from './secret-box'
import { landingKey } from './attribution'
import { db, initDb, newId } from './db'

const VERSION = process.env.META_API_VERSION || 'v21.0'
export const GRAPH = `https://graph.facebook.com/${VERSION}`

function centsFromMetaBudget(value: unknown) {
  if (value == null || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? Math.round(n) : null
}

type InsightRow = {
  date_start: string
  spend?: string
  impressions?: string
  clicks?: string
  inline_link_clicks?: string
  reach?: string
  account_id?: string
  campaign_id?: string
  campaign_name?: string
  adset_id?: string
  adset_name?: string
  ad_id?: string
  ad_name?: string
  actions?: Array<{ action_type: string; value: string }>
  video_thruplay_watched_actions?: Array<{ action_type: string; value: string }>
}

/*
 * A Meta repete o mesmo evento com varios nomes (pixel, omni, onsite...).
 * Pegamos o primeiro que existir, na ordem, pra nao somar em dobro.
 */
const LANDING_PAGE_VIEW = ['omni_landing_page_view', 'landing_page_view']
const INITIATE_CHECKOUT = ['omni_initiated_checkout', 'offsite_conversion.fb_pixel_initiate_checkout', 'initiate_checkout']

function actionValue(actions: InsightRow['actions'], types: string[]) {
  for (const t of types) {
    const hit = actions?.find((a) => a.action_type === t)
    if (hit) return Number(hit.value) || 0
  }
  return 0
}

export async function graph<T>(url: string): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    let res: Response
    try {
      res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(30000) })
    } catch (e: any) {
      // Queda de rede/timeout. A mensagem nao inclui a URL, que carrega o token.
      if (attempt >= 3) throw new Error(`Meta API sem resposta: ${e?.message || 'falha de rede'}`)
      await new Promise((resolve) => setTimeout(resolve, attempt * 1000))
      continue
    }
    const json: any = await res.json().catch(() => null)
    if (res.ok && json && !json.error) return json as T

    // Falhas temporarias da Meta (is_transient, codigos 1 e 2, HTTP 5xx) costumam passar na segunda tentativa.
    const error = json?.error
    const transient = error?.is_transient || [1, 2].includes(error?.code) || res.status >= 500
    if (!transient || attempt >= 3) {
      throw new Error(`Meta API: ${error?.message || `HTTP ${res.status}`}`)
    }
    await new Promise((resolve) => setTimeout(resolve, attempt * 1000))
  }
}

export async function graphAll<T>(url: string): Promise<T[]> {
  const out: T[] = []
  while (url) {
    const page = await graph<{ data: T[]; paging?: { next?: string } }>(url)
    out.push(...(page.data || []))
    url = page.paging?.next || ''
  }
  return out
}

type Stmt = { sql: string; args: any[] }

/**
 * Grava em lotes. Com Turso remoto cada db.execute e um round-trip de rede;
 * centenas de INSERTs um a um podem estourar o tempo do cron na Vercel.
 */
async function writeBatch(stmts: Stmt[], size = 200) {
  for (let i = 0; i < stmts.length; i += size) {
    await db.batch(stmts.slice(i, i + size), 'write')
  }
  stmts.length = 0
}

/**
 * Puxa gasto por anuncio e por dia. time_increment=1 e o que permite recortar
 * qualquer periodo depois sem pedir de novo pra API.
 */
export async function syncMetaInsights(opts: {
  dashboardId: string
  accountId: string
  accessToken: string
  since: string // YYYY-MM-DD
  until: string
  /** Moeda da conta -> moeda da operacao, pela cotacao do dia. */
  convert: (cents: number, date: string) => number
}) {
  await initDb()
  const { dashboardId, accountId, accessToken, since, until, convert } = opts

  const fields = [
    'spend', 'impressions', 'clicks', 'inline_link_clicks', 'reach', 'actions', 'video_thruplay_watched_actions',
    'account_id', 'campaign_id', 'campaign_name', 'adset_id', 'adset_name', 'ad_id', 'ad_name',
  ].join(',')

  let url =
    `${GRAPH}/act_${accountId}/insights?level=ad&fields=${fields}` +
    `&time_range=${encodeURIComponent(JSON.stringify({ since, until }))}` +
    `&time_increment=1&limit=500&access_token=${encodeURIComponent(accessToken)}`

  let rows = 0
  const stmts: Stmt[] = []
  const seenObjects = new Map<string, { level: string; id: string; name: string; campaignId?: string; adsetId?: string }>()

  while (url) {
    const page = await graph<{ data: InsightRow[]; paging?: { next?: string } }>(url)

    for (const r of page.data || []) {
      if (!r.ad_id) continue
      const cents = convert(Math.round(parseFloat(r.spend || '0') * 100), r.date_start)

      stmts.push({
        sql: `INSERT INTO ad_insights (dashboard_id, platform, date, account_id, campaign_id, adset_id, ad_id,
                                       spend_cents, impressions, clicks, link_clicks, reach,
                                       landing_page_views, initiate_checkouts, video_3s, thruplays, updated_at)
              VALUES (?, 'meta', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
              ON CONFLICT (dashboard_id, platform, ad_id, date) DO UPDATE SET
                spend_cents = excluded.spend_cents,
                impressions = excluded.impressions,
                clicks      = excluded.clicks,
                link_clicks = excluded.link_clicks,
                reach       = excluded.reach,
                landing_page_views = excluded.landing_page_views,
                initiate_checkouts = excluded.initiate_checkouts,
                video_3s    = excluded.video_3s,
                thruplays   = excluded.thruplays,
                updated_at  = datetime('now')`,
        args: [
          dashboardId, r.date_start, accountId, r.campaign_id ?? null, r.adset_id ?? null, r.ad_id,
          cents, Number(r.impressions || 0), Number(r.clicks || 0), Number(r.inline_link_clicks || 0), Number(r.reach || 0),
          actionValue(r.actions, LANDING_PAGE_VIEW), actionValue(r.actions, INITIATE_CHECKOUT),
          actionValue(r.actions, ['video_view']), actionValue(r.video_thruplay_watched_actions, ['video_view']),
        ],
      })
      rows++

      if (r.campaign_id) seenObjects.set(`campaign:${r.campaign_id}`, { level: 'campaign', id: r.campaign_id, name: r.campaign_name || r.campaign_id })
      if (r.adset_id) seenObjects.set(`adset:${r.adset_id}`, { level: 'adset', id: r.adset_id, name: r.adset_name || r.adset_id, campaignId: r.campaign_id })
      seenObjects.set(`ad:${r.ad_id}`, { level: 'ad', id: r.ad_id, name: r.ad_name || r.ad_id, campaignId: r.campaign_id, adsetId: r.adset_id })
    }

    await writeBatch(stmts)
    url = page.paging?.next || ''
  }

  for (const o of seenObjects.values()) {
    stmts.push({
      sql: `INSERT INTO ad_objects (dashboard_id, platform, level, object_id, account_id, campaign_id, adset_id, ad_id, name, updated_at)
            VALUES (?, 'meta', ?, ?, ?, ?, ?, ?, ?, datetime('now'))
            ON CONFLICT (dashboard_id, platform, level, object_id) DO UPDATE SET
              name = excluded.name, campaign_id = excluded.campaign_id, adset_id = excluded.adset_id,
              updated_at = datetime('now')`,
      args: [
        dashboardId, o.level, o.id, accountId, o.campaignId ?? null, o.adsetId ?? null,
        o.level === 'ad' ? o.id : null, o.name,
      ],
    })
  }

  await writeBatch(stmts)
  return { insightRows: rows, objects: seenObjects.size }
}

/** Gasto por hora de cada campanha. Complementar: alimenta so o grafico por horario. */
export async function syncMetaHourly(opts: Parameters<typeof syncMetaInsights>[0]) {
  const { dashboardId, accountId, accessToken, since, until, convert } = opts
  const rows = await graphAll<any>(
    `${GRAPH}/act_${accountId}/insights?level=campaign&fields=campaign_id,spend&breakdowns=hourly_stats_aggregated_by_advertiser_time_zone` +
    `&time_range=${encodeURIComponent(JSON.stringify({ since, until }))}&time_increment=1&limit=500&access_token=${encodeURIComponent(accessToken)}`,
  )
  await writeBatch(rows.flatMap((r) => {
    const hour = parseInt(String(r.hourly_stats_aggregated_by_advertiser_time_zone), 10)
    if (!r.campaign_id || !(hour >= 0 && hour < 24)) return []
    return [{
      sql: `INSERT INTO ad_hourly (dashboard_id, account_id, campaign_id, date, hour, spend_cents) VALUES (?,?,?,?,?,?)
            ON CONFLICT (dashboard_id, campaign_id, date, hour) DO UPDATE SET spend_cents = excluded.spend_cents`,
      args: [dashboardId, accountId, r.campaign_id, r.date_start, hour, convert(Math.round(parseFloat(r.spend || '0') * 100), r.date_start)],
    }]
  }))
}

function adLink(creative: any): string | null {
  const spec = creative?.object_story_spec
  return creative?.asset_feed_spec?.link_urls?.[0]?.website_url || spec?.link_data?.link || spec?.video_data?.call_to_action?.value?.link
    || spec?.link_data?.child_attachments?.[0]?.link || null
}

/** Parametros de URL do anuncio: do campo proprio ou embutidos no link. null = a Meta nao informou. */
function adUrlTags(creative: any): string | null {
  if (!creative) return null
  if (creative.url_tags) return String(creative.url_tags)
  const link = adLink(creative)
  if (!link) return null
  const query = String(link).split('?')[1]
  return query || ''
}

/**
 * Le UTMs e pagina de destino dos anuncios novos ou com criativo trocado. E a consulta mais cara
 * da Meta: pedir tudo a cada sync estourava o limite. landing = '' marca "ja consultado, sem link".
 */
async function syncAdCreatives(dashboardId: string, accountId: string, accessToken: string, maxBatches = 4) {
  const pending = await db.execute({
    sql: `SELECT object_id FROM (
            SELECT object_id, effective_status = 'ACTIVE' AS active,
                   EXISTS (SELECT 1 FROM orders o WHERE o.dashboard_id = ad_objects.dashboard_id AND o.campaign_id = ad_objects.campaign_id) AS sold
            FROM ad_objects WHERE dashboard_id = ? AND platform = 'meta' AND level = 'ad' AND account_id = ?
              AND creative_id IS NOT NULL AND landing IS NULL
            ORDER BY active DESC, sold DESC
          ) LIMIT ?`,
    args: [dashboardId, accountId, maxBatches * 50],
  })
  const ids = (pending.rows as any[]).map((r) => String(r.object_id))
  for (let i = 0; i < ids.length; i += 50) {
    const batch = ids.slice(i, i + 50)
    const filter = encodeURIComponent(JSON.stringify([{ field: 'ad.id', operator: 'IN', value: batch }]))
    const page = await graph<{ data: any[] }>(
      `${GRAPH}/act_${accountId}/ads?filtering=${filter}&fields=id,creative{url_tags,object_story_spec,asset_feed_spec{link_urls}}&limit=50&access_token=${encodeURIComponent(accessToken)}`,
    )
    const found = new Map((page.data || []).map((ad) => [String(ad.id), ad.creative]))
    await writeBatch(batch.map((id) => ({
      sql: `UPDATE ad_objects SET url_tags = ?, landing = ? WHERE dashboard_id = ? AND platform = 'meta' AND level = 'ad' AND account_id = ? AND object_id = ?`,
      args: [adUrlTags(found.get(id)), landingKey(adLink(found.get(id))) ?? '', dashboardId, accountId, id],
    })))
  }
}

/** Busca imagem, tipo e texto dos anuncios pedidos (a tela pede so o que falta ou venceu). */
export async function fetchAdMedia(dashboardId: string, accountId: string, accessToken: string, ids: string[]) {
  // Sem pedir os status, a Meta deixa de fora os anuncios arquivados.
  const statuses = ['ACTIVE', 'PAUSED', 'CAMPAIGN_PAUSED', 'ADSET_PAUSED', 'ARCHIVED', 'PENDING_REVIEW', 'DISAPPROVED', 'PREAPPROVED', 'PENDING_BILLING_INFO', 'IN_PROCESS', 'WITH_ISSUES']
  const filter = encodeURIComponent(JSON.stringify([{ field: 'ad.id', operator: 'IN', value: ids }, { field: 'ad.effective_status', operator: 'IN', value: statuses }]))
  const page = await graph<{ data: any[] }>(
    `${GRAPH}/act_${accountId}/ads?filtering=${filter}&fields=id,creative.thumbnail_width(600).thumbnail_height(600){id,object_type,video_id,image_hash,image_url,thumbnail_url,title,body,object_story_spec,asset_feed_spec}&limit=50&access_token=${encodeURIComponent(accessToken)}`,
  )
  const found = new Map((page.data || []).map((ad) => [String(ad.id), ad.creative]))
  const now = Math.floor(Date.now() / 1000)
  await writeBatch(ids.map((id) => {
    const c = found.get(id)
    const spec = c?.object_story_spec, feed = c?.asset_feed_spec
    const video = c?.video_id || spec?.video_data?.video_id || feed?.videos?.[0]?.video_id
    const image = c?.thumbnail_url || c?.image_url || null
    const expires = parseInt(String(image).match(/[?&]oe=([0-9A-Fa-f]+)/)?.[1] || '', 16)
    return {
      sql: `INSERT INTO ad_media (dashboard_id, ad_id, creative_id, kind, media_key, image, title, body, expires_at) VALUES (?,?,?,?,?,?,?,?,?)
            ON CONFLICT (dashboard_id, ad_id) DO UPDATE SET creative_id = excluded.creative_id, kind = excluded.kind, media_key = excluded.media_key,
              image = excluded.image, title = excluded.title, body = excluded.body, expires_at = excluded.expires_at`,
      args: [
        dashboardId, id, c?.id ?? null, c ? (video || c.object_type === 'VIDEO' ? 'video' : 'image') : null,
        video || c?.image_hash || spec?.link_data?.image_hash || feed?.images?.[0]?.hash || c?.id || null,
        image,
        c?.title || spec?.link_data?.name || spec?.video_data?.title || feed?.titles?.[0]?.text || null,
        c?.body || spec?.link_data?.message || spec?.video_data?.message || feed?.bodies?.[0]?.text || null,
        // Sem data no link, confere de novo em um dia.
        image && expires > now ? expires : now + 86400,
      ],
    }
  }))
}

/** Alteracoes feitas na Meta (orcamento, status, publico, criativo) nos objetos pedidos. */
export async function fetchAdChanges(accountId: string, accessToken: string, objectIds: Set<string>, since: string, until: string) {
  let url = `${GRAPH}/act_${accountId}/activities?fields=event_type,translated_event_type,event_time,object_id,object_name,extra_data&since=${since}&until=${until}&limit=500&access_token=${encodeURIComponent(accessToken)}`
  const out: { at: string; what: string; object: string; from: string | null; to: string | null }[] = []
  for (let i = 0; url && i < 3; i++) {
    const page = await graph<{ data: any[]; paging?: { next?: string } }>(url)
    for (const e of page.data || []) {
      if (!objectIds.has(String(e.object_id)) || !String(e.event_type).startsWith('update_')) continue
      let extra: any = {}
      try { extra = JSON.parse(e.extra_data || '{}') } catch {}
      // Revisao automatica da Meta muda o status sozinha: nao e alteracao de quem anuncia.
      if (/status/.test(e.event_type) && /pend|review|an[aá]lise|process/i.test(`${extra.old_value} ${extra.new_value}`)) continue
      const plain = (v: any) => (typeof v === 'string' && v.length < 60 ? v : null)
      out.push({ at: new Date(e.event_time).toISOString(), what: e.translated_event_type || e.event_type, object: e.object_name || '', from: plain(extra.old_value), to: plain(extra.new_value) })
    }
    url = page.paging?.next || ''
  }
  return out
}

/** Status, hierarquia e orcamento atuais - a API de insights nao devolve isso. */
export async function syncMetaStatuses(opts: { dashboardId: string; accountId: string; accessToken: string }) {
  const { dashboardId, accountId, accessToken } = opts
  let campaignsUrl = `${GRAPH}/act_${accountId}/campaigns?fields=id,name,status,effective_status,created_time,bid_strategy,daily_budget,lifetime_budget,budget_remaining&limit=500&access_token=${encodeURIComponent(accessToken)}`
  let url = `${GRAPH}/act_${accountId}/ads?fields=id,name,status,effective_status,adset_id,campaign_id,creative&limit=500&access_token=${encodeURIComponent(accessToken)}`
  let count = 0
  const stmts: Stmt[] = []
  const startedAt = String((await db.execute(`SELECT datetime('now') AS now`)).rows[0].now)

  while (campaignsUrl) {
    const page = await graph<{ data: any[]; paging?: { next?: string } }>(campaignsUrl)
    for (const campaign of page.data || []) {
      const daily = centsFromMetaBudget(campaign.daily_budget)
      const lifetime = centsFromMetaBudget(campaign.lifetime_budget)
      stmts.push({
        sql: `INSERT INTO ad_objects (
                dashboard_id, platform, level, object_id, account_id, name, status, effective_status,
                bid_strategy, created_time,
                budget_cents, daily_budget_cents, lifetime_budget_cents, budget_remaining_cents, updated_at
              )
              VALUES (?, 'meta', 'campaign', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
              ON CONFLICT (dashboard_id, platform, level, object_id) DO UPDATE SET
                name = excluded.name, status = excluded.status, effective_status = excluded.effective_status,
                bid_strategy = excluded.bid_strategy, created_time = COALESCE(excluded.created_time, ad_objects.created_time),
                budget_cents = excluded.budget_cents, daily_budget_cents = excluded.daily_budget_cents,
                lifetime_budget_cents = excluded.lifetime_budget_cents, budget_remaining_cents = excluded.budget_remaining_cents,
                updated_at = datetime('now')`,
        args: [
          dashboardId, campaign.id, accountId, campaign.name, campaign.status, campaign.effective_status,
          campaign.bid_strategy ?? null, campaign.created_time ?? null,
          daily ?? lifetime, daily, lifetime, centsFromMetaBudget(campaign.budget_remaining),
        ],
      })
      count++
    }
    await writeBatch(stmts)
    campaignsUrl = page.paging?.next || ''
  }

  let adsetsUrl = `${GRAPH}/act_${accountId}/adsets?fields=id,name,status,effective_status,bid_amount,bid_strategy,campaign_id,daily_budget,lifetime_budget,budget_remaining&limit=500&access_token=${encodeURIComponent(accessToken)}`
  while (adsetsUrl) {
    const page = await graph<{ data: any[]; paging?: { next?: string } }>(adsetsUrl)
    for (const adset of page.data || []) {
      const daily = centsFromMetaBudget(adset.daily_budget)
      const lifetime = centsFromMetaBudget(adset.lifetime_budget)
      stmts.push({
        sql: `INSERT INTO ad_objects (
                dashboard_id, platform, level, object_id, account_id, campaign_id, name, status, effective_status,
                bid_amount_cents, bid_strategy,
                budget_cents, daily_budget_cents, lifetime_budget_cents, budget_remaining_cents, updated_at
              )
              VALUES (?, 'meta', 'adset', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
              ON CONFLICT (dashboard_id, platform, level, object_id) DO UPDATE SET
                name = excluded.name, campaign_id = excluded.campaign_id, status = excluded.status,
                effective_status = excluded.effective_status,
                bid_amount_cents = excluded.bid_amount_cents, bid_strategy = excluded.bid_strategy,
                budget_cents = excluded.budget_cents,
                daily_budget_cents = excluded.daily_budget_cents, lifetime_budget_cents = excluded.lifetime_budget_cents,
                budget_remaining_cents = excluded.budget_remaining_cents, updated_at = datetime('now')`,
        args: [
          dashboardId, adset.id, accountId, adset.campaign_id ?? null, adset.name, adset.status, adset.effective_status,
          centsFromMetaBudget(adset.bid_amount), adset.bid_strategy ?? null,
          daily ?? lifetime, daily, lifetime, centsFromMetaBudget(adset.budget_remaining),
        ],
      })
      count++
    }
    await writeBatch(stmts)
    adsetsUrl = page.paging?.next || ''
  }

  while (url) {
    const page = await graph<{ data: any[]; paging?: { next?: string } }>(url)
    for (const ad of page.data || []) {
      stmts.push({
        sql: `INSERT INTO ad_objects (dashboard_id, platform, level, object_id, account_id, campaign_id, adset_id, ad_id, name, status, effective_status, creative_id, updated_at)
              VALUES (?, 'meta', 'ad', ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
              ON CONFLICT (dashboard_id, platform, level, object_id) DO UPDATE SET
                name = excluded.name, status = excluded.status, effective_status = excluded.effective_status,
                url_tags = CASE WHEN ad_objects.creative_id IS excluded.creative_id THEN ad_objects.url_tags END,
                landing = CASE WHEN ad_objects.creative_id IS excluded.creative_id THEN ad_objects.landing END,
                creative_id = excluded.creative_id, updated_at = datetime('now')`,
        args: [dashboardId, ad.id, accountId, ad.campaign_id ?? null, ad.adset_id ?? null, ad.id, ad.name, ad.status, ad.effective_status, ad.creative?.id ?? null],
      })
      count++
    }
    await writeBatch(stmts)
    url = page.paging?.next || ''
  }
  await writeBatch(stmts)

  // A Meta nao lista objetos excluidos/arquivados. Sem isto eles ficariam ACTIVE pra sempre no painel.
  // So chega aqui se todas as paginas foram lidas: qualquer erro acima interrompe antes.
  await db.execute({
    sql: `UPDATE ad_objects SET status = 'ARCHIVED', effective_status = 'ARCHIVED', updated_at = datetime('now')
          WHERE dashboard_id = ? AND platform = 'meta' AND account_id = ?
            AND level IN ('campaign', 'adset', 'ad') AND updated_at < ?
            AND COALESCE(effective_status, '') NOT IN ('ARCHIVED', 'DELETED')`,
    args: [dashboardId, accountId, startedAt],
  })

  // Complementar: sem isto o status e o gasto continuam corretos, entao nao derruba o sync.
  await syncAdCreatives(dashboardId, accountId, accessToken).catch((e) => console.warn('Criativos da Meta:', e?.message))
  return count
}

type MetaAccountSource = 'direct' | 'owned' | 'client'

type MetaAdAccount = {
  accountId: string
  name: string
  currency: string
  accountStatus: number | null
  businessId: string | null
  businessName: string | null
  source: MetaAccountSource
}

type MetaAdAccountImportDiagnostics = {
  businesses: Array<{ id: string; name: string; ownedCount: number; clientCount: number }>
  directCount: number
  ownedCount: number
  clientCount: number
  /** Erros/limitacoes da Meta que antes eram engolidos silenciosamente. */
  warnings: string[]
}

/**
 * Atualiza nome/situacao das contas do token e cadastra as novas como desativadas,
 * igual a importacao manual. Quem decide o que entra no lucro e o usuario.
 */
export async function discoverMetaAccounts(dashboardId: string, accessToken: string) {
  const remote = await graphAll<any>(
    `${GRAPH}/me/adaccounts?fields=account_id,name,currency,account_status&limit=500&access_token=${encodeURIComponent(accessToken)}`,
  )
  await writeBatch(remote.map((a) => ({
    sql: `INSERT INTO ad_accounts (id, dashboard_id, platform, account_id, name, currency, account_status, access_token, enabled)
          VALUES (?, ?, 'meta', ?, ?, ?, ?, ?, 0)
          ON CONFLICT (dashboard_id, platform, account_id) DO UPDATE SET
            name = excluded.name, account_status = excluded.account_status`,
    args: [newId(), dashboardId, a.account_id, a.name || a.account_id, a.currency || 'BRL', a.account_status ?? null, seal(accessToken)],
  })))
}

/** Conta campanhas ativas sem gravar nada (aviso de contas desativadas no painel). */
export async function countActiveMetaCampaigns(accountId: string, accessToken: string) {
  const filter = encodeURIComponent(JSON.stringify(['ACTIVE']))
  const rows = await graphAll<any>(
    `${GRAPH}/act_${accountId}/campaigns?fields=id&effective_status=${filter}&limit=500&access_token=${encodeURIComponent(accessToken)}`,
  )
  return rows.length
}

/** Lista as contas de anuncio do token, pra tela de integracao. */
export async function listMetaAdAccounts(accessToken: string) {
  const result = await listMetaAdAccountsWithDiagnostics(accessToken)
  return result.accounts
}

/** Lista contas e devolve um diagnostico do que a Meta liberou para este token. */
export async function listMetaAdAccountsWithDiagnostics(accessToken: string): Promise<{
  accounts: MetaAdAccount[]
  diagnostics: MetaAdAccountImportDiagnostics
}> {
  const token = encodeURIComponent(accessToken)
  const byAccount = new Map<string, MetaAdAccount>()
  const diagnostics: MetaAdAccountImportDiagnostics = {
    businesses: [],
    directCount: 0,
    ownedCount: 0,
    clientCount: 0,
    warnings: [],
  }

  function addAccount(a: any, business: any | null, source: MetaAccountSource) {
    const rawId = String(a.account_id || a.id || '').replace(/^act_/, '')
    if (!rawId) return
    const prev = byAccount.get(rawId)
    const next = {
      accountId: rawId,
      name: String(a.name || prev?.name || rawId),
      currency: String(a.currency || prev?.currency || 'BRL'),
      accountStatus: a.account_status == null ? prev?.accountStatus ?? null : Number(a.account_status),
      businessId: business?.id ? String(business.id) : prev?.businessId ?? null,
      businessName: business?.name ? String(business.name) : prev?.businessName ?? null,
      source: source === 'direct' && prev ? prev.source : source,
    }
    byAccount.set(rawId, next)
  }

  const fields = 'account_id,name,currency,account_status'
  const direct = await graphAll<any>(`${GRAPH}/me/adaccounts?fields=${fields}&limit=500&access_token=${token}`)
  diagnostics.directCount = direct.length
  direct.forEach((a) => addAccount(a, null, 'direct'))

  // Sem business_management a Meta bloqueia /me/businesses -> nenhuma BM aparece.
  const perms = await graph<{ data: Array<{ permission: string; status: string }> }>(
    `${GRAPH}/me/permissions?access_token=${token}`,
  ).catch(() => ({ data: [] }))
  const granted = new Set(perms.data.filter((p) => p.status === 'granted').map((p) => p.permission))
  if (!granted.has('business_management')) {
    diagnostics.warnings.push(
      'Token sem a permissao business_management: a Meta nao libera a lista de BMs. ' +
        'Gere um novo token marcando business_management (alem de ads_read/ads_management).',
    )
  }

  // Guarda o motivo da falha em vez de devolver [] calado.
  const safe = (label: string, url: string) =>
    graphAll<any>(url).catch((e: Error) => {
      diagnostics.warnings.push(`${label}: ${e.message}`)
      return [] as any[]
    })

  const businesses = await safe('Listar BMs', `${GRAPH}/me/businesses?fields=id,name&limit=200&access_token=${token}`)
  for (const business of businesses) {
    const encodedFields = encodeURIComponent(fields)
    const base = `${GRAPH}/${business.id}`
    const label = `BM ${business.name || business.id}`
    const owned = await safe(`${label} (owned)`, `${base}/owned_ad_accounts?fields=${encodedFields}&limit=500&access_token=${token}`)
    const client = await safe(`${label} (client)`, `${base}/client_ad_accounts?fields=${encodedFields}&limit=500&access_token=${token}`)
    diagnostics.ownedCount += owned.length
    diagnostics.clientCount += client.length
    diagnostics.businesses.push({
      id: String(business.id),
      name: String(business.name || business.id),
      ownedCount: owned.length,
      clientCount: client.length,
    })
    owned.forEach((a) => addAccount(a, business, 'owned'))
    client.forEach((a) => addAccount(a, business, 'client'))
  }

  return {
    accounts: Array.from(byAccount.values()).sort((a, b) => a.name.localeCompare(b.name)),
    diagnostics,
  }
}
