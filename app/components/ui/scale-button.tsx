'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { usePanel } from './ui'

/** Cria um rascunho no Subir com o criativo que ja esta na Meta e abre a tela. */
export default function ScaleButton({ adId, className = 'btn' }: { adId: string; className?: string }) {
  const router = useRouter()
  const { dashboardId } = usePanel()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function go() {
    setBusy(true); setError('')
    const res = await fetch('/api/launch/from-ad', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dashboardId, adId }) }).catch(() => null)
    const j = await res?.json().catch(() => null)
    if (res?.ok && j?.id) { router.push(`/subir?id=${encodeURIComponent(j.id)}`); return }
    setError([j?.error || 'Não foi possível criar o rascunho.', j?.help].filter(Boolean).join(' '))
    setBusy(false)
  }
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button type="button" onClick={(e) => { e.stopPropagation(); void go() }} disabled={busy} className={className}>{busy ? 'Criando rascunho...' : 'Escalar no Subir'}</button>
      {error && <span role="alert" className="max-w-64 text-xs text-bad">{error}</span>}
    </span>
  )
}
