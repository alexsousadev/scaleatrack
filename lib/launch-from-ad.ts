import { db, initDb, newId } from './db'
import { CTAS, PRESETS, emptyLaunch, launchFromAdset, withPreset, type LaunchConfig } from './launch'
import { LaunchError, launchAccount } from './launch-meta'
import { GRAPH, graph } from './meta'
import { urlParamsTemplate } from './utm'

const FIELDS = 'name,creative{object_story_spec,url_tags,video_id,image_hash},adset{promoted_object,targeting,daily_budget,bid_strategy,bid_amount,regional_regulated_categories,regional_regulation_identities},campaign{daily_budget,bid_strategy}'

/** Cria um rascunho de escala a partir de um anuncio que ja existe, reaproveitando o video ou a imagem dele na Meta. */
export async function draftFromAd(dashboardId: string, adId: string): Promise<string> {
  await initDb()
  const row: any = (await db.execute({
    sql: `SELECT account_id, campaign_id FROM ad_objects WHERE dashboard_id = ? AND object_id = ? AND platform = 'meta' AND level = 'ad'`,
    args: [dashboardId, adId],
  })).rows[0]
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
  let c: LaunchConfig = {
    ...emptyLaunch(), urlTags: urlParamsTemplate('meta'),
    ...launchFromAdset(ad.campaign || {}, adset),
    name: `Escala - ${String(ad.name || adId)}`.slice(0, 120), accountId: account.id,
    link: String(data.call_to_action?.value?.link || data.link || ''), displayLink: String(data.call_to_action?.value?.link_caption || data.caption || ''),
    message: String(data.message || ''), headline: String((vd ? data.title : data.name) || ''), description: String((vd ? data.link_description : data.description) || ''),
    cta: CTAS.some(([k]) => k === ctaType) ? ctaType : 'LEARN_MORE',
    structure: 'single', budgetLevel: 'campaign',
    ads: [{ id: newId(), name: String(ad.name || 'Anúncio').slice(0, 100), kind: videoId ? 'video' : 'image', ...(videoId ? { videoId } : { hash }) }],
  }

  const offer: any = (await db.execute({
    sql: `SELECT l.offer_id FROM offer_links l JOIN offers o ON o.id = l.offer_id AND o.dashboard_id = l.dashboard_id
          WHERE l.dashboard_id = ? AND l.object_id IN (?, ?) ORDER BY l.level = 'campaign' DESC LIMIT 1`,
    args: [dashboardId, String(row.campaign_id || ''), account.id],
  })).rows[0]
  if (offer) c.offerId = String(offer.offer_id)

  // Espanhol ou mundo todo: usa o formato de pre-escala pronto. O resto mantem o publico e so dobra o orcamento.
  const spanish = c.locales.some((l) => [7, 23].includes(l)) || c.worldwide
  if (spanish) c = withPreset(c, PRESETS.find((p) => p.id === 'es-escala')!, account.currency)
  else c.budgetCents = Math.max(c.budgetCents * 2, emptyLaunch().budgetCents)

  const id = newId()
  await db.execute({ sql: `INSERT INTO launches (id, dashboard_id, name, status, config) VALUES (?,?,?,?,?)`, args: [id, dashboardId, c.name, 'draft', JSON.stringify(c)] })
  return id
}
