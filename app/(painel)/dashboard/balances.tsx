'use client'

import { useEffect, useState } from 'react'
import Icon from '../../components/ui/icons'
import { money, num } from '../../components/ui/ui'
import type { LiveAccount } from '@/lib/offers/offers'
import AccountDetail from './account-detail'
import Cashflow from './cashflow'

export type Account = {
  id: string; accountId: string; name: string | null; currency: string | null; enabled: boolean; prepaid: boolean; balance: number; low: boolean
  fundingSourceLabel: string | null; billingThresholdCents: number; live: LiveAccount | null
}
const count = (n: number) => `${num(n)} ${n === 1 ? 'campanha ativa' : 'campanhas ativas'}`
const HIDE_KEY = 'rt_balances_hide'

/** Saldo de cada conta. As que tem campanha no ar vem primeiro e em verde; o resto pode ser ocultado. */
export default function Balances({ accounts, currency, reload }: { accounts: Account[]; currency: string; reload: () => void }) {
  const [hide, setHide] = useState(false)
  useEffect(() => { try { setHide(localStorage.getItem(HIDE_KEY) === '1') } catch {} }, [])
  const toggle = () => setHide((h) => { try { localStorage.setItem(HIDE_KEY, h ? '0' : '1') } catch {} return !h })

  const isLive = (a: Account) => a.enabled && !!a.live
  const live = accounts.filter(isLive)
  const rest = accounts.filter((a) => !isLive(a)).sort((a, b) => Number(b.enabled) - Number(a.enabled))
  const grid = 'grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4'

  return (
    <div className="space-y-5">
      {live.length > 0 ? (
        <div>
          <h3 className="mb-2.5 flex items-center gap-2 text-sm font-medium"><span className="h-2 w-2 rounded-full bg-good" aria-hidden="true" />Com oferta ativa <span className="font-normal text-muted">{num(live.length)}</span></h3>
          <ul className={grid}>{live.map((a) => <AccountCard key={a.id} account={a} currency={currency} live reload={reload} />)}</ul>
        </div>
      ) : <p className="text-sm text-muted">Nenhuma conta ligada tem campanha ativa agora.</p>}
      {rest.length > 0 && (
        <div>
          <div className="flex items-center gap-2 text-sm">
            <h3 className="font-medium text-muted">Sem oferta ativa <span className="font-normal">{num(rest.length)}</span></h3>
            <button type="button" onClick={toggle} aria-expanded={!hide} className="btn ml-auto h-8 text-xs">{hide ? `Mostrar ${num(rest.length)}` : 'Ocultar'}<Icon name="chevron" className={`h-3.5 w-3.5 transition-transform ${hide ? '' : 'rotate-180'}`} /></button>
          </div>
          {!hide && <ul className={`mt-2.5 ${grid}`}>{rest.map((a) => <AccountCard key={a.id} account={a} currency={currency} reload={reload} />)}</ul>}
        </div>
      )}
      <Cashflow bill={accounts.filter((a) => a.enabled && !a.prepaid).reduce((s, a) => s + a.balance, 0)} prepaid={accounts.filter((a) => a.enabled && a.prepaid).reduce((s, a) => s + a.balance, 0)} currency={currency} />
    </div>
  )
}

