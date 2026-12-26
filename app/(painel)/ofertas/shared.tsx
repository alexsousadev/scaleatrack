'use client'

import { useState } from 'react'
import { errMessage } from '@/lib/errors'
import { Field, Modal, usePanel } from '../../components/ui/ui'

export type OfferRow = {
  status: 'active' | 'paused'; id: string; name: string; products: string[]; pageUrl: string; checkoutPlatform: string; checkoutLinks: string[]; doneSteps: string[]; createdAt: string
  pixel: { id: string; tokenSuffix: string | null; testCode: string } | null; visits: number; adLanding: string
  merged: { id: string; name: string }[]; linked: string[]
}
export type Product = { name: string; sales: number; bump: boolean }
export type OffersData = { offers: OfferRow[]; products: Product[]; connected: string[]; trackingDomain?: string }

export const STEPS = [
  { id: 'pixel', short: 'Pixel + API' },
  { id: 'script', short: 'Script da página' },
  { id: 'links', short: 'Links de checkout' },
  { id: 'utms', short: 'UTMs dos anúncios' },
] as const
export type StepId = (typeof STEPS)[number]['id']

export function stepDone(o: OfferRow, step: StepId) {
  if (step === 'pixel') return !!o.pixel?.tokenSuffix
  if (step === 'links') return o.checkoutLinks.length > 0
  // Visita recebida prova que o script esta na pagina.
  if (step === 'script') return o.visits > 0 || o.doneSteps.includes('script')
  return o.doneSteps.includes(step)
}
export const doneCount = (o: OfferRow) => STEPS.filter((s) => stepDone(o, s.id)).length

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
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const j = await sendOffer(offer ? 'PATCH' : 'POST', { dashboardId, id: offer?.id, name, pageUrl, products: !offer && initialProduct ? [initialProduct] : undefined })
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
