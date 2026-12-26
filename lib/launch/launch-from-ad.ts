import { db, initDb, newId } from '../db'
import { typedRows, type DbRow } from '../db/query'
import { CTAS, PRESETS, emptyLaunch, launchFromAdset, withPreset, type LaunchConfig } from './launch'
import { LaunchError, launchAccount, moveImage, moveVideo } from './launch-meta'
import { GRAPH, graph } from '../meta/meta'
import { urlParamsTemplate } from '../tracking/utm'

const FIELDS = 'name,creative{object_story_spec,url_tags,video_id,image_hash},adset{promoted_object,targeting,daily_budget,bid_strategy,bid_amount,regional_regulated_categories,regional_regulation_identities},campaign{daily_budget,bid_strategy}'

/** Cria um rascunho de escala a partir de um anuncio que ja existe, reaproveitando o video ou a imagem dele na Meta. */
export type Destination = { accountId: string; pageId: string; instagramId?: string; pixelId: string }

export const RESEND_MEDIA = '[reenviar mídia] '

/** Com `dest`, o rascunho aponta para outra conta e a midia e recopiada (hash e video_id valem so na conta de origem). */
export async function draftFromAd(dashboardId: string, adId: string): Promise<string> {
  return (await buildDraft(dashboardId, adId)).id
}

export async function buildDraft(dashboardId: string, adId: string, dest?: Destination): Promise<{ id: string; warning?: string }> {
  await initDb()
  const row = typedRows<DbRow>(await db.execute({
    sql: `SELECT account_id, campaign_id FROM ad_objects WHERE dashboard_id = ? AND object_id = ? AND platform = 'meta' AND level = 'ad'`,
    args: [dashboardId, adId],
  }))[0]
  if (!row) throw new LaunchError('Anúncio não encontrado nesta operação.')
  const account = await launchAccount(dashboardId, String(row.account_id))
  const ad = await graph<any>(`${GRAPH}/${encodeURIComponent(adId)}?fields=${FIELDS}&access_token=${encodeURIComponent(account.token)}`)

  const creative = ad.creative || {}
  const story = creative.object_story_spec || {}
  const vd = story.video_data, ld = story.link_data
  if (ld?.child_attachments?.length) throw new LaunchError('Carrossel ainda não pode ser escalado por aqui.')
  const videoId = String(vd?.video_id || creative.video_id || '')
  const hash = String(ld?.image_hash || creative.image_hash || '')
  if (!videoId && !hash) throw new LaunchError('Não consegui ler o vídeo ou a imagem deste anúncio na Meta.')

  const data = vd || ld || {}
  const ctaType = String(data.call_to_action?.type || '')
  const adset = { ...ad.adset, ads: { data: [{ creative }] } }
  const target = dest ? await launchAccount(dashboardId, dest.accountId) : account
  let warning: string | undefined
  let mediaVideo = videoId, mediaHash = hash, adName = String(ad.name || 'Anúncio').slice(0, 100)
  if (dest && target.id !== account.id) {
    const moved = videoId ? await moveVideo(account, target, videoId, adName) : await moveImage(account, target, hash)
    mediaVideo = videoId ? moved || '' : ''
    mediaHash = videoId ? '' : moved || ''
    if (!moved) { warning = 'Não deu para copiar a mídia para a conta nova: reenvie o vídeo ou a imagem no rascunho.'; adName = `${RESEND_MEDIA}${adName}`.slice(0, 100) }
  }
  let c: LaunchConfig = {
    ...emptyLaunch(), urlTags: urlParamsTemplate('meta'),
    ...launchFromAdset(ad.campaign || {}, adset),
    name: `${dest ? 'Migração' : 'Escala'} - ${String(ad.name || adId)}`.slice(0, 120), accountId: target.id,
    link: String(data.call_to_action?.value?.link || data.link || ''), displayLink: String(data.call_to_action?.value?.link_caption || data.caption || ''),
    message: String(data.message || ''), headline: String((vd ? data.title : data.name) || ''), description: String((vd ? data.link_description : data.description) || ''),
    cta: CTAS.some(([k]) => k === ctaType) ? ctaType : 'LEARN_MORE',
    structure: 'single', budgetLevel: 'campaign',
    ads: [{ id: newId(), name: adName, kind: videoId ? 'video' : 'image', ...(mediaVideo ? { videoId: mediaVideo } : {}), ...(mediaHash ? { hash: mediaHash } : {}) }],
  }

  const offer = typedRows<DbRow>(await db.execute({
    sql: `SELECT l.offer_id FROM offer_links l JOIN offers o ON o.id = l.offer_id AND o.dashboard_id = l.dashboard_id
          WHERE l.dashboard_id = ? AND l.object_id IN (?, ?) ORDER BY l.level = 'campaign' DESC LIMIT 1`,
    args: [dashboardId, String(row.campaign_id || ''), account.id],
  }))[0]
  if (offer) c.offerId = String(offer.offer_id)

  // Espanhol ou mundo todo: usa o formato de pre-escala pronto. O resto mantem o publico e so dobra o orcamento.
  const spanish = c.locales.some((l) => [7, 23].includes(l)) || c.worldwide
  if (spanish) c = withPreset(c, PRESETS.find((p) => p.id === 'es-escala')!, target.currency)
  else if (dest && target.currency !== account.currency) c.budgetCents = emptyLaunch().budgetCents
  else c.budgetCents = Math.max(c.budgetCents * (dest ? 1 : 2), emptyLaunch().budgetCents)
  if (dest) { c.pageId = dest.pageId; c.instagramId = dest.instagramId || ''; c.pixelId = dest.pixelId }

  const id = newId()
  await db.execute({ sql: `INSERT INTO launches (id, dashboard_id, name, status, config) VALUES (?,?,?,?,?)`, args: [id, dashboardId, c.name, 'draft', JSON.stringify(c)] })
  return { id, warning }
}
