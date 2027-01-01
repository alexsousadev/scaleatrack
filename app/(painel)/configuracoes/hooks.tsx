'use client'

import { useEffect, useState } from 'react'
import { errMessage } from '@/lib/errors'
import Icon from '../../components/ui/icons'
import { Field, Loading, Switch, usePanel } from '../../components/ui/ui'

type Hook = { id: string; kind: string; name: string; host: string; chatId: string; events: string[]; active: boolean }

const KINDS = [['telegram', 'Telegram'], ['discord', 'Discord'], ['slack', 'Slack'], ['webhook', 'Webhook (n8n, Make)']] as const
const EVENTS = [['venda_aprovada', 'Venda aprovada'], ['reembolso', 'Reembolso'], ['regra_executada', 'Regra executada'], ['stop_loss', 'Stop-loss']] as const
const kindName = (k: string) => KINDS.find(([id]) => id === k)?.[1] ?? k

async function call(body: object) {
  const res = await fetch('/api/hooks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
  const j = await res?.json().catch(() => null)
  if (!res?.ok) throw new Error(j?.error || 'Não foi possível salvar. Tente de novo.')
  return j
}

export default function Hooks() {
  const { dashboardId } = usePanel()
  const [hooks, setHooks] = useState<Hook[] | null>(null)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [kind, setKind] = useState<string>('telegram')
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [chatId, setChatId] = useState('')
  const [events, setEvents] = useState<string[]>(['venda_aprovada'])
  const [busy, setBusy] = useState('')

  useEffect(() => {
    if (!dashboardId) return
    fetch(`/api/hooks?dashboardId=${encodeURIComponent(dashboardId)}`).then((r) => r.json()).then((j) => setHooks(j.hooks)).catch(() => setError('Não foi possível carregar os destinos.'))
  }, [dashboardId])

  async function run(id: string, body: object, ok?: string) {
    setBusy(id); setError(''); setNote('')
    try { const j = await call({ dashboardId, ...body }); if (j.hooks) setHooks(j.hooks); if (ok) setNote(ok); return true }
    catch (e) { setError(errMessage(e)); return false }
    finally { setBusy('') }
  }

  if (!hooks) return error ? <p role="alert" className="text-sm text-bad">{error}</p> : <Loading rows={3} />
  return (
    <section className="card p-4 md:p-5">
      <h2 className="font-semibold">Webhooks de saída</h2>
      <p className="text-sm text-muted">Receba vendas, reembolsos, regras e stop-loss no Telegram, Discord, Slack ou em qualquer automação.</p>
      {error && <p role="alert" className="mt-3 rounded-lg border border-bad/40 bg-bad/10 px-4 py-3 text-sm text-bad">{error}</p>}
      {note && <p role="status" className="mt-3 text-sm text-good">{note}</p>}

      <ul className="mt-4 divide-y divide-line/60 border-t border-line">
        {hooks.map((h) => (
          <li key={h.id} className="flex flex-wrap items-center gap-3 py-3">
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{h.name || kindName(h.kind)} <span className="font-normal text-muted">· {kindName(h.kind)} · {h.host}</span></div>
              <div className="text-xs text-muted">{h.events.map((e) => EVENTS.find(([id]) => id === e)?.[1] ?? e).join(', ')}</div>
            </div>
            <button className="btn" disabled={busy === h.id} onClick={() => void run(h.id, { action: 'test', id: h.id }, 'Teste enviado.')}>Testar</button>
            <Switch checked={h.active} onChange={(active) => void run(h.id, { action: 'toggle', id: h.id, active })} label={`Ativar ${h.name || kindName(h.kind)}`} />
            <button className="btn px-2.5" aria-label="Remover" disabled={busy === h.id} onClick={() => void run(h.id, { action: 'delete', id: h.id })}><Icon name="close" /></button>
          </li>
        ))}
        {!hooks.length && <li className="py-3 text-sm text-muted">Nenhum destino ainda.</li>}
      </ul>

      <form className="mt-4 space-y-3 border-t border-line pt-4" onSubmit={async (e) => {
        e.preventDefault()
        if (await run('new', { action: 'save', kind, name, url, chatId, events }, 'Destino salvo.')) { setName(''); setUrl(''); setChatId('') }
      }}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Tipo"><select value={kind} onChange={(e) => setKind(e.target.value)} className="field w-full">{KINDS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></Field>
          <Field label="Nome (opcional)"><input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} className="field w-full" /></Field>
        </div>
        <Field label={kind === 'telegram' ? 'Token do bot (ou URL completa)' : 'URL (https)'} hint={kind === 'telegram' ? 'Ex.: 123456:ABC... criado no @BotFather' : undefined}>
          <input required value={url} onChange={(e) => setUrl(e.target.value)} autoComplete="off" className="field w-full" />
        </Field>
        {kind === 'telegram' && <Field label="chat_id"><input required value={chatId} onChange={(e) => setChatId(e.target.value)} className="field w-full" /></Field>}
        <div className="flex flex-wrap gap-x-5 gap-y-2" role="group" aria-label="Eventos">
          {EVENTS.map(([id, label]) => (
            <label key={id} className="flex cursor-pointer items-center gap-2 text-sm">
              <input type="checkbox" checked={events.includes(id)} onChange={() => setEvents((v) => (v.includes(id) ? v.filter((x) => x !== id) : [...v, id]))} className="h-4 w-4" />{label}
            </label>
          ))}
        </div>
        <button className="btn btn-primary" disabled={busy === 'new'}><Icon name="plus" /> Adicionar destino</button>
      </form>
    </section>
  )
}
