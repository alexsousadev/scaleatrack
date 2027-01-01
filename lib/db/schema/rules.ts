export const rulesSchema = [
  /* Regras automaticas. live = 0: so registra o que faria. started_at: quando foi ligada, para a regra de horario fixo. */
  `CREATE TABLE IF NOT EXISTS rules (
    id           TEXT PRIMARY KEY,
    dashboard_id TEXT NOT NULL,
    offer_id     TEXT NOT NULL DEFAULT '',         -- vazio = todas as ofertas
    name         TEXT NOT NULL,
    config       TEXT NOT NULL,
    enabled      INTEGER NOT NULL DEFAULT 1,
    live         INTEGER NOT NULL DEFAULT 0,
    last_run_at  TEXT,
    last_result  TEXT,
    started_at   TEXT NOT NULL,
    created_at   TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_rules_dash ON rules (dashboard_id, enabled)`,
  /* result: done|simulated|skipped|failed. released = 1: a pessoa mexeu depois, a regra nao reativa mais. */
  `CREATE TABLE IF NOT EXISTS rule_runs (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    rule_id      TEXT NOT NULL,
    dashboard_id TEXT NOT NULL,
    offer_id     TEXT NOT NULL DEFAULT '',
    object_id    TEXT NOT NULL,
    object_name  TEXT NOT NULL,
    action       TEXT NOT NULL,
    result       TEXT NOT NULL,
    detail       TEXT NOT NULL DEFAULT '',
    released     INTEGER NOT NULL DEFAULT 0,
    created_at   TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_rule_runs_rule ON rule_runs (rule_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_rule_runs_object ON rule_runs (dashboard_id, object_id)`,
  /* Sugestoes da IA (MCP): nada vai para a Meta ate a pessoa aprovar. kind: pause|activate|budget|draft; status: pending|approved|rejected|failed. */
  `CREATE TABLE IF NOT EXISTS ai_suggestions (
    id           TEXT PRIMARY KEY,
    dashboard_id TEXT NOT NULL,
    kind         TEXT NOT NULL,
    object_id    TEXT NOT NULL DEFAULT '',
    payload      TEXT NOT NULL DEFAULT '{}',
    reason       TEXT NOT NULL DEFAULT '',
    status       TEXT NOT NULL DEFAULT 'pending',
    created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    decided_at   TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_ai_suggestions_dash ON ai_suggestions (dashboard_id, status, created_at)`,

  /* Stop-loss global por oferta ou conta. */
  `CREATE TABLE IF NOT EXISTS stop_losses (
    id           TEXT PRIMARY KEY,
    dashboard_id TEXT NOT NULL,
    scope        TEXT NOT NULL,
    target_id    TEXT NOT NULL,
    max_loss_cents INTEGER NOT NULL,
    action       TEXT NOT NULL DEFAULT 'pause',
    active       INTEGER NOT NULL DEFAULT 1,
    last_fired_on TEXT,
    created_at   TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
]
