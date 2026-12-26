/* Linhas das tabelas principais (ver lib/db/schema). Colunas anuladas por ALTER ficam opcionais. */
type Nullable<T> = T | null

export interface DashboardRow { id: string; name: string; currency: string; tz_offset: number; view_type: string; created_at: string }

export interface SettingRow { key: string; value: string }

export interface NotificationRow {
  id: number; dashboard_id: string; dedupe_key: string; kind: string; title: string; body: string; silent: number; created_at: string
}

export interface ShareLinkRow {
  id: string; dashboard_id: string; token_hash: string; kind: string; month: string; offer_id: Nullable<string>
  hide_name: number; expires_at: string; revoked: number; views: number; created_at: string
}

export interface OrderRow {
  id: string; dashboard_id: string; platform: string; external_id: string; status: string
  payment_method: Nullable<string>; installments: Nullable<number>; is_recurring: number; sale_type: string
  customer_name: Nullable<string>; customer_email: Nullable<string>; customer_phone: Nullable<string>
  customer_doc: Nullable<string>; customer_country: Nullable<string>; customer_ip: Nullable<string>
  currency: string; gross_cents: number; net_cents: number; gateway_fee_cents: number; tax_cents: number; cost_cents: number
  src: Nullable<string>; sck: Nullable<string>
  utm_source: Nullable<string>; utm_medium: Nullable<string>; utm_campaign: Nullable<string>; utm_content: Nullable<string>; utm_term: Nullable<string>
  traffic_source: Nullable<string>; account_id: Nullable<string>; campaign_id: Nullable<string>; adset_id: Nullable<string>; ad_id: Nullable<string>
  visitor_id: Nullable<string>; fbp: Nullable<string>; fbc: Nullable<string>
  created_at: string; approved_at: Nullable<string>; refunded_at: Nullable<string>; updated_at: string; raw: Nullable<string>
  integration_id: Nullable<string>; integration_name: Nullable<string>; original_currency: Nullable<string>; original_net_cents: Nullable<number>
  manual_link: Nullable<string>; parent_id: Nullable<string>; ignored_status: Nullable<string>
}

export interface OrderItemRow {
  id: string; order_id: string; dashboard_id: string; product_id: Nullable<string>; product_name: string
  plan_name: Nullable<string>; quantity: number; price_cents: number; is_bump: number
}

export interface ProductCostRow { dashboard_id: string; product_name: string; cost_cents: number; tax_percent: number }

export interface ExpenseRow { id: string; dashboard_id: string; name: string; amount_cents: number; kind: string; date: Nullable<string>; created_at: string }

export interface CalendarEventRow {
  id: string; dashboard_id: string; title: string; date: string; end_date: Nullable<string>; lead_days: number; note: Nullable<string>; created_at: string
}

export interface OfferRow {
  id: string; dashboard_id: string; name: string; products: string; page_url: Nullable<string>
  checkout_platform: Nullable<string>; checkout_links: string; done_steps: string; created_at: string
  status: string; merged_into: Nullable<string>; stage: Nullable<string>; stage_since: Nullable<string>
  fee_percent: Nullable<number>; tax_percent: Nullable<number>; unit_cost_cents: Nullable<number>
}

export interface OfferRefRow {
  id: string; dashboard_id: string; offer_id: string; kind: string; url: Nullable<string>; body: string; tags: string; created_at: string
}

export interface OfferNoteRow { id: string; dashboard_id: string; offer_id: Nullable<string>; date: string; text: string; created_at: string }

export interface VisitRow {
  id: string; dashboard_id: string; visitor_id: string; session_id: string; landing_url: Nullable<string>; referrer: Nullable<string>
  src: Nullable<string>; sck: Nullable<string>
  utm_source: Nullable<string>; utm_medium: Nullable<string>; utm_campaign: Nullable<string>; utm_content: Nullable<string>; utm_term: Nullable<string>
  fbclid: Nullable<string>; gclid: Nullable<string>; ttclid: Nullable<string>; fbp: Nullable<string>; fbc: Nullable<string>
  ip: Nullable<string>; user_agent: Nullable<string>; country: Nullable<string>; created_at: string
  offer_id: Nullable<string>; city: Nullable<string>; state: Nullable<string>; zip: Nullable<string>
}

export interface EventRow {
  id: string; dashboard_id: string; visitor_id: Nullable<string>; session_id: Nullable<string>; type: string; url: Nullable<string>
  value_cents: number; currency: Nullable<string>; event_id: Nullable<string>; payload: Nullable<string>; created_at: string
}

export interface CapiQueueRow {
  id: string; dashboard_id: string; pixel_id: string; event_name: string; payload: string; status: string
  attempts: number; last_error: Nullable<string>; created_at: string; sent_at: Nullable<string>
}

export interface PixelRow {
  id: string; dashboard_id: string; offer_id: Nullable<string>; name: string; type: string
  send_purchase_type: string; send_value_type: string; send_ip_rule: string
  send_initiate_checkout: number; ic_detection_type: Nullable<string>; ic_detection_value: Nullable<string>
  send_lead: number; lead_detection_value: Nullable<string>
  send_add_to_cart: number; atc_detection_type: Nullable<string>; atc_detection_value: Nullable<string>
  allowed_domain: Nullable<string>; send_page_view: number; browser_pixel: number; enabled: number; created_at: string
}

export interface PixelTargetRow { id: string; pixel_id: string; platform_pixel_id: string; name: Nullable<string>; capi_token: Nullable<string>; test_code: Nullable<string> }

export interface WebhookRow { id: string; dashboard_id: string; name: string; platform: string; enabled: number; secret: Nullable<string>; created_at: string }

export interface ApiTokenRow {
  id: string; dashboard_id: string; name: string; platform: string; token: string; enabled: number; last_used_at: Nullable<string>; created_at: string
}

export interface AdAccountRow {
  id: string; dashboard_id: string; platform: string; profile_id: Nullable<string>; profile_name: Nullable<string>
  business_id: Nullable<string>; business_name: Nullable<string>; account_id: string; name: Nullable<string>
  currency: string; account_status: Nullable<number>; access_token: Nullable<string>; enabled: number; created_at: string
}

export interface AdObjectRow {
  dashboard_id: string; platform: string; level: string; object_id: string; account_id: string
  campaign_id: Nullable<string>; adset_id: Nullable<string>; ad_id: Nullable<string>; name: string
  status: Nullable<string>; effective_status: Nullable<string>
  budget_cents: Nullable<number>; daily_budget_cents: Nullable<number>; lifetime_budget_cents: Nullable<number>; budget_remaining_cents: Nullable<number>
  updated_at: string
}

export interface RuleRow {
  id: string; dashboard_id: string; offer_id: string; name: string; config: string; enabled: number; live: number
  last_run_at: Nullable<string>; last_result: Nullable<string>; started_at: string; created_at: string
}

export interface RuleRunRow {
  id: number; rule_id: string; dashboard_id: string; offer_id: string; object_id: string; object_name: string
  action: string; result: string; detail: string; released: number; created_at: string
}

export interface StopLossRow {
  id: string; dashboard_id: string; scope: string; target_id: string; max_loss_cents: number; action: string
  active: number; last_fired_on: Nullable<string>; created_at: string
}
