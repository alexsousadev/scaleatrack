'use client'

import { useEffect, useState } from 'react'
import { cachedJson, clearCachedJson } from '../../components/ui/cached-json'
import Icon from '../../components/ui/icons'
import { Modal, Switch, money, usePanel } from '../../components/ui/ui'
import type { Offer } from './types'

type Item = { id: string; scope: 'offer' | 'account'; targetId: string; targetName: string; maxLossCents: number; action: 'pause' | 'notify'; active: boolean; lastFiredOn: string | null }

export default function StopLosses({ offers }: { offers: Offer[] }) {
  const { dashboardId, currency } = usePanel()
  const [data, setData] = useState<{ items: Item[]; accounts: { id: string; name: string }[] } | null>(null)
  const [error, setError] = useState('')
  const [form, setForm] = useState<{ scope: 'offer' | 'account'; targetId: string; max: string; action: 'pause' | 'notify' } | null>(null)

  const load = (force = false) => { if (dashboardId) cachedJson(`/api/rules/stop-loss?dashboardId=${dashboardId}`, (j) => { setData(j); setError('') }, { force }).catch((e) => setError(e.message)) }
  useEffect(() => load(), [dashboardId])

  async function call(method: string, body: object) {
    const res = await fetch('/api/rules/stop-loss', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dashboardId, ...body }) }).catch(() => null)
    const j = await res?.json().catch(() => null)
    if (!res?.ok) { setError(j?.error || 'Não foi possível salvar. Tente novamente.'); return false }
    setError('')
    clearCachedJson(`/api/rules/stop-loss`)
    load(true)
    return true
  }

  const targets = form?.scope === 'account' ? data?.accounts ?? [] : offers

  return (
    <section className="space-y-3">
      <div className="flex items-center gap-2">
        <h2 className="text-sm font-medium">Stop-loss</h2>
        <p className="text-xs text-muted">Quando o prejuízo de hoje passa do limite, pausa as campanhas e avisa.</p>
        <button type="button" onClick={() => setForm({ scope: 'offer', targetId: '', max: '', action: 'pause' })} className="btn ml-auto"><Icon name="plus" /> Novo stop-loss</button>
      </div>
      {error && <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 px-4 py-3 text-sm text-bad">{error}</p>}
      {data && (data.items.length === 0 ? <p className="card p-4 text-sm text-muted">Nenhum stop-loss. Defina um limite de prejuízo diário por oferta ou conta.</p> : (
        <ul className="card divide-y divide-line/60">
          {data.items.map((s) => (
            <li key={s.id} className={`flex items-center gap-4 p-4 text-sm ${s.active ? '' : 'text-muted'}`}>
              <Switch checked={s.active} label={`${s.active ? 'Desligar' : 'Ligar'} stop-loss de ${s.targetName}`} onChange={(active) => { void call('PATCH', { id: s.id, active }) }} />
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{s.scope === 'offer' ? 'Oferta' : 'Conta'} {s.targetName}</div>
                <div className="text-xs text-muted">{s.action === 'pause' ? 'Pausa as campanhas' : 'Só avisa'} se perder mais de {money(s.maxLossCents, currency)} no dia{s.lastFiredOn ? ` · disparou em ${s.lastFiredOn.split('-').reverse().join('/')}` : ''}</div>
              </div>
              <button type="button" aria-label={`Excluir stop-loss de ${s.targetName}`} onClick={() => { void call('DELETE', { id: s.id }) }} className="btn text-bad">Excluir</button>
            </li>
          ))}
        </ul>
      ))}
      {form && (
        <Modal title="Novo stop-loss" onClose={() => setForm(null)} footer={<><button onClick={() => setForm(null)} className="btn">Cancelar</button>
          <button className="btn btn-primary" onClick={async () => {
            const max = Number(form.max.replace(',', '.'))
            if (await call('POST', { scope: form.scope, targetId: form.targetId, maxLossCents: Math.round(max * 100), action: form.action })) setForm(null)
          }}>Criar</button></>}>
          <div className="space-y-3 text-sm">
            <select aria-label="Aplicar a" value={form.scope} onChange={(e) => setForm({ ...form, scope: e.target.value as 'offer' | 'account', targetId: '' })} className="field w-full">
              <option value="offer">Por oferta</option><option value="account">Por conta de anúncios</option>
            </select>
            <select aria-label="Alvo" value={form.targetId} onChange={(e) => setForm({ ...form, targetId: e.target.value })} className="field w-full">
              <option value="">{form.scope === 'offer' ? 'Escolha a oferta' : 'Escolha a conta'}</option>
              {targets.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            <input aria-label="Prejuízo máximo no dia" inputMode="decimal" placeholder={`Prejuízo máximo no dia (${currency})`} value={form.max} onChange={(e) => setForm({ ...form, max: e.target.value })} className="field w-full" />
            <select aria-label="Ação" value={form.action} onChange={(e) => setForm({ ...form, action: e.target.value as 'pause' | 'notify' })} className="field w-full">
              <option value="pause">Pausar campanhas e avisar</option><option value="notify">Só avisar</option>
            </select>
          </div>
        </Modal>
      )}
    </section>
  )
}
