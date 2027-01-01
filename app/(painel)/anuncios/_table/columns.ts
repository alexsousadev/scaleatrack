import { verdict } from './helpers'

export type LevelId = 'account' | 'campaign' | 'adset' | 'ad'

export const LEVELS = [
  { id: 'account', label: 'Contas', title: 'Contas' },
  { id: 'campaign', label: 'Campanhas', title: 'Campanhas' },
  { id: 'adset', label: 'Conjuntos', title: 'Conjuntos' },
  { id: 'ad', label: 'Anúncios', title: 'Anúncios' },
] satisfies { id: LevelId; label: string; title: string }[]

export const STATUS_OPTIONS = [
  { id: '', label: 'Todos' },
  { id: 'ACTIVE', label: 'Ligados' },
  { id: 'PAUSED', label: 'Desligados' },
  { id: 'red', label: 'No vermelho' },
  { id: 'sales', label: 'Com venda' },
  { id: 'pending', label: 'Com pendente' },
  { id: 'refused', label: 'Com recusa' },
  { id: 'spend', label: 'Com gasto no período' },
]

export type ColumnKey =
  | 'bid'
  | 'spend'
  | 'sales'
  | 'pendingSales'
  | 'refusedSales'
  | 'revenue'
  | 'profit'
  | 'roas'
  | 'margin'
  | 'cpa'
  | 'arpu'
  | 'costPerIc'
  | 'cpc'
  | 'ctr'
  | 'connect'
  | 'conversion'
  | 'cpm'
  | 'impressions'
  | 'frequency'
  | 'assisted'
  | 'clicks'
  | 'visits'
  | 'ic'
  | 'icRate'
  | 'id'
  | 'campaignId'
  | 'adsetId'
  | 'adId'
  | 'verdict'

interface ColumnDef {
  key: ColumnKey
  label: string
  defaultVisible: boolean
}

export const ALL_COLUMNS: ColumnDef[] = [
  { key: 'bid', label: 'Lance', defaultVisible: true },
  { key: 'spend', label: 'Gasto', defaultVisible: true },
  { key: 'sales', label: 'Vendas', defaultVisible: true },
  { key: 'pendingSales', label: 'Vendas Pendentes', defaultVisible: true },
  { key: 'refusedSales', label: 'Recusadas', defaultVisible: true },
  { key: 'revenue', label: 'Faturamento', defaultVisible: true },
  { key: 'profit', label: 'Lucro', defaultVisible: true },
  { key: 'roas', label: 'ROAS', defaultVisible: true },
  { key: 'margin', label: 'Margem', defaultVisible: false },
  { key: 'cpa', label: 'CPA', defaultVisible: true },
  { key: 'arpu', label: 'ARPU', defaultVisible: true },
  { key: 'costPerIc', label: 'Custo por IC', defaultVisible: false },
  { key: 'cpc', label: 'CPC', defaultVisible: true },
  { key: 'ctr', label: 'CTR', defaultVisible: false },
  { key: 'cpm', label: 'CPM', defaultVisible: true },
  { key: 'impressions', label: 'Impressões', defaultVisible: true },
  { key: 'frequency', label: 'Frequência', defaultVisible: true },
  { key: 'assisted', label: 'Assistiu', defaultVisible: false },
  { key: 'clicks', label: 'Cliques no link', defaultVisible: true },
  { key: 'visits', label: 'Visitas', defaultVisible: true },
  { key: 'ic', label: 'IC', defaultVisible: false },
  { key: 'connect', label: 'Connect', defaultVisible: false },
  { key: 'conversion', label: 'Conv.', defaultVisible: false },
  { key: 'icRate', label: 'IC.Check', defaultVisible: false },
  { key: 'id', label: 'ID', defaultVisible: false },
  { key: 'campaignId', label: 'ID Campanha', defaultVisible: false },
  { key: 'adsetId', label: 'ID Conjunto', defaultVisible: false },
  { key: 'adId', label: 'ID Anúncio', defaultVisible: false },
  { key: 'verdict', label: 'Veredito', defaultVisible: true },
]

export const STORAGE_KEY = 'scaletrack_ad_columns_v3'
export const PREV_STORAGE_KEY = 'scaletrack_ad_columns_v2'

export function getInitialColumns(): ColumnKey[] {
  if (typeof window === 'undefined') {
    return ALL_COLUMNS.filter((c) => c.defaultVisible).map((c) => c.key)
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed) && parsed.length > 0) return parsed
    }
    const prev = localStorage.getItem(PREV_STORAGE_KEY)
    if (prev) {
      const parsed = JSON.parse(prev)
      if (Array.isArray(parsed) && parsed.length > 0) {
        if (!parsed.includes('refusedSales')) {
          const next = [...parsed]
          const afterPending = next.indexOf('pendingSales')
          const afterSales = next.indexOf('sales')
          if (afterPending >= 0) next.splice(afterPending + 1, 0, 'refusedSales')
          else if (afterSales >= 0) next.splice(afterSales + 1, 0, 'refusedSales')
          else next.push('refusedSales')
          return next
        }
        return parsed
      }
    }
  } catch {}
  return ALL_COLUMNS.filter((c) => c.defaultVisible).map((c) => c.key)
}
