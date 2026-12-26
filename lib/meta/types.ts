/* Formas que a Graph API devolve (so os campos que o painel pede). Valores numericos chegam como texto. */

export interface MetaPaging<T> {
  data: T[]
  paging?: { next?: string; previous?: string; cursors?: { before?: string; after?: string } }
}

export interface MetaAction { action_type: string; value: string }

export interface MetaInsight {
  date_start: string
  date_stop?: string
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
  publisher_platform?: string
  platform_position?: string
  country?: string
  hourly_stats_aggregated_by_advertiser_time_zone?: string
  actions?: MetaAction[]
  video_thruplay_watched_actions?: MetaAction[]
}

export interface MetaCampaign {
  id: string
  name: string
  status: string
  effective_status: string
  created_time?: string
  bid_strategy?: string
  daily_budget?: string
  lifetime_budget?: string
  budget_remaining?: string
}

export interface MetaAdSet {
  id: string
  name: string
  status: string
  effective_status: string
  campaign_id?: string
  bid_amount?: string
  bid_strategy?: string
  daily_budget?: string
  lifetime_budget?: string
  budget_remaining?: string
}

export interface MetaCreativeLinkData {
  link?: string
  name?: string
  message?: string
  image_hash?: string
  child_attachments?: { link?: string }[]
}

export interface MetaCreativeVideoData {
  video_id?: string
  title?: string
  message?: string
  call_to_action?: { value?: { link?: string } }
}

export interface MetaCreative {
  id?: string
  object_type?: string
  video_id?: string
  image_hash?: string
  image_url?: string
  thumbnail_url?: string
  title?: string
  body?: string
  url_tags?: string
  object_story_spec?: { link_data?: MetaCreativeLinkData; video_data?: MetaCreativeVideoData; page_id?: string; instagram_actor_id?: string }
  asset_feed_spec?: {
    link_urls?: { website_url?: string }[]
    videos?: { video_id?: string }[]
    images?: { hash?: string }[]
    titles?: { text?: string }[]
    bodies?: { text?: string }[]
  }
}

export interface MetaAd {
  id: string
  name: string
  status: string
  effective_status: string
  adset_id?: string
  campaign_id?: string
  creative?: MetaCreative
}

export interface MetaGraphAdAccount {
  id?: string
  account_id?: string
  name?: string
  currency?: string
  account_status?: number | string | null
}

export interface MetaBusiness { id: string; name?: string }

export interface MetaPermission { permission: string; status: string }

export interface MetaActivity {
  event_type: string
  translated_event_type?: string
  event_time: string
  object_id?: string
  object_name?: string
  extra_data?: string
}
