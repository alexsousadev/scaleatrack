/**
 * Servidor MCP do ScaleTrack (leitura, mais sugestoes que a pessoa aprova), no transporte Streamable HTTP sem sessao:
 * cada POST traz uma mensagem JSON-RPC e recebe a resposta em JSON. Autenticacao: OAuth (lib/mcp-oauth.ts).
 */
import { creativeTests } from '../creatives/creative-tests'
import type { Args as SqlArgs } from '../db/query'
import { errMessage } from '../errors'
import { getCreatives } from '../creatives/creatives'
import { db, newId } from '../db'
import type { McpAuth } from './mcp-oauth'
import { buildRange, getAdObjects, getSummary, type Range } from '../metrics'
import { listOffers, nameKey, type Offer } from '../offers/offer-config'
import { offerDetail } from '../offers/offer-detail'
import { getOffers, offerScope } from '../offers/offers'
import { getOfferNotes } from '../offers/offer-notes'
import { conditionsText, ACTIONS, LEVELS, PERIODS, whenText } from '../rules/rule-config'
import { LAUNCH_TOOLS } from './mcp-launch'
import { SUGGEST_TOOLS } from './mcp-suggest'
import { listRules } from '../rules/rules'
import { getTracking } from '../tracking/tracking'
import { asObject } from '../json'

const PROTOCOL = '2025-06-18'
type Ctx = McpAuth
type Args = Record<string, unknown>

/** Dinheiro sai em unidades (o banco guarda centavos). */
const money = (cents: unknown) => (cents == null ? null : Math.round(Number(cents)) / 100)
const ratio = (v: unknown) => (v == null ? null : Math.round(Number(v) * 100) / 100)

/* ---------------- periodo e oferta ---------------- */

const DATE = /^\d{4}-\d{2}-\d{2}$/
const dateArg = (v: unknown) => (typeof v === 'string' && DATE.test(v) ? v : undefined)
const localDay = (tz: number, back = 0) => new Date(Date.now() + tz * 3600e3 - back * 864e5).toISOString().slice(0, 10)

function period(ctx: Ctx, a: Args): { range: Range; from: string; to: string } {
  const to = dateArg(a.ate) ?? localDay(ctx.tzOffset)
  const from = dateArg(a.de) ?? localDay(ctx.tzOffset, 2)
  if (from > to) throw new Error('"de" precisa ser antes de "ate".')
  return { range: buildRange(from, to, ctx.tzOffset), from, to }
}

function days(from: string, to: string) {
  const out: string[] = []
  for (let d = new Date(`${from}T00:00:00Z`); d <= new Date(`${to}T00:00:00Z`) && out.length < 31; d = new Date(d.getTime() + 864e5)) out.push(d.toISOString().slice(0, 10))
  return out
}

async function findOffer(ctx: Ctx, ref: unknown): Promise<Offer> {
  const key = String(ref ?? '').trim()
  if (!key) throw new Error('Informe a oferta (id ou nome). Use listar_ofertas para ver as opções.')
  const offers = await listOffers(ctx.dashboardId)
  const hit = offers.find((o) => o.id === key) ?? offers.find((o) => nameKey(o.name) === nameKey(key))
    ?? offers.find((o) => nameKey(o.name).includes(nameKey(key)))
  if (!hit) throw new Error(`Oferta "${key}" não encontrada. Ofertas: ${offers.map((o) => o.name).join(', ') || 'nenhuma'}.`)
  return hit
}

const offerRow = (r: { revenue?: number; spend?: number; profit?: number; sales?: number; pending?: number; refused?: number; roas?: number | null; campaigns?: number }) => ({
  receita: money(r.revenue ?? 0), gasto: money(r.spend ?? 0), lucro: money(r.profit ?? 0), vendas: r.sales ?? 0, pendentes: r.pending ?? 0, recusadas: r.refused ?? 0, roas: ratio(r.roas), campanhas: r.campaigns ?? 0,
})

/* ---------------- ferramentas ---------------- */

const PERIOD_PROPS = {
  de: { type: 'string', description: 'Data inicial AAAA-MM-DD no fuso do painel. Padrão: 2 dias atrás (3 dias com hoje).' },
  ate: { type: 'string', description: 'Data final AAAA-MM-DD. Padrão: hoje.' },
}
const OFFER_PROP = { oferta: { type: 'string', description: 'Id ou nome da oferta (veja listar_ofertas).' } }

