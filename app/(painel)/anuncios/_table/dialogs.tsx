import AdPreview from '../preview'
import { decimal, Modal, money } from '../../../components/ui/ui'
import { ALL_COLUMNS } from './columns'
import { DuplicateModal } from './helpers'
import type { TableCtx } from './use-meta-table'

export default function TableDialogs({ t }: { t: TableCtx }) {
  const { level, picked, saved, asking, setAsking, copying, setCopying, pausing, setPausing, editing, setEditing, turn, duplicate, saveEdit, pauseSelected, parseCents, currency, modalOpen, setModalOpen, preview, setPreview, tempColumns, toggleColumnTemp, saveCustomColumns } = t
  return (
        <>
          {asking && (
            <Modal title={`Ligar ${level === 'campaign' ? 'a campanha' : level === 'adset' ? 'o conjunto' : 'o anúncio'}?`} description={asking.name} onClose={() => setAsking(null)}
                   footer={<><button type="button" onClick={() => setAsking(null)} className="btn">Cancelar</button><button type="button" onClick={() => turn(asking, true)} className="btn btn-primary">Ligar agora</button></>}>
              <p className="text-sm text-muted">A Meta volta a gastar a verba na hora{Number(asking.budget) > 0 ? `: ${money(asking.budget, asking.accountCurrency || currency)}${Number(asking.dailyBudget) > 0 ? ' por dia' : ' no total'}` : ''}.</p>
            </Modal>
          )}
          {pausing && (
            <Modal title={`Pausar ${picked.length} ${picked.length === 1 ? 'item' : 'itens'}?`} onClose={() => setPausing(false)}
                   footer={<><button type="button" onClick={() => setPausing(false)} className="btn">Cancelar</button><button type="button" onClick={() => void pauseSelected()} className="btn btn-danger">Pausar agora</button></>}>
              <p className="text-sm text-muted">Você economiza {money(saved.value, picked[0]?.accountCurrency || currency)} {saved.label}. A Meta para de gastar na hora.</p>
            </Modal>
          )}
          {editing && (
            <Modal title={editing.kind === 'bid' ? 'Mudar o lance' : 'Mudar o orçamento'} description={editing.row.name} onClose={() => !editing.saving && setEditing(null)}
                   footer={<><button type="button" onClick={() => setEditing(null)} disabled={editing.saving} className="btn">Cancelar</button><button type="button" onClick={() => void saveEdit()} disabled={editing.saving || !parseCents(editing.text)} className="btn btn-primary">{editing.saving ? 'Enviando...' : 'Confirmar e enviar'}</button></>}>
              <form onSubmit={(e) => { e.preventDefault(); void saveEdit() }} className="space-y-3">
                <label className="block text-sm">Novo valor{editing.kind === 'budget' ? (Number(editing.row.lifetimeBudget) > 0 ? ' (total)' : ' (por dia)') : ''}
                  <input autoFocus inputMode="decimal" value={editing.text} onChange={(e) => setEditing({ ...editing, text: e.target.value, error: '' })} className="field mt-1 w-full tabular-nums" />
                </label>
                <p className="text-sm tabular-nums">
                  {money(editing.from, editing.row.accountCurrency || currency)} <span className="text-muted">→</span> <strong>{parseCents(editing.text) ? money(parseCents(editing.text), editing.row.accountCurrency || currency) : '-'}</strong>
                </p>
                {editing.error && <p role="alert" className="text-sm text-bad">{editing.error}</p>}
              </form>
            </Modal>
          )}
          {copying && <DuplicateModal key={copying.id} row={copying} level={level} currency={copying.accountCurrency || currency} onClose={() => setCopying(null)} onSubmit={duplicate} />}
          {preview && <AdPreview key={preview.id} target={preview} onClose={() => setPreview(null)} />}
          {modalOpen && (
            <Modal title="Personalizar colunas" description="Escolha quais métricas aparecem na tabela." onClose={() => setModalOpen(false)}
                   footer={<>
                     <button type="button" onClick={() => setModalOpen(false)} className="btn">Cancelar</button>
                     <button type="button" onClick={saveCustomColumns} className="btn btn-primary">Salvar</button>
                   </>}>
              <div className="grid grid-cols-2 gap-x-4">
                {ALL_COLUMNS.map((col) => (
                  <label key={col.key} className="flex min-h-10 cursor-pointer items-center gap-3 text-sm">
                    <input type="checkbox" checked={tempColumns.includes(col.key)} onChange={() => toggleColumnTemp(col.key)} className="h-4 w-4 shrink-0" />
                    {col.label}
                  </label>
                ))}
              </div>
            </Modal>
          )}
        </>
  )
}
