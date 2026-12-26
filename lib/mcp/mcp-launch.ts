import { checkLaunchBudgetCap } from '../rules/budget-cap'
import { typedRows, type DbRow } from '../db/query'
import { errHelp, errMessage } from '../errors'
import { asObject } from '../json'
import { db, initDb, newId } from '../db'
import { PRESETS, dailyTotal, emptyLaunch, launchPlan, launchProblems, normalizeLaunch, type LaunchConfig } from '../launch/launch'
import { duplicateLaunchDrafts } from '../launch/launch-drafts'
import { buildDraft } from '../launch/launch-from-ad'
import { launchAccount, launchOptions, listAccountMedia, publishLaunch, uploadImage, uploadVideoByUrl } from '../launch/launch-meta'
import type { McpTool } from './mcp'
import { checkMcpLaunchPermission, cleanMcpLaunchPolicy, mergeMcpLaunchConfig, type McpLaunchPolicy } from './mcp-launch-config'
import { listOffers, nameKey } from '../offers/offer-config'
import { assertSafePublicUrl, fetchSafePublicBytes } from '../outbound'
import { urlParamsTemplate } from '../tracking/utm'

const policyKey = (dashboardId: string) => `mcp_launch:${dashboardId}`
const MAX_IMAGE_BYTES = 25 * 1024 * 1024

export async function getMcpLaunchPolicy(dashboardId: string): Promise<McpLaunchPolicy> {
  await initDb()
  const r = typedRows<DbRow>(await db.execute({ sql: `SELECT value FROM settings WHERE key = ?`, args: [policyKey(dashboardId)] }))[0]
  try { return cleanMcpLaunchPolicy(JSON.parse(String(r?.value || '{}'))) } catch { return cleanMcpLaunchPolicy({}) }
}

