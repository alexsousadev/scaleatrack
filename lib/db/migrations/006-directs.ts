import type { Client } from '@libsql/client'

/** Respostas automaticas no direct do Instagram: conta conectada, automacoes e envios. */
export async function up(db: Client) {
  await db.execute(`CREATE TABLE IF NOT EXISTS ig_accounts (
    dashboard_id TEXT PRIMARY KEY,
    ig_user_id   TEXT NOT NULL UNIQUE,
    username     TEXT NOT NULL DEFAULT '',
    token        TEXT NOT NULL,             -- cifrado (secret-box)
    refreshed_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`)
  await db.execute(`CREATE TABLE IF NOT EXISTS dm_automations (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    dashboard_id TEXT NOT NULL,
    trigger      TEXT NOT NULL,             -- comment|story|dm
    keyword      TEXT NOT NULL,             -- lista separada por virgula, ou *
    media_id     TEXT NOT NULL DEFAULT '',
    dm           TEXT NOT NULL,
    reply        TEXT NOT NULL DEFAULT '',
    button_title TEXT NOT NULL DEFAULT '',
    button_url   TEXT NOT NULL DEFAULT '',
    typos        INTEGER NOT NULL DEFAULT 0,
    active       INTEGER NOT NULL DEFAULT 1
  )`)
  await db.execute(`CREATE TABLE IF NOT EXISTS dm_events (
    event_id      TEXT PRIMARY KEY,         -- id do comentario ou da mensagem: um envio por evento
    dashboard_id  TEXT NOT NULL,
    automation_id INTEGER NOT NULL,
    from_id       TEXT NOT NULL,
    username      TEXT NOT NULL DEFAULT '',
    text          TEXT NOT NULL DEFAULT '',
    status        TEXT NOT NULL,
    created_at    TEXT NOT NULL DEFAULT (datetime('now'))
  )`)
}
