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
  object_story_spec?: { link_data?: MetaCreativeLinkData; video_data?: MetaCreativeVideoData; page_id?: string; instagram_actor_id?: string; instagram_user_id?: string }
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

export interface MetaNamed { id: string; name?: string }

export interface MetaBusinessWithPages extends MetaBusiness {
  owned_pages?: MetaPaging<MetaNamed>
  client_pages?: MetaPaging<MetaNamed>
}

export interface MetaAdAccountInfo { min_daily_budget?: string; business?: MetaBusiness }

export interface MetaMe { id?: string; name?: string; metadata?: { type?: string } }

export interface MetaCreativeRef { actor_id?: string; object_story_spec?: { page_id?: string; instagram_user_id?: string } }

export interface MetaTargeting {
  publisher_platforms?: string[]
  device_platforms?: string[]
  age_range?: number[]
  age_min?: number
  age_max?: number
  geo_locations?: { countries?: string[]; country_groups?: string[] }
  excluded_geo_locations?: { countries?: string[] }
  locales?: number[]
  genders?: (0 | 1 | 2)[]
  targeting_automation?: { advantage_audience?: number | string }
}

export interface MetaAdsetTree {
  id: string
  name?: string
  daily_budget?: string
  bid_strategy?: string
  bid_amount?: string
  promoted_object?: { pixel_id?: string; custom_event_type?: string }
  targeting?: MetaTargeting
  regional_regulated_categories?: string[]
  regional_regulation_identities?: Record<string, string>
  ads?: MetaPaging<{ creative?: MetaCreative }>
}

export interface MetaCampaignTree {
  id: string
  name?: string
  objective?: string
  daily_budget?: string
  lifetime_budget?: string
  bid_strategy?: string
  adsets?: MetaPaging<MetaAdsetTree>
}

export interface MetaAdImage { hash: string; name?: string; width?: number; height?: number; created_time?: string }

export interface MetaAdVideo { id: string; title?: string; length?: number; created_time?: string; status?: { video_status?: string } }

export interface MetaVideoInfo {
  status?: { video_status?: string }
  picture?: string
  thumbnails?: MetaPaging<{ uri?: string; is_preferred?: boolean }>
}

export interface MetaPageToken { id: string; access_token?: string }

export interface MetaPageTokenBusiness extends MetaBusiness {
  owned_pages?: MetaPaging<MetaPageToken>
  client_pages?: MetaPaging<MetaPageToken>
}

export interface MetaComment { id: string; created_time: string; message?: string; from?: { id?: string; name?: string }; [field: string]: unknown }

export interface MetaAccountBilling {
  amount_spent?: string
  spend_cap?: string
  balance?: string
  is_prepay_account?: boolean
  funding_source_details?: { display_string?: string }
}

export interface MetaCopyResult {
  copied_campaign_id?: string
  copied_adset_id?: string
  ad_object_ids?: { copied_id?: string }[]
  id?: string
}
