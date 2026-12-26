import { createSuggestion } from '../ai-suggestions'
import { typedRows, type DbRow } from '../db/query'
import { db, initDb } from '../db'
import { normalizeLaunch } from '../launch/launch'
import type { McpTool } from './mcp'

/* Ferramentas assistidas: nunca mexem na Meta. So deixam uma sugestao esperando aprovacao em /sugestoes. */

async function target(dashboardId: string, id: unknown, levels: string[]) {
  await initDb()
  const key = String(id ?? '').trim()
  const r = typedRows<{ object_id: string; name: string; level: string; status: string | null; effective_status: string | null; budget_cents: number | null }>(await db.execute({ sql: `SELECT object_id, name, level, status, effective_status, budget_cents FROM ad_objects WHERE dashboard_id = ? AND object_id = ? AND platform = 'meta' AND level IN (${levels.map(() => '?').join(',')})`, args: [dashboardId, key, ...levels] }))[0]
  if (!r) throw new Error('Item não encontrado. Use campanhas para ver os ids.')
  return r
}

const NOTE = ' Não executa nada na Meta: cria uma sugestão que a pessoa aprova ou rejeita na tela Sugestões da IA (máx. 20 pendentes).'
const REASON = { motivo: { type: 'string', description: 'Por que sugerir isso, com os números que sustentam.' } }

export const SUGGEST_TOOLS: McpTool[] = [
  {
    name: 'sugerir_pausa', write: true,
    description: `Sugere pausar uma campanha, conjunto ou anúncio.${NOTE}`,
    inputSchema: { type: 'object', properties: { id: { type: 'string', description: 'Id do item (veja campanhas).' }, ...REASON }, required: ['id', 'motivo'] },
    async run(ctx, a) {
      const o = await target(ctx.dashboardId, a.id, ['campaign', 'adset', 'ad'])
      if (o.effective_status !== 'ACTIVE') throw new Error('Este item não está no ar.')
      const { id } = await createSuggestion(ctx.dashboardId, 'pause', { objectId: o.object_id, payload: { name: o.name, level: o.level }, reason: String(a.motivo ?? '') })
      return { sugestao: id, status: 'pendente', aviso: 'Aguardando aprovação na tela Sugestões da IA.' }
    },
  },
  {
    name: 'sugerir_orcamento', write: true,
    description: `Sugere um novo orçamento diário para uma campanha ou conjunto (valor em unidades da moeda da conta de anúncio). Aumentos respeitam o teto diário da operação ao aprovar.${NOTE}`,
    inputSchema: { type: 'object', properties: { id: { type: 'string', description: 'Id da campanha ou conjunto.' }, valor: { type: 'number', description: 'Novo orçamento diário, em unidades da moeda (ex.: 150.00).' }, ...REASON }, required: ['id', 'valor', 'motivo'] },
    async run(ctx, a) {
      const o = await target(ctx.dashboardId, a.id, ['campaign', 'adset'])
      if (o.effective_status !== 'ACTIVE') throw new Error('Este item não está no ar.')
      if (!(Number(o.budget_cents) > 0)) throw new Error('O orçamento não fica neste nível. Tente a campanha ou o conjunto.')
      const valueCents = Math.round(Number(a.valor) * 100)
      if (!Number.isInteger(valueCents) || valueCents <= 0 || valueCents > 1e10) throw new Error('Informe um valor maior que zero.')
      const { id } = await createSuggestion(ctx.dashboardId, 'budget', { objectId: o.object_id, payload: { name: o.name, level: o.level, fromCents: Number(o.budget_cents), valueCents }, reason: String(a.motivo ?? '') })
      return { sugestao: id, status: 'pendente', aviso: 'Aguardando aprovação na tela Sugestões da IA.' }
    },
  },
  {
    name: 'sugerir_rascunho', write: true,
    description: `Sugere um rascunho de campanha. Ao aprovar, vira um rascunho em Subir campanha (nada é publicado). \`config\` aceita os campos do formulário de subida; o que faltar usa o padrão.${NOTE}`,
    inputSchema: { type: 'object', properties: { nome: { type: 'string', description: 'Nome da campanha.' }, config: { type: 'object', description: 'Campos da campanha (nome, orçamento, público, anúncios...).' }, ...REASON }, required: ['nome', 'motivo'] },
    async run(ctx, a) {
      const name = String(a.nome ?? '').trim().slice(0, 120)
      if (!name) throw new Error('Informe o nome do rascunho.')
      const config = normalizeLaunch({ ...(a.config && typeof a.config === 'object' ? a.config : {}), name })
      const { id } = await createSuggestion(ctx.dashboardId, 'draft', { payload: { name, config }, reason: String(a.motivo ?? '') })
      return { sugestao: id, status: 'pendente', aviso: 'Aguardando aprovação na tela Sugestões da IA.' }
    },
  },
]
