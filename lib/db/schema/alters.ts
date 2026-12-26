import type { Client } from '@libsql/client'

export const addColumns: [table: string, column: string, type: string][] = [
  ['ad_objects', 'budget_cents', 'INTEGER'],
  ['ad_objects', 'daily_budget_cents', 'INTEGER'],
  ['ad_objects', 'lifetime_budget_cents', 'INTEGER'],
  ['ad_objects', 'budget_remaining_cents', 'INTEGER'],
  ['ad_accounts', 'business_id', 'TEXT'],
  ['ad_accounts', 'business_name', 'TEXT'],
  ['ad_accounts', 'account_status', 'INTEGER'],
  // Lance (bid) e estrategia - usados na coluna "Lance" da aba Anuncios.
  ['ad_objects', 'bid_amount_cents', 'INTEGER'],
  ['ad_objects', 'bid_strategy', 'TEXT'],
  ['ad_objects', 'decision', 'TEXT'],
  // Actions da Meta: landing_page_view (Visitas) e initiate_checkout (IC).
  ['ad_insights', 'landing_page_views', 'INTEGER NOT NULL DEFAULT 0'],
  ['ad_insights', 'initiate_checkouts', 'INTEGER NOT NULL DEFAULT 0'],
  // Saldo / Dinheiro em cada conta de anúncio
  ['ad_accounts', 'balance_cents', 'INTEGER'],
  ['ad_accounts', 'funding_source_label', 'TEXT'],
  ['ad_accounts', 'is_prepay', 'INTEGER NOT NULL DEFAULT 0'],
  ['ad_accounts', 'spend_cap_cents', 'INTEGER'],
  ['ad_accounts', 'amount_spent_cents', 'INTEGER'],
  ['ad_accounts', 'billing_threshold_cents', 'INTEGER DEFAULT 0'],
  // Ultimo gasto sincronizado com sucesso: permite recuperar dias perdidos se o sync ficar parado.
  ['ad_accounts', 'insights_synced_at', 'TEXT'],
  /* Moeda em que o gasto desta conta foi gravado. */
  ['ad_accounts', 'spend_currency', 'TEXT'],
  /* Versao dos dados de gasto: ao subir, a conta busca os 90 dias de novo uma vez. */
  // Escolhas do usuario: moeda do gasto no lugar da informada pela Meta e imposto somado a verba.
  ['ad_accounts', 'spend_currency_set', 'TEXT'],
  ['ad_accounts', 'tax_percent', 'REAL NOT NULL DEFAULT 0'],
  ['ad_accounts', 'insights_version', 'INTEGER NOT NULL DEFAULT 0'],
  /* Quando o token da Meta vence (NULL = nao expira ou desconhecido). */
  ['ad_accounts', 'token_expires_at', 'TEXT'],
  ['ad_insights', 'video_3s', 'INTEGER NOT NULL DEFAULT 0'],
  ['ad_insights', 'thruplays', 'INTEGER NOT NULL DEFAULT 0'],
  ['ad_objects', 'url_tags', 'TEXT'],
  // Quando a campanha foi criada na Meta: base da tela de Testes.
  ['ad_objects', 'created_time', 'TEXT'],
  // Pagina de destino (dominio + caminho): liga campanhas novas a oferta das outras com a mesma pagina.
  ['ad_objects', 'landing', 'TEXT'],
  ['ad_objects', 'creative_id', 'TEXT'],
  ['pixels', 'send_page_view', 'INTEGER NOT NULL DEFAULT 1'],
  // 1 = o t.js instala e dispara o pixel no navegador com o mesmo event_id do servidor.
  ['pixels', 'browser_pixel', 'INTEGER NOT NULL DEFAULT 1'],
  // Nulo = pixel geral da operacao / pagina sem oferta.
  ['pixels', 'offer_id', 'TEXT'],
  ['visits', 'offer_id', 'TEXT'],
  // Localizacao e hashes SHA-256 (sem PII crua) para casar venda sem UTM e elevar EMQ.
  ['visits', 'city', 'TEXT'],
  ['visits', 'state', 'TEXT'],
  ['visits', 'zip', 'TEXT'],
  ['visits', 'email_hash', 'TEXT'],
  ['visits', 'phone_hash', 'TEXT'],
  ['events', 'offer_id', 'TEXT'],
  ['capi_queue', 'event_id', 'TEXT'],
  ['capi_queue', 'next_attempt_at', 'TEXT'],
  ['offers', 'status', `TEXT NOT NULL DEFAULT 'active'`],
  // Oferta juntada a outra: some das telas e conta na principal.
  ['offers', 'merged_into', 'TEXT'],
  ['dashboards', 'color', 'TEXT'],
  ['dashboards', 'is_default', 'INTEGER NOT NULL DEFAULT 0'],
  ['orders', 'integration_id', 'TEXT'],
  /* Valores do pedido ficam na moeda da operacao; aqui, o que a plataforma pagou antes da conversao. */
  ['orders', 'original_currency', 'TEXT'],
  ['orders', 'original_net_cents', 'INTEGER'],
  /* Venda ligada a um anuncio a mao: guarda a atribuicao anterior, para desfazer. */
  ['orders', 'manual_link', 'TEXT'],
  /* Pedido principal de um order bump. */
  ['orders', 'parent_id', 'TEXT'],
  /* Despesas: categoria e fim da recorrencia mensal. */
  ['expenses', 'category', `TEXT NOT NULL DEFAULT 'outros'`],
  ['expenses', 'end_date', 'TEXT'],
  /* Moeda da conexao quando a plataforma nao informa. NULL = real. */
  ['api_tokens', 'currency', 'TEXT'],
  ['webhooks', 'currency', 'TEXT'],
  ['orders', 'integration_name', 'TEXT'],
  /* Venda de teste ignorada: status real, para desfazer. */
  ['orders', 'ignored_status', 'TEXT'],
  /* Fase da oferta (teste, analise, pre-escala, escala) e desde quando. */
  ['offers', 'stage', 'TEXT'],
  ['offers', 'stage_since', 'TEXT'],
  // O historico continua dizendo qual regra agiu, mesmo depois de excluida.
  ['rule_runs', 'rule_name', 'TEXT'],
  // Teste A/B dos e-mails de recuperacao: variante sorteada por pedido.
  ['recovery_emails', 'variant', `TEXT NOT NULL DEFAULT 'A'`],
  /* Custos da oferta para break-even: % gateway, % imposto, custo fixo por venda. */
  ['offers', 'fee_percent', 'REAL'],
  ['offers', 'tax_percent', 'REAL'],
  ['offers', 'unit_cost_cents', 'INTEGER'],
]

