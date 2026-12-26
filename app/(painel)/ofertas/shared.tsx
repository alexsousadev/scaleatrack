'use client'

import { useState } from 'react'
import { errMessage } from '@/lib/errors'
import { Field, Modal, usePanel } from '../../components/ui/ui'

export type OfferRow = {
  status: 'active' | 'paused'; id: string; name: string; products: string[]; pageUrl: string; checkoutPlatform: string; checkoutLinks: string[]; doneSteps: string[]; createdAt: string
  pixel: { id: string; tokenSuffix: string | null; testCode: string } | null; visits: number; adLanding: string
  merged: { id: string; name: string }[]; linked: string[]
  trafficMode: TrafficMode; organicLinks: number
}
export type TrafficMode = 'paid' | 'organic' | 'both'
export const TRAFFIC_LABEL: Record<TrafficMode, string> = { paid: 'Pago', organic: 'Orgânico', both: 'Pago e orgânico' }
export type Product = { name: string; sales: number; bump: boolean }
export type OffersData = { offers: OfferRow[]; products: Product[]; connected: string[]; trackingDomain?: string }

const ALL_STEPS = [
  { id: 'pixel', short: 'Pixel + API' },
  { id: 'script', short: 'Script da página' },
  { id: 'links', short: 'Links de checkout' },
  { id: 'utms', short: 'UTMs dos anúncios' },
  { id: 'organic', short: 'Links rastreados' },
] as const
export type StepId = (typeof ALL_STEPS)[number]['id']

/** Etapas da Configuração conforme o tipo de tráfego: orgânico troca as UTMs dos anúncios pelos links rastreados. */
export function stepsFor(o: Pick<OfferRow, 'trafficMode'>) {
  const hide: StepId[] = o.trafficMode === 'organic' ? ['utms'] : o.trafficMode === 'both' ? [] : ['organic']
  return ALL_STEPS.filter((s) => !hide.includes(s.id))
}
/** Só o pixel de uma oferta 100% orgânica pode ficar sem fazer. */
export const optionalStep = (o: Pick<OfferRow, 'trafficMode'>, step: StepId) => o.trafficMode === 'organic' && step === 'pixel'

export function stepDone(o: OfferRow, step: StepId) {
  if (step === 'pixel') return !!o.pixel?.tokenSuffix || (optionalStep(o, step) && o.doneSteps.includes('pixel'))
  if (step === 'links') return o.checkoutLinks.length > 0
  if (step === 'organic') return o.organicLinks > 0
  // Visita recebida prova que o script esta na pagina.
  if (step === 'script') return o.visits > 0 || o.doneSteps.includes('script')
  return o.doneSteps.includes(step)
}
export const doneCount = (o: OfferRow) => stepsFor(o).filter((s) => stepDone(o, s.id)).length
export const stepsComplete = (o: OfferRow) => stepsFor(o).every((s) => optionalStep(o, s.id) || stepDone(o, s.id))

export async function sendOffer(method: string, body: Record<string, unknown>) {
  const url = method === 'DELETE' ? `/api/offers?${new URLSearchParams(body as Record<string, string>)}` : '/api/offers'
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: method === 'DELETE' ? undefined : JSON.stringify(body) }).catch(() => null)
  const j = await res?.json().catch(() => ({}))
  if (!res?.ok) throw new Error(j?.error || 'Não foi possível salvar. Tente novamente.')
  return j
}

export function OfferForm({ offer, initialProduct = '', onClose, onSaved, onDelete }: {
  offer?: OfferRow; initialProduct?: string; onClose: () => void; onSaved: (id?: string) => Promise<void>; onDelete?: () => void
}) {
  const { dashboardId } = usePanel()
  const [name, setName] = useState(offer?.name ?? initialProduct)
  const [pageUrl, setPageUrl] = useState(offer?.pageUrl ?? '')
  const [trafficMode, setTrafficMode] = useState<TrafficMode>(offer?.trafficMode ?? 'paid')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const j = await sendOffer(offer ? 'PATCH' : 'POST', { dashboardId, id: offer?.id, name, pageUrl, trafficMode, products: !offer && initialProduct ? [initialProduct] : undefined })
      await onSaved(j.id)
      onClose()
    } catch (err) {
      setError(errMessage(err))
      setBusy(false)
    }
  }

  return (
    <Modal title={offer ? 'Editar oferta' : 'Nova oferta'} onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        <Field label="Nome da oferta" hint="Use o nome do produto na plataforma de venda. É por ele que as vendas entram nesta oferta."><input autoFocus autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Ex: Guía Visual de Hidroponía" className="field w-full" /></Field>
        <Field label="Página de vendas (opcional)" hint="Liga a esta oferta o gasto das campanhas que levam para a página.">
          <input type="url" value={pageUrl} onChange={(e) => setPageUrl(e.target.value)} placeholder="https://seusite.com/oferta" className="field w-full" />
        </Field>
        <Field label="Tipo de tráfego" hint="Orgânico usa links rastreados por canal (Instagram, WhatsApp, TikTok) e não exige pixel.">
          <select value={trafficMode} onChange={(e) => setTrafficMode(e.target.value as TrafficMode)} className="field w-full">
            {(Object.keys(TRAFFIC_LABEL) as TrafficMode[]).map((m) => <option key={m} value={m}>{TRAFFIC_LABEL[m]}</option>)}
          </select>
        </Field>
        {error && <p role="alert" className="text-sm text-bad">{error}</p>}
        <div className="flex justify-end gap-2">
          {onDelete && <button type="button" onClick={onDelete} className="btn btn-danger mr-auto">Excluir</button>}
          <button type="button" onClick={onClose} className="btn">Cancelar</button>
          <button disabled={busy} className="btn btn-primary">{busy ? 'Salvando...' : offer ? 'Salvar' : 'Criar oferta'}</button>
        </div>
      </form>
    </Modal>
  )
}