/** write: modifica dados/sugestoes ou publica na Meta (conforme permissao em /conectar-ia). */
export type McpTool = { name: string; description: string; inputSchema: Record<string, unknown>; write?: boolean; openWorld?: boolean; run: (ctx: Ctx, a: Args) => Promise<unknown> }
type Tool = McpTool

const TOOLS: Tool[] = [
  {
    name: 'listar_ofertas',
    description: 'Lista as ofertas cadastradas (id, nome, status, URL da página de vendas, checkout) com receita, gasto, lucro, vendas e ROAS no período.',
    inputSchema: { type: 'object', properties: PERIOD_PROPS },
    async run(ctx, a) {
      const { range, from, to } = period(ctx, a)
      const [offers, results] = await Promise.all([listOffers(ctx.dashboardId), getOffers(ctx.dashboardId, range)])
      const byId = new Map([...results.positive, ...results.negative].filter((r) => r.id).map((r) => [r.id, r]))
      const unassigned = [...results.positive, ...results.negative].filter((r) => !r.id)
      return {
        periodo: { de: from, ate: to }, moeda: ctx.currency,
        ofertas: offers.map((o) => ({ id: o.id, nome: o.name, status: o.status === 'active' ? 'ativa' : 'pausada', pagina: o.pageUrl || null, checkout: o.checkoutPlatform || null, ...offerRow(byId.get(o.id) ?? {}) })),
        sem_cadastro: unassigned.map((r) => ({ nome: r.name, ...offerRow(r) })),
      }
    },
  },
  {
    name: 'resultado_oferta',
    description: 'Funil de uma oferta: visitantes, checkouts iniciados, vendas, taxas de conversão, gasto, receita, lucro e ROAS, no total e dia a dia. Inclui os eventos enviados à Meta (CAPI) e os erros de envio.',
    inputSchema: { type: 'object', properties: { ...OFFER_PROP, ...PERIOD_PROPS }, required: ['oferta'] },
    async run(ctx, a) {
      const offer = await findOffer(ctx, a.oferta)
      const { range, from, to } = period(ctx, a)
      const list = days(from, to)
      const total = await offerDetail(ctx.dashboardId, offer, range)
      // Dia a dia em lotes de 4: 31 dias em paralelo eram ~380 consultas de uma vez.
      const perDay: Awaited<ReturnType<typeof offerDetail>>[] = []
      for (let i = 0; i < list.length; i += 4) {
        perDay.push(...await Promise.all(list.slice(i, i + 4).map((d) => offerDetail(ctx.dashboardId, offer, buildRange(d, d, ctx.tzOffset)))))
      }
      const funnel = (d: Awaited<ReturnType<typeof offerDetail>>) => {
        const sales = Number(d.result.sales || 0)
        return {
          visitantes: d.visitors, checkouts: d.checkouts, ...offerRow(d.result),
          visita_checkout: d.visitors ? ratio(d.checkouts / d.visitors) : null,
          visita_venda: d.visitors ? ratio(sales / d.visitors) : null,
          checkout_venda: d.checkouts ? ratio(sales / d.checkouts) : null,
        }
      }
      return {
        oferta: { id: offer.id, nome: offer.name, pagina: offer.pageUrl || null, checkout: offer.checkoutPlatform || null },
        periodo: { de: from, ate: to }, moeda: ctx.currency,
        total: funnel(total),
        por_dia: list.map((d, i) => ({ dia: d, ...funnel(perDay[i]) })),
        eventos_meta: total.events.map((e) => ({ evento: e.event_name, enviados: Number(e.sent), na_fila: Number(e.pending), falharam: Number(e.failed), ultimo: e.last })),
        erros_meta: total.errors,
      }
    },
  },
  {
    name: 'diario_oferta',
    description: 'Diário de bordo de uma oferta: anotações de mudanças feitas fora da Meta (VSL, preço, checkout, página) com a data. Use para explicar variações nos resultados.',
    inputSchema: { type: 'object', properties: { ...OFFER_PROP, ...PERIOD_PROPS } },
    async run(ctx, a) {
      const offer = await findOffer(ctx, a.oferta)
      const notes = await getOfferNotes(ctx.dashboardId, offer.id, dateArg(a.de), dateArg(a.ate))
      return { oferta: offer.name, anotacoes: notes.map((n) => ({ data: n.date, texto: n.text })) }
    },
  },
  {
    name: 'resumo',
    description: 'Resumo financeiro do período (geral ou de uma oferta): receita, gasto, lucro, ROAS, margem, custos, pendente, reembolsado, ticket médio, CPA, aprovação por meio de pagamento, produtos e funil da Meta.',
    inputSchema: { type: 'object', properties: { ...OFFER_PROP, ...PERIOD_PROPS } },
    async run(ctx, a) {
      const { range, from, to } = period(ctx, a)
      const offer = a.oferta ? await findOffer(ctx, a.oferta) : null
      const scope = offer ? await offerScope(ctx.dashboardId, range, offer.name) : {}
      const s = await getSummary(ctx.dashboardId, range, scope)
      return {
        periodo: { de: from, ate: to }, moeda: ctx.currency, oferta: offer?.name ?? 'todas',
        receita: money(s.revenue), gasto: money(s.spend), lucro: money(s.profit), roas: ratio(s.roas), margem: ratio(s.margin),
        custos: money(s.cost + s.tax + s.otherExpenses), pendente: money(s.pendingRevenue), recusado: money(s.refusedRevenue), reembolsado: money(s.refundedRevenue),
        ticket_medio: money(s.averageTicket), cpa: money(s.cpa), pedidos: s.ordersCount,
        funil_meta: s.metaFunnel,
        produtos: s.byProduct.map((p) => ({ ...p, revenue: money(p.revenue) })),
        aprovacao_por_meio: s.approvalByMethod.map((m) => ({ ...m, revenue: money(m.revenue) })),
      }
    },
  },
  {
    name: 'campanhas',
    description: 'Desempenho por campanha, conjunto ou anúncio da Meta no período (gasto, vendas, pendentes, recusadas, receita, lucro, ROAS, CPA, CTR, CPM), opcionalmente só de uma oferta. Ordenado por lucro.',
    inputSchema: {
      type: 'object',
      properties: {
        nivel: { type: 'string', enum: ['campaign', 'adset', 'ad'], description: 'campaign (padrão), adset ou ad.' },
        limite: { type: 'number', description: 'Máximo de linhas (padrão 30, máx. 100).' },
        ...OFFER_PROP, ...PERIOD_PROPS,
      },
    },
    async run(ctx, a) {
      const { range, from, to } = period(ctx, a)
      const level = a.nivel === 'adset' || a.nivel === 'ad' ? a.nivel : 'campaign'
      const offer = a.oferta ? await findOffer(ctx, a.oferta) : null
      const scope = offer ? await offerScope(ctx.dashboardId, range, offer.name) : {}
      const rows = await getAdObjects(ctx.dashboardId, level, range, scope)
      const limit = Math.min(Math.max(Number(a.limite) || 30, 1), 100)
      return {
        periodo: { de: from, ate: to }, moeda: ctx.currency, nivel: level, oferta: offer?.name ?? 'todas', total_linhas: rows.length,
        linhas: rows.slice(0, limit).map((r) => ({
          id: r.id, nome: r.name, conta: r.accountName ?? null, status: r.status, gasto: money(r.spend), vendas: r.approvedOrders, pendentes: r.pendingOrders ?? 0, recusadas: r.refusedOrders ?? 0, valor_recusado: money(r.refusedRevenue ?? 0), checkouts: r.ic ?? 0, receita: money(r.revenue), lucro: money(r.profit),
          roas: ratio(r.roas), cpa: money(r.cpa), ctr: r.ctr ?? null, cpm: money(r.cpm), impressoes: r.impressions ?? null, cliques: r.clicks ?? null,
        })),
      }
    },
  },
  {
    name: 'criativos',
    description: 'Desempenho por anúncio (criativo) no período: gasto, vendas, pendentes, recusadas, receita, lucro, ROAS, CTR, hook (3s de vídeo / impressões), retenção (thruplays / 3s) e checkouts, opcionalmente só de uma oferta. Ordenado por lucro.',
    inputSchema: { type: 'object', properties: { limite: { type: 'number', description: 'Máximo de anúncios (padrão 30, máx. 100).' }, ...OFFER_PROP, ...PERIOD_PROPS } },
    async run(ctx, a) {
      const { range, from, to } = period(ctx, a)
      const offer = a.oferta ? await findOffer(ctx, a.oferta) : null
      const r = await getCreatives(ctx.dashboardId, range, ctx.tzOffset, {}, offer?.name ?? null)
      const limit = Math.min(Math.max(Number(a.limite) || 30, 1), 100)
      const rows = r.ads.map((x) => ({ x, profit: x.revenue - x.cost - x.spend })).sort((p, q) => q.profit - p.profit)
      return {
        periodo: { de: from, ate: to }, moeda: ctx.currency, oferta: offer?.name ?? 'todas', total_linhas: rows.length,
        anuncios: rows.slice(0, limit).map(({ x, profit }) => ({
          id: x.id, nome: x.name, status: x.status, campanha: x.campaign, conjunto: x.adset, gasto: money(x.spend), vendas: x.sales, pendentes: x.pending ?? 0, recusadas: x.refused ?? 0, receita: money(x.revenue), lucro: money(profit),
          roas: x.spend > 0 ? ratio(x.revenue / x.spend) : null, ctr: x.impressions ? ratio((x.clicks / x.impressions) * 100) : null,
          hook_pct: x.impressions && x.video3s ? ratio((x.video3s / x.impressions) * 100) : null, retencao_pct: x.video3s && x.thruplays ? ratio((x.thruplays / x.video3s) * 100) : null,
          impressoes: x.impressions, cliques: x.clicks, checkouts: x.ic, tipo: x.media?.kind ?? null,
        })),
      }
    },
  },
  {
    name: 'testes',
    description: 'Criativos em teste (método 1-3-1) das campanhas que subiram nos últimos dias, com métricas desde a subida (incluindo pendentes e recusadas como sinal de interesse) e veredito: maturando, pausar, observar, promissor ou escalar, com o motivo e os critérios em uso.',
    inputSchema: { type: 'object', properties: { dias: { type: 'number', description: 'Campanhas que subiram nos últimos N dias (padrão 7, de 2 a 30).' } } },
    async run(ctx, a) {
      const days = Math.min(Math.max(Number(a.dias) || 7, 2), 30)
      const t = await creativeTests(ctx.dashboardId, ctx.tzOffset, days)
      return {
        hoje: t.today, moeda: ctx.currency, subiram_nos_ultimos_dias: days, criterios: t.criteria, total_campanhas: t.campaigns.length,
        campanhas: t.campaigns.slice(0, 20).map((c) => ({
          id: c.id, nome: c.name, status: c.status, oferta: c.offer, subiu_em: c.start, dias_no_ar: c.days, ticket: money(c.ticket),
          criativos: c.creatives.slice(0, 15).map((x) => ({
            nome: x.name, ativo: x.active, veredito: x.verdict, motivo: x.reason, gasto: money(x.spend), vendas: x.sales, pendentes: x.pending ?? 0, recusadas: x.refused ?? 0, roas: ratio(x.roas), conjuntos_com_venda: `${x.adsetsWithSale} de ${x.adsets}`,
            cpv: money(x.cpv), checkouts: x.checkouts, custo_checkout: money(x.costPerCheckout), ctr_pct: x.ctr == null ? null : ratio(x.ctr * 100),
          })),
        })),
      }
    },
  },
  {
    name: 'rastreamento',
    description: 'Saúde do rastreamento no período: cobertura de UTMs/anúncio nas vendas por origem, visitas com fbp/fbc, anúncios ativos sem parâmetros, eventos enviados à Meta (CAPI), erros de envio e alertas.',
    inputSchema: { type: 'object', properties: PERIOD_PROPS },
    async run(ctx, a) {
      const { range, from, to } = period(ctx, a)
      const t = await getTracking(ctx.dashboardId, range)
      return {
        periodo: { de: from, ate: to }, alertas: t.issues.map((i) => ({ nivel: i.level, texto: i.text })),
        cobertura_vendas: t.coverage.map((c) => ({ origem: c.source, vendas: c.total, com_campanha: c.campaign, com_anuncio: c.ad, com_visitante: c.visitor })),
        visitas: { total: t.visits.total, visitantes: t.visits.visitors, com_fbp: t.visits.withFbp, com_fbclid: t.visits.clicks, com_fbc: t.visits.withFbc },
        anuncios_ativos: { total: t.adsTotal, verificados: t.adsChecked, sem_parametro: t.adIssues.length, lista: t.adIssues.slice(0, 30).map((x) => ({ id: x.id, nome: x.name, problema: x.problem })) },
        eventos_capi: t.queue.map((e) => ({ evento: e.event_name, enviados: Number(e.sent), na_fila: Number(e.pending), falharam: Number(e.failed) })),
        erros_capi: t.errors.map((e) => ({ erro: String(e.error).slice(0, 300), vezes: Number(e.total) })),
      }
    },
  },
  {
    name: 'regras',
    description: 'Regras automáticas da operação (condições, ação, frequência, se está ligada e se age de verdade ou só simula) e o histórico recente de execuções (rule_runs).',
    inputSchema: { type: 'object', properties: { limite: { type: 'number', description: 'Máximo de execuções recentes (padrão 30, máx. 100).' } } },
    async run(ctx, a) {
      const rules = await listRules(ctx.dashboardId)
      const runs = await db.execute({
        sql: `SELECT rule_name, object_name, action, result, detail, created_at FROM rule_runs WHERE dashboard_id = ? ORDER BY created_at DESC LIMIT ?`,
        args: [ctx.dashboardId, Math.min(Math.max(Number(a.limite) || 30, 1), 100)],
      })
      return {
        moeda: ctx.currency,
        regras: rules.slice(0, 50).map((r) => ({
          id: r.id, nome: r.name, ligada: r.enabled, modo: r.live ? 'age de verdade' : 'simulação', nivel: LEVELS[r.config.level], acao: ACTIONS[r.config.action],
          condicoes: conditionsText(r.config, ctx.currency), periodo: PERIODS[r.config.period], quando: whenText(r.config), ultima_conferencia: r.lastRunAt, ultimo_resultado: r.lastResult,
        })),
        execucoes_recentes: runs.rows.map((r) => ({ regra: r.rule_name, item: r.object_name, acao: r.action, resultado: r.result, detalhe: String(r.detail ?? '').slice(0, 300), quando: r.created_at })),
      }
    },
  },
  {
    name: 'pedidos',
    description: 'Lista pedidos do período (sem dados pessoais do comprador): status, valor, produto, meio de pagamento, plataforma, país e se veio de anúncio.',
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['paid', 'waiting_payment', 'refused', 'refunded', 'chargedback', 'all'], description: 'Padrão: all.' },
        limite: { type: 'number', description: 'Máximo de pedidos (padrão 50, máx. 200).' },
        ...OFFER_PROP, ...PERIOD_PROPS,
      },
    },
    async run(ctx, a) {
      const { range, from, to } = period(ctx, a)
      const offer = a.oferta ? await findOffer(ctx, a.oferta) : null
      const scope = offer ? await offerScope(ctx.dashboardId, range, offer.name) : {}
      const args: SqlArgs = [ctx.dashboardId, range.fromUtc, range.toUtc]
      let where = `o.dashboard_id = ? AND o.created_at BETWEEN ? AND ?`
      if (typeof a.status === 'string' && ['paid', 'waiting_payment', 'refused', 'refunded', 'chargedback'].includes(a.status)) { where += ` AND o.status = ?`; args.push(a.status) }
      if (scope.orderIds) { where += ` AND o.id IN (SELECT value FROM json_each(?))`; args.push(JSON.stringify(scope.orderIds)) }
      args.push(Math.min(Math.max(Number(a.limite) || 50, 1), 200))
      const r = await db.execute({
        sql: `SELECT o.created_at, o.status, o.net_cents, o.payment_method, o.platform, UPPER(COALESCE(o.customer_country, '')) AS country,
                     o.parent_id IS NOT NULL AS bump, o.ad_id IS NOT NULL AS from_ad,
                     (SELECT name FROM ad_objects c WHERE c.dashboard_id = o.dashboard_id AND c.object_id = o.campaign_id LIMIT 1) AS campaign_name,
                     (SELECT name FROM ad_objects c WHERE c.dashboard_id = o.dashboard_id AND c.object_id = o.ad_id LIMIT 1) AS ad_name,
                     (SELECT product_name FROM order_items i WHERE i.order_id = o.id ORDER BY i.is_bump, i.price_cents DESC LIMIT 1) AS product
              FROM orders o WHERE ${where} ORDER BY o.created_at DESC LIMIT ?`,
        args,
      })
      return {
        periodo: { de: from, ate: to }, moeda: ctx.currency, oferta: offer?.name ?? 'todas',
        pedidos: r.rows.map((o) => ({
          data: o.created_at, status: o.status, valor: money(o.net_cents), produto: o.product, meio: o.payment_method, plataforma: o.platform,
          pais: o.country || null, order_bump: !!o.bump, veio_de_anuncio: !!o.from_ad, campanha: o.campaign_name || null, anuncio: o.ad_name || null,
        })),
      }
    },
  },
  ...SUGGEST_TOOLS,
  ...LAUNCH_TOOLS,
]

