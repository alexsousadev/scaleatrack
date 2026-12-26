export const creativesSchema = [
  /* Imagem e texto do anuncio. O link da Meta vence em poucos dias: expires_at manda renovar. */
  `CREATE TABLE IF NOT EXISTS ad_media (
    dashboard_id TEXT NOT NULL,
    ad_id        TEXT NOT NULL,
    creative_id  TEXT,
    kind         TEXT,                      -- video|image
    media_key    TEXT,                      -- mesmo video ou imagem em anuncios diferentes
    image        TEXT,
    title        TEXT,
    body         TEXT,
    expires_at   INTEGER NOT NULL,
    PRIMARY KEY (dashboard_id, ad_id)
  )`,

  /* Comentarios dos anuncios ja moderados. */
  `CREATE TABLE IF NOT EXISTS ad_comments (
    id           TEXT PRIMARY KEY,
    dashboard_id TEXT NOT NULL,
    ad_id        TEXT NOT NULL,
    text         TEXT NOT NULL DEFAULT '',
    author       TEXT NOT NULL DEFAULT '',
    hidden       INTEGER NOT NULL DEFAULT 0,
    replied      INTEGER NOT NULL DEFAULT 0,
    reason       TEXT NOT NULL DEFAULT '',
    created_at   TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_ad_comments_dash ON ad_comments (dashboard_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS fx_rates (
    base  TEXT NOT NULL,
    quote TEXT NOT NULL,
    date  TEXT NOT NULL,
    rate  REAL NOT NULL,
    PRIMARY KEY (base, quote, date)
  )`,


  /* Etiquetas de angulo/formato por criativo. */
  `CREATE TABLE IF NOT EXISTS creative_tags (
    dashboard_id TEXT NOT NULL,
    creative_key TEXT NOT NULL,
    tag          TEXT NOT NULL,
    PRIMARY KEY (dashboard_id, creative_key, tag)
  )`,
]
