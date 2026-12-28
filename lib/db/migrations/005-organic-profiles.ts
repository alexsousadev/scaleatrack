import type { Client } from '@libsql/client'

/** Perfis organicos (Instagram etc.) e a fila de reels de cada um. */
export async function up(db: Client) {
  await db.execute(`CREATE TABLE IF NOT EXISTS organic_profiles (
    id              TEXT PRIMARY KEY,
    dashboard_id    TEXT NOT NULL,
    handle          TEXT NOT NULL,
    name            TEXT NOT NULL DEFAULT '',
    niche           TEXT NOT NULL DEFAULT '',
    platform        TEXT NOT NULL DEFAULT 'instagram',
    language        TEXT NOT NULL DEFAULT 'pt-BR',
    status          TEXT NOT NULL DEFAULT 'criando',
    product         TEXT NOT NULL DEFAULT '',
    price_cents     INTEGER NOT NULL DEFAULT 0,
    bio_link        TEXT NOT NULL DEFAULT '',
    organic_link_id TEXT,
    followers       INTEGER NOT NULL DEFAULT 0,
    notes           TEXT NOT NULL DEFAULT '',
    folder          TEXT NOT NULL DEFAULT '',
    created_at      TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
  )`)
  await db.execute(`CREATE INDEX IF NOT EXISTS idx_organic_profiles_dash ON organic_profiles (dashboard_id)`)
  await db.execute(`CREATE TABLE IF NOT EXISTS organic_posts (
    id           TEXT PRIMARY KEY,
    dashboard_id TEXT NOT NULL,
    profile_id   TEXT NOT NULL,
    code         TEXT NOT NULL DEFAULT '',
    title        TEXT NOT NULL,
    cta_word     TEXT NOT NULL DEFAULT '',
    status       TEXT NOT NULL DEFAULT 'ideia',
    script_path  TEXT NOT NULL DEFAULT '',
    video_path   TEXT NOT NULL DEFAULT '',
    post_url     TEXT NOT NULL DEFAULT '',
    planned_date TEXT,
    posted_at    TEXT,
    views        INTEGER NOT NULL DEFAULT 0,
    comments     INTEGER NOT NULL DEFAULT 0,
    saves        INTEGER NOT NULL DEFAULT 0,
    notes        TEXT NOT NULL DEFAULT '',
    created_at   TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
  )`)
  await db.execute(`CREATE INDEX IF NOT EXISTS idx_organic_posts_profile ON organic_posts (dashboard_id, profile_id)`)
}
