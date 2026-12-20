# Napkin Runbook

## Curation Rules
- Re-prioritize on every read.
- Keep only recurring, high-value guidance. Max 10 items per category.
- Every item needs a "Do instead".

## Meta Graph API
1. **[2026-10-11] BMs somem quando o token nao tem `business_management`**
   `/me/businesses` retorna `(#100) Missing Permission` e o campo `business` em adaccounts tambem e bloqueado.
   Do instead: checar `/me/permissions` primeiro; gerar token com `ads_read` + `ads_management` + `business_management`.
2. **[2026-10-11] Token do `.env.local` e de um usuario "scaletrack" (provavel System User)**
   System User so enxerga ativos atribuidos a ele dentro da propria BM.
   Do instead: para puxar TODAS as BMs, usar token de usuario pessoal (long-lived) ou atribuir as contas ao System User.
3. **[2026-10-11] Nunca usar `.catch(() => [])` nas chamadas da Graph API**
   Esconde o motivo real (permissao, rate limit). Do instead: empurrar a mensagem em `diagnostics.warnings` (ver `lib/meta.ts`).
4. **[2026-10-11] Writes no Turso remoto: sempre em lote**
5. **[2026-10-11] Saldo das contas Meta: pre-pago vs pos-pago**
   - Pré-pago: saldo disponível vem em `funding_source_details.display_string`. Quando <= R$ 20,00, destacar em vermelho para recarga imediata.
   - Pós-pago: campo `balance` da Graph API é o saldo devedor/gasto acumulado da fatura atual; `spend_cap` é o limite de gastos fixado.
   - Billing Threshold ("Seu saldo chegar a R$ X"): a Meta depreciou `adspaymentcycle` na Graph API pública. O threshold deve ser armazenado em `billing_threshold_cents` com edição rápida inline no dashboard.
   Do instead: guardar `is_prepay`, `spend_cap_cents`, `amount_spent_cents` e `billing_threshold_cents` em `ad_accounts` e exibir gasto acumulado vs limite no pós-pago.

## Dashboard & Funil
1. **[2026-10-11] Funil de Conversao Meta Ads (Cliques -> Visitas -> IC -> Vendas Inic -> Vendas Apr)**
   Quando o pixel ainda nao tiver registrado todos os page views/ICs de landing page externa, utilizar `link_clicks` ou `clicks * 0.85` e pedidos totais para manter taxas de drop coerentes e visiveis.
   Do instead: consolidar `ad_insights`, `visits`, `events` e `orders` em um unico payload `funnel`.
2. **[2026-10-11] Alerta de Saldo Baixo em Ads**
   Contas pré-pagas com R$ 20 ou menos correm risco de pausa de veiculação na Meta.
   Do instead: acionar badge `⚠️ Saldo Baixo` com borda e texto vermelho quando `balance_cents <= 2000`.


## Aba Anuncios
1. **[2026-10-11] Campanha ativa sem gasto/venda no periodo nao aparecia**
   `getAdObjects` montava ids so de `orders` + `ad_insights`.
   Do instead: incluir objetos `ACTIVE` de `ad_objects` de contas `enabled = 1` (ja feito em `lib/metrics.ts`).
2. **[2026-10-11] Banco parado em 26/09 = cron de sync nao rodando em producao**
   Do instead: checar `MAX(date)` em `ad_insights`; ver se o cron da Vercel esta ativo (`*/30` exige plano Pro).
3. **[2026-10-11] Personalizacao de colunas da tabela de anuncios**
   Suporta todas as metricas (Lance, Gasto, Vendas, Margem, CPA, ARPU, Custo por IC, CPC, CTR, CPM, Impressoes, Cliques, Visitas, IC, % IC, IDs).
   Do instead: guardar selecao de colunas no localStorage (`scaletrack_ad_columns_v2`).
4. **[2026-10-15] Cliques vs Cliques no link em métricas de anúncio**
   A Meta reporta `clicks` (interações totais) e `link_clicks` (cliques de destino). Usar `clicks` inflava o volume e barateava o CPC artificialmente.
   Do instead: basear Cliques, CPC, CTR e Connect em `link_clicks` (via `adClickMetrics` em `lib/ad-click-metrics.ts`).
5. **[2026-10-15] Coluna decision em ad_objects para vereditos manuais**
   Permite persistir sugestões/decisões de cada campanha ('Pausar', 'Observar', 'Manter') e exibir na coluna Veredito.
   Do instead: persistir em `ad_objects.decision` e usar em `verdict(r)` na UI.
6. **[2026-12-16] Campanha ACTIVE no banco que nao existe mais na Meta**
   A Graph API omite excluidos/arquivados, entao o upsert nunca os corrige.
   Do instead: apos listar tudo, marcar como ARCHIVED o que nao voltou (`syncMetaStatuses`).