/** Indices e acertos de dados que dependem das colunas acima. */
export const postStatements = [
  // A Meta so deduplica por 48h; a Hotmart reenvia a mesma venda dias depois (COMPLETE).
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_capi_event ON capi_queue (pixel_id, event_name, event_id)`,
  // Pedidos consultam a fila pelo event_id; linhas antigas so tinham o id dentro do payload.
  `UPDATE OR IGNORE capi_queue SET event_id = json_extract(payload, '$.eventId') WHERE event_id IS NULL AND json_valid(payload)`,
  `CREATE INDEX IF NOT EXISTS idx_capi_event_id ON capi_queue (event_id)`,
  `CREATE INDEX IF NOT EXISTS idx_visits_dash_date ON visits (dashboard_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_visits_fbclid ON visits (dashboard_id, fbclid)`,
  `CREATE INDEX IF NOT EXISTS idx_visits_fbp ON visits (dashboard_id, fbp)`,
  `CREATE INDEX IF NOT EXISTS idx_visits_email_hash ON visits (dashboard_id, email_hash)`,
  `CREATE INDEX IF NOT EXISTS idx_visits_phone_hash ON visits (dashboard_id, phone_hash)`,
  `CREATE INDEX IF NOT EXISTS idx_visits_ip ON visits (dashboard_id, ip, created_at)`,
  // A fila e lida o tempo todo por situacao e horario; a visita, pela sessao.
  `CREATE INDEX IF NOT EXISTS idx_capi_due ON capi_queue (status, next_attempt_at, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_visits_session ON visits (dashboard_id, visitor_id, session_id, created_at)`,
]

/** Reconstroi ad_country quando a PK antiga nao inclui dashboard_id (evita sobrescrita entre operacoes). */
export async function rebuildAdCountry(db: Client) {
  const adCountryCols = (await db.execute(`PRAGMA table_info(ad_country)`)).rows as any[]
  const dashCol = adCountryCols.find((c) => String(c.name) === 'dashboard_id')
  if (dashCol && Number(dashCol.pk) === 0) {
    await db.batch([
      { sql: `DROP TABLE IF EXISTS ad_country_new`, args: [] },
      {
        sql: `CREATE TABLE ad_country_new (
          dashboard_id TEXT NOT NULL,
          ad_account_id TEXT NOT NULL,
          date TEXT NOT NULL,
          country TEXT NOT NULL,
          spend_cents INTEGER NOT NULL DEFAULT 0,
          impressions INTEGER NOT NULL DEFAULT 0,
          clicks INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY (dashboard_id, ad_account_id, date, country)
        )`,
        args: [],
      },
      {
        sql: `INSERT OR IGNORE INTO ad_country_new (dashboard_id, ad_account_id, date, country, spend_cents, impressions, clicks)
              SELECT dashboard_id, ad_account_id, date, country, spend_cents, impressions, clicks FROM ad_country`,
        args: [],
      },
      { sql: `DROP TABLE ad_country`, args: [] },
      { sql: `ALTER TABLE ad_country_new RENAME TO ad_country`, args: [] },
      { sql: `CREATE INDEX IF NOT EXISTS idx_ad_country_dash ON ad_country (dashboard_id, date)`, args: [] },
    ], 'write')
  }
}
