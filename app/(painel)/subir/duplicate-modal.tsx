'use client'

import { useMemo, useState } from 'react'
import { errMessage } from '@/lib/errors'
import { previewDuplicateNames, stripCopySuffix } from '@/lib/launch/launch'
import { Field, Modal } from '../../components/ui/ui'

export default function DuplicateDraftModal({
  dashboardId,
  source,
  existingNames,
  onClose,
  onCreated,
}: {
  dashboardId: string
  source: { id: string; name: string }
  existingNames: string[]
  onClose: () => void
  onCreated: (created: { id: string; name: string }[], openFirst: boolean) => Promise<void> | void
}) {
  const [nameBase, setNameBase] = useState(() => stripCopySuffix(source.name) || source.name)
  const [count, setCount] = useState(1)
  const [keepStartAt, setKeepStartAt] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const names = useMemo(() => previewDuplicateNames(nameBase, count, existingNames), [nameBase, count, existingNames])

  async function submit(openFirst: boolean) {
    setBusy(true)
    setError('')
    try {
      const res = await fetch('/api/launch/duplicate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dashboardId, id: source.id, count, nameBase: nameBase.trim(), keepStartAt }),
      }).catch(() => null)
      const j = await res?.json().catch(() => null)
      if (!res?.ok || !Array.isArray(j?.created)) {
        throw new Error([j?.error || 'Não foi possível duplicar o rascunho.', j?.help].filter(Boolean).join(' '))
      }
      await onCreated(j.created, openFirst)
      onClose()
    } catch (e) {
      setError(errMessage(e) || 'Não foi possível duplicar o rascunho.')
      setBusy(false)
    }
  }

  return (
    <Modal
      title="Duplicar rascunho"
      description={`Copia toda a configuração e os criativos de “${source.name}” para novos rascunhos salvos.`}
      onClose={() => !busy && onClose()}
      footer={
        <>
          <button type="button" onClick={onClose} disabled={busy} className="btn">Cancelar</button>
          {count === 1 ? (
            <>
              <button type="button" onClick={() => void submit(false)} disabled={busy} className="btn">
                {busy ? 'Duplicando...' : 'Salvar na lista'}
              </button>
              <button type="button" onClick={() => void submit(true)} disabled={busy} className="btn btn-primary">
                {busy ? 'Duplicando...' : 'Duplicar e editar'}
              </button>
            </>
          ) : (
            <button type="button" onClick={() => void submit(false)} disabled={busy} className="btn btn-primary">
              {busy ? 'Duplicando...' : `Criar ${count} rascunhos`}
            </button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Nome base das cópias">
          <input
            autoFocus
            value={nameBase}
            maxLength={120}
            onChange={(e) => setNameBase(e.target.value)}
            placeholder="Ex: 20-DEZ-OFERTA-1-1-X"
            className="field w-full"
          />
        </Field>

        <div className="space-y-2">
          <span className="block text-xs text-muted">Quantidade de cópias (1 a 10)</span>
          <div className="flex flex-wrap items-center gap-2">
            {[1, 2, 3, 5].map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={count === n}
                onClick={() => setCount(n)}
                className={`btn tabular-nums ${count === n ? 'border-brand bg-brand/15' : ''}`}
              >
                {n}
              </button>
            ))}
            <input
              type="number"
              min={1}
              max={10}
              aria-label="Quantidade de cópias"
              value={count}
              onChange={(e) => setCount(Math.min(10, Math.max(1, Math.trunc(Number(e.target.value) || 1))))}
              className="field w-20 tabular-nums"
            />
          </div>
        </div>

        <label className="flex cursor-pointer items-center gap-2.5 text-sm">
          <input type="checkbox" checked={keepStartAt} onChange={(e) => setKeepStartAt(e.target.checked)} className="h-4 w-4 shrink-0" />
          <span>Manter horário de início agendado</span>
        </label>

        <div className="rounded-lg border border-line bg-ink/40 p-3 text-xs">
          <p className="font-medium text-muted">Rascunhos que serão criados:</p>
          <ul className="mt-1.5 space-y-1 text-fg">
            {names.slice(0, 5).map((n) => <li key={n} className="truncate">{n}</li>)}
            {names.length > 5 && <li className="text-muted">+ {names.length - 5} outro(s)...</li>}
          </ul>
        </div>

        {error && <p role="alert" className="text-sm text-bad">{error}</p>}
      </div>
    </Modal>
  )
}
