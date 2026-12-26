export type CampaignOption = {
  id: string
  name: string
  accountId: string
  status: string | null
  offer: string | null
}

export type AdsetOption = {
  id: string
  name: string
  status: string | null
  ads: { id: string; name: string; status: string | null }[]
}

export type ManualOrderSaved = {
  orderId: string
  status: 'paid' | 'waiting_payment'
  createdAtLocal: string
  campaignName: string | null
  adName: string | null
}
