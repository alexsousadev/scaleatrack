/** Regras: o que a tela e o motor compartilham. Sem banco aqui. */
import { asArray, asObject } from '../json'
export const LEVELS = { campaign: 'Campanhas', adset: 'Conjuntos', ad: 'Anúncios' } as const
export const ACTIONS = {
  pause: 'Pausar', pause_today: 'Pausar só hoje (religa à 00:00)', activate: 'Ativar', budget_up: 'Aumentar orçamento', budget_down: 'Diminuir orçamento',
  bid_up: 'Aumentar lance (bid cap)', bid_down: 'Diminuir lance (bid cap)',
} as const
export const METRICS = { sales: 'Vendas', refused: 'Vendas recusadas', spend: 'Gasto', cpa: 'CPA', roas: 'ROAS', ic: 'Checkouts iniciados', cost_per_ic: 'Custo por checkout', cpc: 'CPC', ctr: 'CTR (%)' } as const
export const OPS = { lt: '<', lte: '≤', gt: '>', gte: '≥', eq: '=' } as const
export const PERIODS = { today: 'Hoje', yesterday: 'Ontem', last3: 'Últimos 3 dias', last7: 'Últimos 7 dias' } as const
export const FREQUENCIES: Record<number, string> = { 30: 'A cada 30 minutos', 60: 'A cada hora', 120: 'A cada 2 horas', 180: 'A cada 3 horas', 360: 'A cada 6 horas', 720: 'A cada 12 horas' }
export const LIMITS = [1, 2, 3, 5, 10]

export type Level = keyof typeof LEVELS
export type Action = keyof typeof ACTIONS
export type Metric = keyof typeof METRICS
/** Dinheiro em centavos na moeda da operacao; ROAS e vendas como numero. `or`: comeca um grupo novo, ligado ao anterior por OU. */
export type Condition = { metric: Metric; op: keyof typeof OPS; value: number; or?: boolean; period?: keyof typeof PERIODS }
export type RuleConfig = {
  /** Vazio ou ausente: todas as campanhas. O nome e o da hora em que a regra foi salva. */
  campaigns?: { id: string; name: string }[]
  level: Level; nameFilter: string; action: Action; percent: number; limitCents: number
  conditions: Condition[]; period: keyof typeof PERIODS
  when: 'interval' | 'daily'; everyMin: number; hour: number; maxPerDay: number; guard: boolean
}
/** ic pode ser 0 (valor valido); custo por checkout e CPC sem base e CTR sem impressao ficam nulos e nunca casam. ctr em %. */
export type Values = { sales: number; refused?: number | null; spend: number; cpa: number | null; roas: number | null; ic?: number | null; cost_per_ic?: number | null; cpc?: number | null; ctr?: number | null }

export const changesAmount = (a: Action) => a.startsWith('budget') || a.startsWith('bid')
/** Niveis em que a Meta guarda cada coisa: anuncio nao tem orcamento, e o lance fica no conjunto. */
export const levelsFor = (a: Action): Level[] => (a.startsWith('bid') ? ['adset'] : a.startsWith('budget') ? ['campaign', 'adset'] : ['campaign', 'adset', 'ad'])
export const isCut = (a: Action) => a === 'pause' || a === 'pause_today' || a.endsWith('_down')
/** Dentro do grupo vale E; entre os grupos, OU. */
export function groupsOf<T extends { or?: boolean }>(list: T[]): T[][] {
  const out: T[][] = []
  for (const c of list) if (!out.length || c.or) out.push([c]); else out[out.length - 1].push(c)
  return out
}
export const isMoney = (m: Metric) => m === 'spend' || m === 'cpa' || m === 'cost_per_ic' || m === 'cpc'
/** So estas metricas dependem de vendas atribuidas (a protecao de venda sem origem so importa nelas). */
export const readsSales = (list: Pick<Condition, 'metric'>[]) => list.some((x) => x.metric === 'sales' || x.metric === 'cpa' || x.metric === 'roas')
const has = (o: object, k: unknown) => typeof k === 'string' && Object.hasOwn(o, k)