7. **[2026-12-19] Contas desativadas (`enabled = 0`) nao sao consultadas nem avisadas no sync da Meta** — Do instead: nao chamar Graph API nem exibir banner para contas desativadas (removido por decisao do usuario e para poupar rate limit).

## Rastreamento
1. **[2026-12-16] Hotmart devolve src/sck/xcod em `data.purchase.origin`, nao em `tracking`**
   O `sck` costuma trazer `FBhQwK21wXxR<campanha>hQwK21wXxR<conjunto>hQwK21wXxR<anuncio>hQwK21wXxR<posicao>`.
   Do instead: ler via `unpackTrackingCode` (`lib/attribution.ts`).
2. **[2026-12-16] Wiapy cola `::<fbclid>::` no fim das UTMs**
   Do instead: separar com `splitUtmSuffix` antes de extrair o id.
3. **[2026-12-16] `sendBeacon` com `application/json` entre dominios e bloqueado**
   Do instead: enviar como `text/plain` (o `req.json()` le igual).
4. **[2026-12-16] `created_at` de visitas/eventos deve ser ISO**
   `datetime('now')` usa espaco no lugar do `T` e some do filtro do dia.

## Interface
1. **[2026-12-16] Estilos compartilhados**
   Do instead: usar `.btn`, `.field`, `.card`, `.tabs/.tab`, `.chip` (`app/globals.css`) e `Modal`, `Table`, `CardGroup`, `Loading`, `Empty` (`app/components/ui.tsx`); sem cores em hex nas telas.
2. **[2026-12-16] "User request limit reached" na Meta**
   Do instead: nao disparar sync por carregamento de pagina; o ultimo horario fica em `localStorage`.

## Deploy & Servidores (Hostinger / Vercel)
1. **[2026-10-11] Hostinger / Ambientes sem GLIBC 2.29 com Next.js**
   `next.config.ts` falha com `ERR_MODULE_NOT_FOUND` e `GLIBC_2.29 not found` no bundler nativo.
   Do instead: usar `next.config.mjs` com ES modules (`import.meta.url`) e build webpack.
2. **[2026-10-11] Deploy na Vercel falha silenciosamente se crons violam plano Hobby**
   Crons com `*/30` ou `*/5` causam `Deployment failed` imediato com redirect para `cron-jobs/usage-and-pricing`. A Vercel congela o build antigo no ar.
   Do instead: no plano Hobby usar `0 6 * * *` (1x ao dia) e disparar syncs adicionais externamente ou manualmente.
3. **[2026-10-11] Hostinger build output: No output directory found after build**
   A Hostinger vem por padrão com "Diretório de saída: dist" (para Vite/React). O Next.js gera a saída em `.next`.
   Do instead: alterar "Diretório de saída" de `dist` para `.next` nas configurações de compilação da Hostinger.
4. **[2026-10-12] Hostinger Web Apps tela branca (porta fixa em `package.json` e gerenciador)**
   `next start -p 3210` impede o proxy reverso da Hostinger de mapear a aplicação (espera porta 3000 ou `$PORT`), e `pnpm` sem lockfile causa falhas silenciosas.
   Do instead: usar `"start": "next start"` no `package.json` e selecionar gerenciador `npm` com comando `npm run build` no painel.

## Seguranca
1. **[2026-10-12] Rotas /api/cron/* falham abertas se CRON_SECRET ausente**
   `if (process.env.CRON_SECRET && ...)` ignora a verificacao quando nao configurado.
   Do instead: fail-closed (`if (!process.env.CRON_SECRET || ...) return 401`).
2. **[2026-10-12] Open Redirect em /login via URLs protocolo-relativas (//)**
   `next.startsWith('/')` permite redirects externos como `//attacker.com`.
   Do instead: verificar `next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\')`.

## Debug rapido
1. **Testar token direto via curl**
   Do instead: `set -a; source .env.local; set +a` e `curl graph.facebook.com/$V/me/permissions?access_token=$META_ACCESS_TOKEN`.


- Moeda: valores no banco ficam sempre na moeda da operação. Vendas passam por `convertOrder` (lib/orders.ts), gasto da Meta por `converter` (lib/fx.ts). Hotmart paga em USD e já manda a conversão em `commissions[].currency_conversion`.
- Order bump da Hotmart: pedido separado. `is_order_bump` vem true também no principal; só o bump tem `parent_purchase_transaction`. Ligado por `orders.parent_id` e não conta como outra venda.
- Subir `INSIGHTS_VERSION` (lib/meta-sync.ts) faz cada conta buscar 90 dias de novo uma vez. Imagens da Meta vencem em poucos dias: `ad_media.expires_at`.
- Vínculo de oferta: campanha manual > conta manual > página > histórico (lib/offers.ts). Pixel de oferta tem `offer_id`; o geral não.
- Banco Turso em us-west-2 (~200 ms por viagem): `db.execute` agrupa SELECTs do mesmo instante em um lote; disparar consultas independentes com Promise.all, nunca em fila. Telas leem por `cachedJson`.
