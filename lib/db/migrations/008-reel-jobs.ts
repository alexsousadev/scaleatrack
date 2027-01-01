import type { Client } from '@libsql/client'

/** Reels programados: o video fica em pedacos no banco so ate ser publicado. */
export async function up(db: Client) {
  await db.execute(`CREATE TABLE IF NOT EXISTS reel_jobs (
    id           TEXT PRIMARY KEY,
    dashboard_id TEXT NOT NULL,
    profile_id   TEXT NOT NULL,
    post_id      TEXT NOT NULL DEFAULT '',
    caption      TEXT NOT NULL DEFAULT '',
    cta_word     TEXT NOT NULL DEFAULT '',
    publish_at   TEXT NOT NULL,             -- ISO em UTC
    planned_date TEXT NOT NULL,             -- dia local de quem programou
    size         INTEGER NOT NULL,
    secret       TEXT NOT NULL,             -- chave do link que a Meta usa para baixar o video
    mime         TEXT NOT NULL DEFAULT 'video/mp4',
    status       TEXT NOT NULL,             -- enviando|agendado|preparando|processando|publicando|publicado|erro
    container_id TEXT NOT NULL DEFAULT '',
    permalink    TEXT NOT NULL DEFAULT '',
    error        TEXT NOT NULL DEFAULT '',
    created_at   TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
  )`)
  await db.execute(`CREATE TABLE IF NOT EXISTS reel_chunks (
    job_id TEXT NOT NULL,
    idx    INTEGER NOT NULL,
    data   BLOB NOT NULL,
    PRIMARY KEY (job_id, idx)
  )`)
}
