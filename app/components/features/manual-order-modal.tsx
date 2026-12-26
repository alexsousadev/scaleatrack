'use client'

import { Modal } from '../ui/ui'
import type { ManualOrderSaved } from './manual-order/types'
import { useManualOrder } from './manual-order/use-manual-order'
import SaleFields from './manual-order/sale-fields'
import AttributionFields from './manual-order/attribution-fields'

export type { ManualOrderSaved }

export default function ManualOrderModal(props: { onClose: () => void; onSaved?: (saved: ManualOrderSaved) => void }) {
  const m = useManualOrder(props)
  const { busy, savedOk, msg, resetFields, submit, onClose } = m
  return (
    <Modal
      wide
      title="Cadastrar venda manual"
      description="Cole o resumo da venda da Cakto para preencher tudo, conectar à campanha/anúncio e enviar IC + Compra para a Meta."
      onClose={onClose}
    >
      <form onSubmit={submit} className="space-y-4">
        <SaleFields m={m} />
        <AttributionFields m={m} />
        {msg && <p role="status" className={`text-xs ${msg.bad ? 'text-bad' : 'text-good'}`}>{msg.text}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          {savedOk && (
            <button type="button" onClick={resetFields} className="btn mr-auto">
              Limpar e cadastrar outra
            </button>
          )}
          <button type="button" onClick={onClose} className="btn">Fechar</button>
          <button type="submit" disabled={busy} className="btn btn-primary">{busy ? 'Salvando...' : 'Cadastrar venda'}</button>
        </div>
      </form>
    </Modal>
  )
}
