import type { DaypartVerdict } from '@/lib/rules/hourly-schedule'

export type ViewMode = 'profit' | 'compare' | 'sales' | 'heatmap'

export const MODES: [ViewMode, string][] = [
  ['profit', 'Lucro por hora'],
  ['compare', 'Receita × Gasto'],
  ['sales', 'Vendas por hora'],
  ['heatmap', 'Semana × Hora'],
]

export const VERDICT_META: Record<DaypartVerdict, { label: string; badge: string; bar: string }> = {
  keep: { label: 'Manter', badge: 'bg-good/15 text-good', bar: 'bg-good' },
  pause: { label: 'Avaliar pausar', badge: 'bg-bad/15 text-bad', bar: 'bg-bad' },
  watch: { label: 'Observar', badge: 'bg-warn/15 text-warn', bar: 'bg-warn' },
  idle: { label: 'Sem dados', badge: 'bg-panel-2 text-muted', bar: 'bg-line' },
}

export const WEEKDAYS = [['Seg', 1], ['Ter', 2], ['Qua', 3], ['Qui', 4], ['Sex', 5], ['Sáb', 6], ['Dom', 0]] as const

export const padHour = (h: number) => `${String(h).padStart(2, '0')}h`
export const hourSpan = (h: number) => `${padHour(h)}–${padHour((h + 1) % 24)}`