/* ---------------- JSON-RPC ---------------- */

type RpcMessage = { jsonrpc: '2.0'; id?: string | number | null; method?: string; params?: unknown }

const ok = (id: RpcMessage['id'], result: unknown) => ({ jsonrpc: '2.0', id, result })
const fail = (id: RpcMessage['id'], code: number, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } })

/** Responde uma mensagem. Notificacoes (sem id) devolvem null: a rota responde 202. */
export async function handleRpc(ctx: Ctx, msg: RpcMessage) {
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return fail(msg?.id, -32600, 'Requisição inválida')
  if (msg.id === undefined) return null
  const params = asObject(msg.params)
  switch (msg.method) {
    case 'initialize':
      return ok(msg.id, {
        protocolVersion: typeof params.protocolVersion === 'string' ? params.protocolVersion : PROTOCOL,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'scaletrack', title: 'ScaleTrack', version: '1.0.0' },
        instructions: 'Dados de vendas e tráfego pago do ScaleTrack. Pedidos recusados (recusadas / status "refused") e pendentes não entram na receita nem no lucro, mas sinalizam interesse real naquele anúncio/criativo/campanha. As ferramentas sugerir_* só criam sugestões pendentes em Sugestões da IA. As ferramentas de subida (opcoes_subida, midias_conta, subir_midia, criar_rascunho, duplicar_rascunho, publicar_campanha) exigem permissão ativada em Conectar IA e publicam pausadas por padrão; estrutura "single" cria 1-1-X (1 campanha, 1 conjunto, vários anúncios) em CBO ou ABO. Datas no fuso do painel; padrão: últimos 3 dias. Dinheiro em unidades da moeda informada. Comece por listar_ofertas ou opcoes_subida.',
      })
    case 'ping':
      return ok(msg.id, {})
    case 'tools/list':
      return ok(msg.id, { tools: TOOLS.map(({ name, description, inputSchema, write, openWorld }) => ({ name, description, inputSchema, annotations: write ? { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: Boolean(openWorld) } : { readOnlyHint: true, openWorldHint: Boolean(openWorld) } })) })
    case 'tools/call': {
      const tool = TOOLS.find((t) => t.name === params.name)
      if (!tool) return fail(msg.id, -32602, `Ferramenta desconhecida: ${String(params.name)}`)
      const started = Date.now()
      // Atividade: so quando, quem, qual ferramenta e se deu certo. Nunca os argumentos nem a resposta.
      const log = (success: boolean) => db.execute({
        sql: `INSERT INTO mcp_calls (id, dashboard_id, token_id, client_name, tool, ok, ms) VALUES (?,?,?,?,?,?,?)`,
        args: [newId(), ctx.dashboardId, ctx.tokenId, ctx.clientName, tool.name, success ? 1 : 0, Date.now() - started],
      }).catch(() => {})
      try {
        const data = await tool.run(ctx, asObject(params.arguments))
        await log(true)
        return ok(msg.id, { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data })
      } catch (e) {
        await log(false)
        return ok(msg.id, { content: [{ type: 'text', text: errMessage(e) || 'Erro ao consultar o ScaleTrack.' }], isError: true })
      }
    }
    default:
      return fail(msg.id, -32601, `Método não suportado: ${msg.method}`)
  }
}
