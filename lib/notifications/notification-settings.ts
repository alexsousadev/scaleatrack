/** Compartilhado entre servidor e tela: nao importar banco aqui. */
export const SOUNDS = [
  { id: 'cash', label: 'Caixa registradora', hint: 'O clássico “ka-ching”' },
  { id: 'coins', label: 'Moedas', hint: 'Moedas caindo' },
  { id: 'bell', label: 'Sino', hint: 'Um toque discreto' },
  { id: 'none', label: 'Sem som', hint: 'Só o aviso na tela' },
] as const
export const DETAILS = [
  { id: 'product', label: 'Nome do produto', hint: 'O que foi vendido' },
  { id: 'campaign', label: 'Campanha', hint: 'Qual anúncio trouxe a venda' },
  { id: 'value', label: 'Só o valor', hint: 'O aviso mais curto possível' },
] as const
export const SUMMARY_HOURS = [
  { hour: 8, hint: 'Começo do dia' },
  { hour: 12, hint: 'Meio do dia' },
  { hour: 18, hint: 'Fim da tarde' },
  { hour: 23, hint: 'Fechamento' },
] as const

export type NotificationSettings = {
  enabled: boolean
  sound: (typeof SOUNDS)[number]['id']
  volume: number
  detail: (typeof DETAILS)[number]['id']
  refunds: boolean
  pending: boolean
  /** Horas locais da operacao. null = nunca silencia. */
  quietFrom: number | null
  quietTo: number | null
  summaryHours: number[]
  /** 'all' = um resumo para cada operacao. */
  summaryDashboard: string
  /** Alertas da Sentinela de Operacao, um por tipo. */
  alertPage: boolean
  alertBalance: boolean
  alertAds: boolean
  alertTracking: boolean
  alertFatigue: boolean
  alertClone: boolean
}

export const DEFAULT_SETTINGS: NotificationSettings = {
  enabled: true, sound: 'cash', volume: 70, detail: 'product', refunds: false, pending: false,
  quietFrom: null, quietTo: null, summaryHours: [], summaryDashboard: 'all',
  alertPage: true, alertBalance: true, alertAds: true, alertTracking: true, alertFatigue: true, alertClone: true,
}

const hourOrNull = (v: unknown) => (Number.isInteger(v) && Number(v) >= 0 && Number(v) <= 23 ? Number(v) : null)

/** Aceita qualquer JSON e devolve sempre uma configuracao valida. */
export function cleanSettings(input: any): NotificationSettings {
  const s = { ...DEFAULT_SETTINGS, ...(input && typeof input === 'object' ? input : {}) }
  const volume = Number(s.volume)
  return {
    enabled: !!s.enabled,
    sound: SOUNDS.some((x) => x.id === s.sound) ? s.sound : DEFAULT_SETTINGS.sound,
    volume: Number.isFinite(volume) ? Math.min(100, Math.max(0, Math.round(volume))) : DEFAULT_SETTINGS.volume,
    detail: DETAILS.some((x) => x.id === s.detail) ? s.detail : DEFAULT_SETTINGS.detail,
    refunds: !!s.refunds,
    pending: !!s.pending,
    quietFrom: hourOrNull(s.quietFrom),
    quietTo: hourOrNull(s.quietTo),
    summaryHours: SUMMARY_HOURS.map((h) => h.hour as number).filter((h) => Array.isArray(s.summaryHours) && s.summaryHours.includes(h)),
    summaryDashboard: String(s.summaryDashboard || 'all'),
    alertPage: !!s.alertPage,
    alertBalance: !!s.alertBalance,
    alertAds: !!s.alertAds,
    alertTracking: !!s.alertTracking,
    alertFatigue: !!s.alertFatigue,
    alertClone: !!s.alertClone,
  }
}

/** O periodo pode virar a meia-noite (22h ate 7h). */
export function isQuiet(s: Pick<NotificationSettings, 'quietFrom' | 'quietTo'>, hour: number) {
  const { quietFrom: from, quietTo: to } = s
  if (from == null || to == null || from === to) return false
  return from < to ? hour >= from && hour < to : hour >= from || hour < to
}

/** Horario escolhido que vence agora. Tolera 1h porque o cron da Vercel pode atrasar ate 59 min. */
export function dueSummaryHour(hours: number[], hour: number) {
  return [...hours].sort((a, b) => b - a).find((h) => hour === h || hour === h + 1) ?? null
}
