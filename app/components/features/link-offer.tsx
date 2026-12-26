'use client'

import { useEffect, useState } from 'react'
import { errMessage } from '@/lib/errors'
import { Field, Modal, usePanel } from '../ui/ui'

async function call(method: string, body: object) {
  const res = await fetch('/api/offers', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
  if (!res?.ok) throw new Error((await res?.json().catch(() => null))?.error || 'Não foi possível salvar. Tente novamente.')
}

/** Produto vendido sem oferta: liga a uma que ja existe ou cria outra. Vale para as vendas antigas e as proximas. */
export default function LinkOffer({ product, onClose, onDone }: { product: string; onClose: () => void; onDone?: () => void | Promise<void> }) {
  const { dashboardId } = usePanel()
  const [offers, setOffers] = useState<{ id: string; name: string }[] | null>(null)
  const [picked, setPicked] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    fetch(`/api/offers?dashboardId=${dashboardId}`).then((r) => (r.ok ? r.json() : Promise.reject())).then((j) => setOffers(j.offers))
      .catch(() => setError('Não foi possível carregar as ofertas. Feche e tente de novo.'))
  }, [dashboardId])

  async function run(kind: string, action: () => Promise<void>) {
    setBusy(kind)
    setError('')
    try {
      await action()
      await onDone?.()
      // Dashboard, Campanhas, Vendas e Ofertas recalculam com este aviso.
      window.dispatchEvent(new Event('scaletrack:meta-sync'))
      onClose()
    } catch (e) { setError(errMessage(e)); setBusy('') }
  }

  return (
    <Modal title="Vincular a uma oferta" description={product} onClose={onClose}>
      <p className="text-sm text-muted">Todas as vendas deste produto, as antigas e as próximas, passam a contar na oferta escolhida.</p>
      {offers?.length !== 0 && (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void run('link', () => call('PATCH', { dashboardId, id: picked, addProduct: product })) }}>
          <Field label="Oferta cadastrada">
            <select value={picked} disabled={!offers} onChange={(e) => setPicked(e.target.value)} className="field w-full">
              <option value="">{offers ? 'Escolha a oferta' : 'Carregando...'}</option>
              {offers?.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </Field>
          <button disabled={!picked || !!busy} className="btn btn-primary w-full">{busy === 'link' ? 'Vinculando...' : 'Vincular a esta oferta'}</button>
        </form>
      )}
      <div className="space-y-3 border-t border-line pt-4">
        <p className="text-sm text-muted">Ainda não cadastrou? Crie com o nome do produto e configure depois.</p>
        <button type="button" disabled={!!busy} onClick={() => run('create', () => call('POST', { dashboardId, name: product, products: [product] }))} className="btn w-full">{busy === 'create' ? 'Criando...' : 'Criar oferta nova'}</button>
      </div>
      {error && <p role="alert" className="text-sm text-bad">{error}</p>}
    </Modal>
  )
}