/** Confere tudo o que chega da tela. Devolve a regra limpa ou o motivo da recusa. */
export function cleanRule(input: unknown): RuleConfig | string {
  const c = asObject(input)
  if (!has(LEVELS, c.level) || !has(ACTIONS, c.action) || !has(PERIODS, c.period)) return 'Regra incompleta.'
  const action = c.action as Action
  const level = c.level as Level
  const period = c.period as RuleConfig['period']
  if (!levelsFor(action).includes(level)) return action.startsWith('bid') ? 'O lance fica no conjunto. Escolha Conjuntos.' : 'Anúncio não tem orçamento. Escolha Campanhas ou Conjuntos.'
  if (!Array.isArray(c.conditions) || !c.conditions.length) return 'Adicione pelo menos uma condição.'
  const conditions: Condition[] = []
  for (const raw of c.conditions.slice(0, 6)) {
    const x = asObject(raw)
    const value = x.value === '' || x.value == null ? NaN : Number(x.value)
    if (!has(METRICS, x.metric) || !has(OPS, x.op)) return 'Condição inválida.'
    const metric = x.metric as Metric
    if (!Number.isFinite(value) || value < 0) return `Preencha o valor de ${METRICS[metric]}.`
    if (x.period != null && !has(PERIODS, x.period)) return 'Condição inválida.'
    const own = x.period ? (x.period as Condition['period']) : undefined
    conditions.push({ metric, op: x.op as Condition['op'], value: isMoney(metric) ? Math.round(value) : value, ...(x.or === true && conditions.length ? { or: true } : {}), ...(own && own !== period ? { period: own } : {}) })
  }
  const percent = Number(c.percent), limitCents = Math.round(Number(c.limitCents) || 0)
  if (changesAmount(action)) {
    if (!(percent >= 1 && percent <= (action.endsWith('_up') ? 100 : 90))) return `A mudança deve ser entre 1% e ${action.endsWith('_up') ? 100 : 90}%.`
    if (action.endsWith('_up') && limitCents <= 0) return 'Informe até quanto pode subir. Sem esse teto, a regra aumentaria sem parar.'
  }
  const campaigns = asArray(c.campaigns).slice(0, 200).map((raw) => { const x = asObject(raw); return { id: String(x.id ?? ''), name: String(x.name ?? '').slice(0, 200) } })
  // Id estranho nao pode ser descartado: a lista ficaria vazia e a regra valeria para todas.
  if (campaigns.some((x: { id: string }) => !/^\d+$/.test(x.id))) return 'Campanha inválida. Escolha de novo.'
  const hour = Math.floor(Number(c.hour))
  return {
    campaigns, level, action, conditions, period, percent: changesAmount(action) ? Math.round(percent) : 0, limitCents: changesAmount(action) ? Math.max(0, limitCents) : 0,
    nameFilter: String(c.nameFilter ?? '').trim().slice(0, 100), when: c.when === 'daily' ? 'daily' : 'interval',
    everyMin: Object.hasOwn(FREQUENCIES, String(c.everyMin)) ? Number(c.everyMin) : 60, hour: hour >= 0 && hour <= 23 ? hour : 9,
    maxPerDay: LIMITS.includes(Number(c.maxPerDay)) ? Number(c.maxPerDay) : 1, guard: c.guard !== false,
  }
}

const OPERATORS: Record<keyof typeof OPS, (a: number, b: number) => boolean> = { lt: (a, b) => a < b, lte: (a, b) => a <= b, gt: (a, b) => a > b, gte: (a, b) => a >= b, eq: (a, b) => a === b }
/** CPA sem venda e ROAS sem gasto nao existem: a condicao nao vale, em vez de virar zero. */
export function matches(conditions: Condition[], v: Values, other: Partial<Record<keyof typeof PERIODS, Values>> = {}): boolean {
  return groupsOf(conditions).some((group) => group.every((c) => {
    const got = (c.period && other[c.period] ? other[c.period]! : v)[c.metric]
    return got != null && OPERATORS[c.op](c.metric === 'roas' || c.metric === 'ctr' ? Math.round(got * 100) / 100 : got, c.value)
  }))
}

/** Novo orcamento ou lance, na mesma moeda do valor atual. Nulo: ja esta no limite. */
export function nextAmount(current: number, percent: number, up: boolean, limit: number): number | null {
  let next = Math.round(current * (1 + (up ? percent : -percent) / 100))
  if (limit > 0) next = up ? Math.min(next, Math.floor(limit)) : Math.max(next, Math.ceil(limit))
  return next > 0 && (up ? next > current : next < current) ? next : null
}

/** `last`: ultima conferencia ou, se nunca houve, o momento em que a regra foi ligada. */
export function isDue(c: Pick<RuleConfig, 'when' | 'everyMin' | 'hour'>, lastRun: string | null, startedAt: string, tz: number, now = Date.now()): boolean {
  if (c.when === 'interval') return !lastRun || now - Date.parse(lastRun) >= c.everyMin * 60e3 - 60e3
  const local = new Date(now + tz * 36e5)
  let slot = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), c.hour) - tz * 36e5
  if (slot > now) slot -= 864e5
  return Date.parse(lastRun ?? startedAt) < slot
}

