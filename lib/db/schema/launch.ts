export const launchSchema = [
  /* Campanhas montadas no painel. status: template|draft|partial|publishing|done. result guarda o que ja foi criado na Meta. */
  `CREATE TABLE IF NOT EXISTS launches (
    id           TEXT PRIMARY KEY,
    dashboard_id TEXT NOT NULL,
    name         TEXT NOT NULL,
    status       TEXT NOT NULL DEFAULT 'draft',
    config       TEXT NOT NULL,
    result       TEXT NOT NULL DEFAULT '{}',
    updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_launches_dash ON launches (dashboard_id, updated_at)`,
]
