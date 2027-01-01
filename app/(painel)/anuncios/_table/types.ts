/** Linha de /api/metrics/adobjects (campanha, conjunto, anuncio ou conta). Valores em centavos, taxas em fracao. */
export type AdRow = {
  id: string
  name: string
  status?: string | null
  ownStatus?: string | null
  accountName?: string
  accountCurrency?: string
  campaignId?: string
  adsetId?: string
  adId?: string
  decision?: string | null
  bidStrategy?: string | null
  refusedRevenue?: number
  budget?: number
  dailyBudget?: number
  lifetimeBudget?: number
  bidAmount?: number
  spend: number
  revenue: number
  profit: number
  approvedOrders: number
  pendingOrders: number
  refusedOrders?: number
  roas?: number | null
  margin?: number | null
  cpa?: number | null
  arpu?: number | null
  costPerIc?: number | null
  cpc?: number | null
  ctr?: number | null
  cpm?: number | null
  frequency?: number | null
  assisted?: number
  impressions?: number
  reach?: number
  clicks?: number
  visits?: number
  ic?: number
  connect?: number | null
  conversion?: number | null
  icRate?: number | null
}
export type AdRowPatch = Partial<Pick<AdRow, 'ownStatus' | 'status' | 'budget' | 'dailyBudget' | 'lifetimeBudget' | 'bidAmount'>>
export type TableNotice = { text: string; bad?: boolean; undo?: AdRow }
export type EditingAmount = { row: AdRow; kind: 'budget' | 'bid'; from: number; text: string; saving: boolean; error: string }