export function periodDays(period: RuleConfig['period'], tz: number, now = Date.now()): [string, string] {
  const day = (ago: number) => new Date(now + tz * 36e5 - ago * 864e5).toISOString().slice(0, 10)
  return period === 'yesterday' ? [day(1), day(1)] : [day(period === 'last3' ? 2 : period === 'last7' ? 6 : 0), day(0)]
}

const cash = (cents: number, currency: string) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency })
const plain = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 2 })
export const conditionText = (c: Condition, currency: string) =>
  `${METRICS[c.metric].replace(/^(Vendas recusadas|Vendas|Gasto|Checkouts iniciados|Custo por checkout)$/, (m) => m.toLowerCase())} ${OPS[c.op]} ${isMoney(c.metric) ? cash(c.value, currency) : plain(c.value)}${c.period ? ` (${PERIODS[c.period].toLowerCase()})` : ''}`
/** Periodos que a regra precisa ler: o dela e os das condicoes. */
export const periodsOf = (c: Pick<RuleConfig, 'period' | 'conditions'>) => [...new Set([c.period, ...c.conditions.map((x) => x.period ?? c.period)])]

/** Pausa so por hoje: religa quando o dia local da pausa ja passou. */
export function resumeDue(pausedAt: string, tz: number, now = Date.now()): boolean {
  const day = (t: number) => new Date(t + tz * 36e5).toISOString().slice(0, 10)
  return day(now) > day(Date.parse(pausedAt))
}
export const conditionsText = (c: RuleConfig, currency: string) => {
  const groups = groupsOf(c.conditions)
  return groups.map((g) => { const t = g.map((x) => conditionText(x, currency)).join(' e '); return groups.length > 1 && g.length > 1 ? `(${t})` : t }).join(' ou ')
}
export const actionText = (c: RuleConfig, currency: string) => {
  const what = LEVELS[c.level].toLowerCase()
  if (!changesAmount(c.action)) return `${ACTIONS[c.action]} ${what}`
  const limit = c.limitCents ? `, ${c.action.endsWith('_up') ? 'até' : 'no mínimo'} ${cash(c.limitCents, currency)}` : ''
  return `${ACTIONS[c.action].replace(' (bid cap)', '')} em ${c.percent}%${limit}`
}
export const whenText = (c: RuleConfig) => (c.when === 'daily' ? `Todo dia às ${c.hour}h` : FREQUENCIES[c.everyMin])
const joinNames = (list: string[]) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} e ${list[list.length - 1]}` : list[0])
export const ruleSentence = (c: RuleConfig, currency: string, offers: string[]) =>
  `${whenText(c)}, ${actionText(c, currency).replace(/^./, (x) => x.toLowerCase())}${changesAmount(c.action) ? ` (${LEVELS[c.level].toLowerCase()})` : ''} ${c.action === 'activate' ? 'que uma regra pausou' : 'que estão no ar'}${c.campaigns?.length ? ` ${c.level === 'campaign' ? '(só' : 'só em'} ${joinNames(c.campaigns.map((x) => x.name))}${c.level === 'campaign' ? ')' : ''}` : offers.length ? ` em ${joinNames(offers)}` : ' em todas as ofertas'}${c.nameFilter ? ` com "${c.nameFilter}" no nome` : ''} se ${conditionsText(c, currency)}, contando ${PERIODS[c.period].toLowerCase()}. No máximo ${c.maxPerDay}x por dia em cada item.`

/** Teto de verba diaria: `total` na moeda da operacao, `accounts` na moeda de cada conta. Centavos; 0 ou ausente = sem teto. */
export type BudgetCap = { total: number; accounts: Record<string, number> }
export function cleanCap(input: unknown): BudgetCap {
  const i = asObject(input)
  const cents = (v: unknown) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n > 0 && n < 1e12 ? n : 0 }
  const accounts: Record<string, number> = {}
  for (const [id, v] of Object.entries(asObject(i.accounts)).slice(0, 100)) if (/^[\w.-]{1,60}$/.test(id) && cents(v)) accounts[id] = cents(v)
  return { total: cents(i.total), accounts }
}
/** Quanto ainda cabe no orcamento (moeda da conta) do item: o menor entre o teto da conta e o da operacao. Nulo: sem teto. `rate` converte conta para operacao. */
export function capRoom(cap: BudgetCap, accountId: string, spentTotal: number, spentAccount: number, rate: number): number | null {
  const rooms: number[] = []
  if (cap.total > 0) rooms.push(Math.max(0, cap.total - spentTotal) / (rate > 0 ? rate : 1))
  if (cap.accounts[accountId] > 0) rooms.push(Math.max(0, cap.accounts[accountId] - spentAccount))
  return rooms.length ? Math.floor(Math.min(...rooms)) : null
}
