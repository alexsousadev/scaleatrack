import { errHelp, errMessage } from '@/lib/errors'
import { Field, Modal } from '../../../components/ui/ui'
import { useState } from 'react'

export function PixelDialog({ business, account, suggestion, onClose, onCreate }: { business: string; account: string; suggestion: string; onClose: () => void; onCreate: (name: string) => Promise<void> }) {
  const [name, setName] = useState(suggestion)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try { await onCreate(name.trim()) } catch (err) { setError([errMessage(err), errHelp(err)].filter(Boolean).join(' ')); setBusy(false) }
  }
  return (
    <Modal title="Criar pixel na Meta" description={business ? `Ele é criado na BM ${business} e liberado para a conta ${account}.` : `Ele é criado na conta ${account}.`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Nome do pixel" hint="A Meta não deixa apagar um pixel depois de criado."><input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={100} placeholder="Ex: computacion-movimento" className="field w-full" /></Field>
        {error && <p role="alert" className="text-sm text-bad">{error}</p>}
        <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className="btn">Cancelar</button><button disabled={busy || !name.trim()} className="btn btn-primary">{busy ? 'Criando...' : 'Criar pixel'}</button></div>
      </form>
    </Modal>
  )
}

export function PublishDialog({ summary, total, onClose, onConfirm }: { summary: string; total: string; onClose: () => void; onConfirm: (activate: boolean) => void }) {
  const [activate, setActivate] = useState(false)
  return (
    <Modal title="Publicar na Meta" description={summary} onClose={onClose}
           footer={<><button onClick={onClose} className="btn">Cancelar</button><button onClick={() => onConfirm(activate)} className="btn btn-primary">{activate ? 'Criar e ativar' : 'Criar pausada'}</button></>}>
      <div role="radiogroup" aria-label="Como publicar" className="space-y-3">
        {([[false, 'Criar pausada', 'Não gasta nada. Você revisa e ativa a campanha quando quiser.'], [true, 'Criar e ativar agora', `Começa a rodar depois da revisão da Meta e pode gastar cerca de ${total} por dia.`]] as const).map(([v, title, text]) => (
          <label key={title} className={`flex cursor-pointer gap-3 rounded-lg border p-3 ${activate === v ? 'border-brand bg-brand/10' : 'border-line'}`}>
            <input type="radio" name="activate" checked={activate === v} onChange={() => setActivate(v)} className="mt-1 accent-brand" />
            <span><span className="block text-sm font-medium">{title}</span><span className="block text-sm text-muted">{text}</span></span>
          </label>
        ))}
      </div>
    </Modal>
  )
}

export function TemplateDialog({ onClose, onSave }: { onClose: () => void; onSave: (name: string) => Promise<void> }) {
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  return (
    <Modal title="Salvar como modelo" description="Guarda tudo, menos o nome da campanha, o horário e os arquivos." onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); onSave(name.trim()).catch((err) => setError(err.message)) }}>
        <Field label="Nome do modelo"><input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Ex: Espanhol mundo, CBO 20" className="field w-full" /></Field>
        {error && <p role="alert" className="text-sm text-bad">{error}</p>}
        <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className="btn">Cancelar</button><button disabled={!name.trim()} className="btn btn-primary">Salvar modelo</button></div>
      </form>
    </Modal>
  )
}