export async function saveMcpLaunchPolicy(dashboardId: string, input: unknown): Promise<McpLaunchPolicy> {
  const policy = cleanMcpLaunchPolicy(input)
  await initDb()
  await db.execute({
    sql: `INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
    args: [policyKey(dashboardId), JSON.stringify(policy)],
  })
  return policy
}

async function resolveOffer(dashboardId: string, ref: unknown) {
  const key = String(ref ?? '').trim()
  if (!key) return null
  const [offers, pixels] = await Promise.all([
    listOffers(dashboardId),
    db.execute({ sql: `SELECT p.offer_id, t.platform_pixel_id FROM pixels p JOIN pixel_targets t ON t.pixel_id = p.id WHERE p.dashboard_id = ? AND p.offer_id IS NOT NULL`, args: [dashboardId] }),
  ])
  const hit = offers.find((o) => o.id === key) ?? offers.find((o) => nameKey(o.name) === nameKey(key)) ?? offers.find((o) => nameKey(o.name).includes(nameKey(key)))
  if (!hit) throw new Error(`Oferta "${key}" não encontrada. Use opcoes_subida para ver as opções.`)
  const pixelId = String(pixels.rows.find((p) => p.offer_id === hit.id)?.platform_pixel_id ?? '')
  return { id: hit.id, name: hit.name, pageUrl: hit.pageUrl, pixelId }
}

export const LAUNCH_TOOLS: McpTool[] = [
  {
    name: 'opcoes_subida',
    description: 'Lista tudo para montar e subir campanhas: permissão atual do MCP, contas, ofertas, modelos prontos (incluindo br-1-1-x), modelos salvos, últimos rascunhos e (ao informar conta ou havendo só 1 conta ativa) páginas, pixels, orçamento mínimo e campanhas recentes.',
    inputSchema: { type: 'object', properties: { conta: { type: 'string', description: 'ID da conta de anúncio (opcional).' } } },
    async run(ctx, a) {
      await initDb()
      const [policy, accountsRes, offers, pixelsRes, launchesRes] = await Promise.all([
        getMcpLaunchPolicy(ctx.dashboardId),
        db.execute({
          sql: `SELECT account_id AS id, name, currency, account_status AS status, enabled FROM ad_accounts
                WHERE dashboard_id = ? AND platform = 'meta' AND access_token <> '' ORDER BY enabled DESC, name`,
          args: [ctx.dashboardId],
        }),
        listOffers(ctx.dashboardId),
        db.execute({
          sql: `SELECT p.offer_id, t.platform_pixel_id FROM pixels p JOIN pixel_targets t ON t.pixel_id = p.id WHERE p.dashboard_id = ? AND p.offer_id IS NOT NULL`,
          args: [ctx.dashboardId],
        }),
        db.execute({
          sql: `SELECT id, name, status, config, updated_at FROM launches WHERE dashboard_id = ? ORDER BY updated_at DESC LIMIT 40`,
          args: [ctx.dashboardId],
        }),
      ])
      const contas = (accountsRes.rows).map((x) => ({
        id: String(x.id), nome: String(x.name), moeda: String(x.currency), utilizavel: x.status == null || Number(x.status) === 1, ativa: !!Number(x.enabled),
      }))
      const utilizaveis = contas.filter((x) => x.utilizavel)
      const contaId = typeof a.conta === 'string' && a.conta.trim()
        ? a.conta.trim()
        : (utilizaveis.length === 1 ? utilizaveis[0].id : undefined)

      const rows = launchesRes.rows
      const modelos_salvos = rows.filter((r) => r.status === 'template').map((r) => ({ id: String(r.id), nome: String(r.name), atualizado_em: String(r.updated_at) }))
      const rascunhos = rows.filter((r) => r.status !== 'template').slice(0, 20).map((r) => {
        const cfg = normalizeLaunch(JSON.parse(String(r.config || '{}')))
        return { id: String(r.id), nome: String(r.name), status: String(r.status), conta: cfg.accountId, estrutura: cfg.structure, nivel_orcamento: cfg.budgetLevel, anuncios: cfg.ads.length, atualizado_em: String(r.updated_at) }
      })

      let detalhesConta: Record<string, unknown> | undefined
      if (contaId) {
        const opts = await launchOptions(ctx.dashboardId, contaId)
        detalhesConta = {
          conta_selecionada: contaId,
          moeda_conta: opts.currency,
          orcamento_minimo: Math.round(opts.minBudget) / 100,
          paginas: opts.pages,
          pixels: opts.pixels,
          campanhas_recentes: opts.recent.slice(0, 10).map((r) => ({ id: r.id, nome: r.name, config: r.config })),
          avisos: opts.warnings,
        }
      }

      return {
        permissao: { pode_publicar: policy.enabled, pode_ativar: policy.allowActivate },
        contas,
        ofertas: offers.map((o) => ({
          id: o.id, nome: o.name, pagina: o.pageUrl || null,
          pixel_id: String((pixelsRes.rows).find((p) => p.offer_id === o.id)?.platform_pixel_id ?? '') || null,
        })),
        modelos_prontos: PRESETS.map((p) => ({ id: p.id, nome: p.name, descricao: p.text, estrutura: p.config.structure, nivel_orcamento: p.config.budgetLevel })),
        modelos_salvos,
        rascunhos,
        ...(detalhesConta ? detalhesConta : {}),
      }
    },
  },
  {
    name: 'midias_conta',
    openWorld: true,
    description: 'Lista imagens (hash) e vídeos (video_id) já enviados na biblioteca da conta Meta para reutilizar em anúncios via criar_rascunho.',
    inputSchema: {
      type: 'object',
      properties: {
        conta: { type: 'string', description: 'ID da conta de anúncio.' },
        tipo: { type: 'string', enum: ['all', 'image', 'video'], description: 'Padrão: all.' },
        limite: { type: 'number', description: 'Máximo por tipo (padrão 25, máx. 100).' },
      },
      required: ['conta'],
    },
    async run(ctx, a) {
      const kind = a.tipo === 'image' || a.tipo === 'video' ? a.tipo : 'all'
      return listAccountMedia(ctx.dashboardId, String(a.conta || '').trim(), kind, Number(a.limite) || 25)
    },
  },
  {
    name: 'subir_midia',
    write: true,
    openWorld: true,
    description: 'Envia uma imagem ou vídeo a partir de uma URL HTTPS pública para a biblioteca de mídia da conta Meta. Requer "Permitir subir campanhas pelo MCP" ligado em Conectar IA.',
    inputSchema: {
      type: 'object',
      properties: {
        conta: { type: 'string', description: 'ID da conta de anúncio.' },
        tipo: { type: 'string', enum: ['image', 'video'], description: 'Tipo da mídia.' },
        url: { type: 'string', description: 'URL HTTPS pública da imagem ou vídeo.' },
        titulo: { type: 'string', description: 'Título do vídeo (opcional).' },
      },
      required: ['conta', 'tipo', 'url'],
    },
    async run(ctx, a) {
      const policy = await getMcpLaunchPolicy(ctx.dashboardId)
      const denied = checkMcpLaunchPermission(policy, false)
      if (denied) throw new Error(denied)
      const account = await launchAccount(ctx.dashboardId, String(a.conta || '').trim())
      const safeUrl = await assertSafePublicUrl(String(a.url || ''))
      if (a.tipo === 'image') {
        const { bytes } = await fetchSafePublicBytes(safeUrl, { maxBytes: MAX_IMAGE_BYTES, contentPrefix: 'image/' })
        const { hash } = await uploadImage(account.id, account.token, bytes)
        return { tipo: 'image', conta: account.id, hash }
      }
      if (a.tipo === 'video') {
        const { videoId } = await uploadVideoByUrl(account.id, account.token, safeUrl, String(a.titulo || 'Vídeo'))
        return { tipo: 'video', conta: account.id, video_id: videoId, aviso: 'A Meta pode levar alguns instantes para processar o vídeo antes de publicar.' }
      }
      throw new Error('Informe tipo como "image" ou "video".')
    },
  },
  {
    name: 'criar_rascunho',
    write: true,
    description: 'Cria ou atualiza um rascunho de campanha em Subir campanha (suporta 1-1-X com estrutura "single" tanto em CBO quanto em ABO, "adsets" e "campaigns"). Pode clonar de base_rascunho_id ou base_anuncio_id. Requer permissão em Conectar IA.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'ID de um rascunho existente (status draft) para atualizar.' },
        base_rascunho_id: { type: 'string', description: 'ID de rascunho ou modelo salvo para copiar como ponto de partida.' },
        base_anuncio_id: { type: 'string', description: 'ID de um anúncio existente para copiar estrutura e mídia.' },
        preset: { type: 'string', description: 'Modelo pronto (ex.: br-1-1-x, es-escala, es-mundo, br-cbo, br-abo).' },
        nome: { type: 'string', description: 'Nome da campanha.' },
        conta: { type: 'string', description: 'ID da conta de anúncio.' },
        oferta: { type: 'string', description: 'ID ou nome da oferta.' },
        estrutura: { type: 'string', enum: ['single', 'adsets', 'campaigns'], description: 'single = 1-1-X (vários anúncios no mesmo conjunto), adsets = 1-X-1, campaigns = 1-1-1.' },
        nivel_orcamento: { type: 'string', enum: ['campaign', 'adset'], description: 'campaign = CBO, adset = ABO.' },
        orcamento_diario: { type: 'number', description: 'Orçamento diário em unidades da moeda da conta (ex.: 50.00).' },
        lance: { type: 'string', enum: ['volume', 'cap'], description: 'volume ou cap (custo máximo).' },
        custo_maximo: { type: 'number', description: 'Custo máximo por resultado em unidades da moeda da conta.' },
        inicio: { type: 'string', description: 'Horário local AAAA-MM-DDTHH:MM (opcional).' },
        pagina_id: { type: 'string' },
        instagram_id: { type: 'string' },
        pixel_id: { type: 'string' },
        evento: { type: 'string' },
        link: { type: 'string' },
        link_exibido: { type: 'string' },
        texto: { type: 'string' },
        titulo: { type: 'string' },
        descricao: { type: 'string' },
        cta: { type: 'string' },
        url_tags: { type: 'string' },
        mundo_todo: { type: 'boolean' },
        paises: { type: 'array', items: { type: 'string' } },
        excluir_paises: { type: 'array', items: { type: 'string' } },
        idiomas: { type: 'array', items: { type: 'number' } },
        idade_min: { type: 'number' },
        idade_max: { type: 'number' },
        genero: { type: 'number', description: '0=todos, 1=homens, 2=mulheres.' },
        advantage: { type: 'boolean' },
        posicionamentos: { type: 'array', items: { type: 'string' } },
        so_celular: { type: 'boolean' },
        anuncios: {
          type: 'array',
          description: 'Lista de anúncios ({ nome, tipo: image|video|carousel, hash?, video_id?, mensagem?, titulo?, grupo?, cartoes? }).',
          items: { type: 'object' },
        },
        config: { type: 'object', description: 'Campos avançados do LaunchConfig (opcional).' },
      },
    },
    async run(ctx, a) {
      const policy = await getMcpLaunchPolicy(ctx.dashboardId)
      const denied = checkMcpLaunchPermission(policy, false)
      if (denied) throw new Error(denied)
      await initDb()

      let targetId = typeof a.id === 'string' && a.id.trim() ? a.id.trim() : ''
      let baseConfig: LaunchConfig = emptyLaunch()
      let aviso: string | undefined

      if (targetId) {
        const existing = typedRows<DbRow>(await db.execute({ sql: `SELECT config, status FROM launches WHERE id = ? AND dashboard_id = ?`, args: [targetId, ctx.dashboardId] }))[0]
        if (!existing || existing.status === 'template') throw new Error('Rascunho não encontrado.')
        if (existing.status !== 'draft') throw new Error('Este rascunho já começou a ser enviado e não pode mais ser editado.')
        baseConfig = normalizeLaunch(JSON.parse(String(existing.config || '{}')))
      } else if (typeof a.base_rascunho_id === 'string' && a.base_rascunho_id.trim()) {
        const src = typedRows<DbRow>(await db.execute({ sql: `SELECT config FROM launches WHERE id = ? AND dashboard_id = ?`, args: [a.base_rascunho_id.trim(), ctx.dashboardId] }))[0]
        if (!src) throw new Error('Rascunho/modelo base não encontrado.')
        baseConfig = { ...normalizeLaunch(JSON.parse(String(src.config || '{}'))), startAt: '' }
      } else if (typeof a.base_anuncio_id === 'string' && a.base_anuncio_id.trim()) {
        const draft = await buildDraft(ctx.dashboardId, a.base_anuncio_id.trim())
        targetId = draft.id
        aviso = draft.warning
        const created = typedRows<DbRow>(await db.execute({ sql: `SELECT config FROM launches WHERE id = ? AND dashboard_id = ?`, args: [targetId, ctx.dashboardId] }))[0]
        baseConfig = normalizeLaunch(JSON.parse(String(created?.config || '{}')))
      }

      const offer = a.oferta ? await resolveOffer(ctx.dashboardId, a.oferta) : null
      let accountCurrency = ctx.currency
      const wantedAccount = String(a.conta ?? asObject(a.config).accountId ?? baseConfig.accountId ?? '').trim()
      if (wantedAccount) {
        const accRow = typedRows<DbRow>(await db.execute({
          sql: `SELECT currency FROM ad_accounts WHERE dashboard_id = ? AND account_id = ? AND platform = 'meta'`,
          args: [ctx.dashboardId, wantedAccount],
        }))[0]
        if (accRow?.currency) accountCurrency = String(accRow.currency)
      }

      const config = mergeMcpLaunchConfig(baseConfig, a, {
        currency: accountCurrency,
        offer,
        defaultUrlTags: urlParamsTemplate('meta'),
        makeId: () => newId().slice(0, 8),
      })
      const name = config.name.trim().slice(0, 120) || 'Sem nome'
      const finalConfig = { ...config, name }

      if (targetId) {
        await db.execute({
          sql: `UPDATE launches SET name = ?, config = ?, updated_at = datetime('now') WHERE id = ? AND dashboard_id = ? AND status = 'draft'`,
          args: [name, JSON.stringify(finalConfig), targetId, ctx.dashboardId],
        })
      } else {
        targetId = newId()
        await db.execute({
          sql: `INSERT INTO launches (id, dashboard_id, name, status, config, result) VALUES (?,?,?,?,?,?)`,
          args: [targetId, ctx.dashboardId, name, 'draft', JSON.stringify(finalConfig), '{}'],
        })
      }

      const plan = launchPlan(finalConfig)
      const conjuntos = plan.reduce((n, p) => n + p.adsets.length, 0)
      return {
        id: targetId,
        nome: name,
        status: 'draft',
        resumo: {
          campanhas: plan.length,
          conjuntos,
          anuncios: finalConfig.ads.length,
          estrutura: finalConfig.structure,
          nivel_orcamento: finalConfig.budgetLevel,
          gasto_diario: Math.round(dailyTotal(finalConfig)) / 100,
          moeda: accountCurrency,
        },
        pendencias: launchProblems(finalConfig),
        ...(aviso ? { aviso } : {}),
      }
    },
  },
  {
    name: 'duplicar_rascunho',
    write: true,
    description: 'Duplica um rascunho existente em 1 a 10 cópias salvas (ideal para lançar várias campanhas 1-1-X da mesma oferta em lote). Requer permissão em Conectar IA.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'ID do rascunho a duplicar.' },
        quantidade: { type: 'number', description: 'Número de cópias (1 a 10, padrão 1).' },
        nome_base: { type: 'string', description: 'Nome base opcional para as cópias.' },
        nomes: { type: 'array', items: { type: 'string' }, description: 'Lista explícita de nomes (1 a 10). Se informada, ignora quantidade.' },
        manter_inicio: { type: 'boolean', description: 'Manter horário de início agendado (padrão false).' },
      },
      required: ['id'],
    },
    async run(ctx, a) {
      const policy = await getMcpLaunchPolicy(ctx.dashboardId)
      const denied = checkMcpLaunchPermission(policy, false)
      if (denied) throw new Error(denied)
      const { created } = await duplicateLaunchDrafts(ctx.dashboardId, String(a.id || '').trim(), {
        count: a.quantidade !== undefined ? Number(a.quantidade) : undefined,
        names: Array.isArray(a.nomes) ? a.nomes.map(String) : undefined,
        nameBase: typeof a.nome_base === 'string' ? a.nome_base : undefined,
        keepStartAt: a.manter_inicio === true,
      })
      return { criados: created.map(({ id, name }) => ({ id, nome: name })) }
    },
  },
  {
    name: 'publicar_campanha',
    write: true,
    openWorld: true,
    description: 'Valida ou publica de 1 a 10 rascunhos na Meta (pausados por padrão). Ativar exige "Permitir ativar campanhas automaticamente" em Conectar IA e respeita o teto diário.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'ID de um único rascunho.' },
        ids: { type: 'array', items: { type: 'string' }, description: 'Lista de IDs de rascunhos (máx. 10).' },
        ativar: { type: 'boolean', description: 'Ativar após criar na Meta (padrão false = pausada).' },
        apenas_validar: { type: 'boolean', description: 'Confere na Meta sem criar nada (padrão false).' },
      },
    },
    async run(ctx, a) {
      const activate = a.ativar === true
      const checkOnly = a.apenas_validar === true
      const policy = await getMcpLaunchPolicy(ctx.dashboardId)
      const denied = checkMcpLaunchPermission(policy, activate && !checkOnly)
      if (denied) throw new Error(denied)

      const list = Array.from(new Set(
        (Array.isArray(a.ids) ? a.ids : a.id ? [a.id] : []).map((x) => String(x ?? '').trim()).filter(Boolean),
      ))
      if (!list.length) throw new Error('Informe "id" ou "ids" do(s) rascunho(s).')
      if (list.length > 10) throw new Error('Publique no máximo 10 rascunhos por chamada.')

      await initDb()
      if (activate && !checkOnly) {
        const placeholders = list.map(() => '?').join(',')
        const rowsRes = await db.execute({
          sql: `SELECT id, status, config FROM launches WHERE dashboard_id = ? AND status != 'template' AND id IN (${placeholders})`,
          args: [ctx.dashboardId, ...list],
        })
        const additions = (rowsRes.rows)
          .filter((r) => r.status !== 'done')
          .map((r) => {
            const cfg = normalizeLaunch(JSON.parse(String(r.config || '{}')))
            return { accountId: cfg.accountId, dailyCents: dailyTotal(cfg) }
          })
        const overCap = await checkLaunchBudgetCap(ctx.dashboardId, additions)
        if (overCap) throw new Error(overCap)
      }

      const deadline = Date.now() + 38000
      const resultados: Record<string, unknown>[] = []
      for (const launchId of list) {
        if (Date.now() > deadline) {
          resultados.push({ id: launchId, status: 'pendente', mensagem: 'Tempo limite da chamada atingido. Chame publicar_campanha novamente para continuar.' })
          continue
        }
        try {
          const out = await publishLaunch(ctx.dashboardId, launchId, activate, checkOnly)
          resultados.push({
            id: launchId,
            status: out.done ? (checkOnly ? 'validado' : 'publicado') : 'parcial',
            ativa: out.result.active === true,
            ids_criados: out.result.ids,
            avisos: out.result.warnings,
            ...(out.waiting ? { aguardando: out.waiting } : {}),
            ...(!out.done ? { proxima_acao: 'Chame publicar_campanha novamente com este id para concluir o restante.' } : {}),
          })
        } catch (e) {
          resultados.push({ id: launchId, status: 'erro', erro: errMessage(e) || 'Falha ao publicar.', ...(errHelp(e) ? { ajuda: errHelp(e) } : {}) })
        }
      }
      return { resultados }
    },
  },
]