function AccountCard({ account: a, currency, live, reload }: { account: Account; currency: string; live?: boolean; reload: () => void }) {
  const [editing, setEditing] = useState(false)
  const [detail, setDetail] = useState(false)
  const [input, setInput] = useState('')
  const [error, setError] = useState('')
  const cur = a.currency || currency
  const limit = Number(a.billingThresholdCents) || 0
  const used = limit ? (a.balance / limit) * 100 : 0
  const empty = a.prepaid && a.low
  const warn = live && (empty || used >= 90)
  const tone = !live ? 'border-line' : warn ? 'border-bad/60 bg-bad/[0.08]' : 'border-good/40 bg-good/[0.07]'
  const funding = a.prepaid ? '' : a.fundingSourceLabel

  async function save(e: React.FormEvent) {
    e.preventDefault()
    const value = parseFloat(input.replace(/\./g, '').replace(',', '.'))
    setError('')
    const res = await fetch('/api/integrations/accounts', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: a.id, billingThresholdCents: isNaN(value) ? 0 : Math.round(value * 100) }) }).catch(() => null)
    if (!res?.ok) return setError('Não foi possível salvar. Tente novamente.')
    setEditing(false)
    reload()
  }

  return (
    <li className={`relative flex min-w-0 flex-col rounded-lg border p-4 transition-colors ${tone} ${live ? 'hover:border-fg/40' : ''}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          {/* O nome abre os detalhes, e a area de clique cobre o cartao inteiro. */}
          {live ? <button type="button" aria-haspopup="dialog" onClick={() => setDetail(true)} className="block max-w-full truncate text-left text-sm font-medium after:absolute after:inset-0 after:rounded-lg">{a.name || a.accountId}</button>
            : <div className="truncate text-sm font-medium text-muted" title={a.name ?? undefined}>{a.name || a.accountId}</div>}
          <div className="truncate text-xs text-muted" title={a.fundingSourceLabel ?? undefined}>{a.prepaid ? 'Pré-pago' : 'Pós-pago'}{funding && funding !== a.accountId ? ` · ${funding}` : ''}</div>
        </div>
        {live && <Icon name="chevron" className="h-4 w-4 -rotate-90 text-muted" />}
        {!a.enabled && <span className="tag shrink-0 bg-panel-2 text-muted">Desativada</span>}
      </div>
      <p className="mt-3 flex items-baseline gap-2"><span className={`text-2xl font-semibold tabular-nums ${a.low ? 'text-bad' : live ? '' : 'text-muted'}`}>{money(a.balance, cur)}</span><span className="text-xs text-muted">{a.prepaid ? 'disponível' : 'a pagar'}</span></p>
      {live && a.live && (
        <div className="mt-3">
          <p className="text-xs text-good">{count(a.live.campaigns)}</p>
          <ul className="mt-1.5 space-y-1 text-xs">
            {a.live.groups.slice(0, 3).map((g) => (
              <li key={g.offer ?? ''} className="flex items-start gap-2">
                <span className={`mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full ${g.offer ? 'bg-good' : 'bg-muted'}`} aria-hidden="true" />
                <span className={`line-clamp-2 min-w-0 flex-1 ${g.offer ? '' : 'text-muted'}`}>{g.offer ?? 'Sem oferta vinculada'}</span>
                <span className="shrink-0 tabular-nums text-muted" title={count(g.campaigns.length)}>{num(g.campaigns.length)}</span>
              </li>
            ))}
            {a.live.groups.length > 3 && <li className="pl-3.5 text-brand">e mais {num(a.live.groups.length - 3)}</li>}
          </ul>
        </div>
      )}
      {live && empty && <p className="mt-2 flex items-center gap-1.5 text-xs font-medium text-bad"><Icon name="alert" className="h-3.5 w-3.5 shrink-0" /> Saldo acabando ou zerado. Recarregue na Meta.</p>}

      {!a.prepaid && (
        <div className="mt-auto pt-3">
          {editing ? (
            <form className="relative z-10 flex flex-wrap items-center gap-2" onSubmit={save}>
              <input autoFocus inputMode="decimal" aria-label="Valor em que a Meta cobra o cartão" value={input} onChange={(e) => setInput(e.target.value)} placeholder="415,00" className="field min-w-0 flex-1" />
              <button className="btn btn-primary">Salvar</button>
              <button type="button" onClick={() => setEditing(false)} aria-label="Cancelar" className="btn px-2.5"><Icon name="close" /></button>
              {error && <p role="alert" className="w-full text-xs text-bad">{error}</p>}
            </form>
          ) : <>
            {limit > 0 && (
              <div className="mb-2 h-1.5 overflow-hidden rounded-full bg-ink" aria-hidden="true"><div className={`h-full rounded-full ${used >= 90 ? 'bg-bad' : used >= 70 ? 'bg-warn' : 'bg-brand'}`} style={{ width: `${Math.min(100, used > 0 ? Math.max(1, used) : 0)}%` }} /></div>
            )}
            <button type="button" className="relative z-10 flex max-w-full items-center gap-2 text-left text-xs text-muted hover:text-fg" onClick={() => { setEditing(true); setInput(limit > 0 ? (limit / 100).toFixed(2).replace('.', ',') : '') }}>
              {limit ? <span>Cobra em <b className="font-semibold tabular-nums text-fg">{money(limit, cur)}</b> · restam {money(Math.max(0, limit - a.balance), cur)}</span> : 'Definir valor de cobrança'}
              <Icon name="edit" className="h-3.5 w-3.5 shrink-0" />
            </button>
          </>}
        </div>
      )}
      {detail && a.live && <AccountDetail account={a} live={a.live} currency={currency} onClose={() => setDetail(false)} />}
    </li>
  )
}
