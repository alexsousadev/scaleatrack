'use client'

import { useEffect, useState } from 'react'
import { errMessage } from '@/lib/errors'
import Icon from '../../components/ui/icons'
import { Field, Modal, Switch, decimal, num } from '../../components/ui/ui'

export type Account = {
  id: string; account_id: string; name: string | null; profile_name: string | null; business_name: string | null; currency: string; spend_currency_set: string | null; tax_percent: number
  account_status: number | null; enabled: number; active_campaigns: number; offers: string[]; token_expires_at?: string | null
}
const usable = (a: Account) => a.account_status == null || Number(a.account_status) === 1
const currencyOf = (a: Account) => a.spend_currency_set || a.currency
const CURRENCY: Record<string, string> = { BRL: 'Real (R$)', USD: 'Dólar (US$)' }
/** Aliquota que a Meta repassa na nota das contas brasileiras. */
const SUGGESTED_TAX = 12.15

async function patch(body: object) {
  const res = await fetch('/api/integrations/accounts', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
  if (!res?.ok) throw new Error((await res?.json().catch(() => null))?.error || 'Não foi possível salvar. Tente novamente.')
}

/** Contas em tres grupos: com oferta no ar, ligadas sem campanha ativa e desligadas. */
export default function AccountList({ accounts, dashboardId, reload }: { accounts: Account[]; dashboardId: string; reload: () => Promise<void> }) {
  const [search, setSearch] = useState('')
  const [only, setOnly] = useState('')
  const [editing, setEditing] = useState<Account | null>(null)
  const [syncing, setSyncing] = useState<Set<string>>(new Set())
  const [error, setError] = useState('')

  const live = (a: Account) => Number(a.active_campaigns) > 0
  const groups = [
    { id: 'live', title: 'Com oferta ativa', rows: accounts.filter(live) },
    { id: 'idle', title: 'Ligadas, sem campanha ativa', rows: accounts.filter((a) => !live(a) && a.enabled) },
    { id: 'off', title: 'Desligadas', rows: accounts.filter((a) => !live(a) && !a.enabled) },
  ]
  const q = search.trim().toLowerCase()
  const match = (a: Account) => !q || [a.name, a.account_id, a.business_name, a.profile_name, ...a.offers].some((v) => String(v || '').toLowerCase().includes(q))
  const shown = groups.filter((g) => !only || g.id === only)
    .map((g) => ({ ...g, rows: g.rows.filter(match).sort((a, b) => Number(b.enabled) - Number(a.enabled) || Number(b.active_campaigns) - Number(a.active_campaigns) || String(a.name).localeCompare(String(b.name), 'pt-BR')) })).filter((g) => g.rows.length)

  async function turnOff(a: Account) {
    setError('')
    await patch({ id: a.id, enabled: false }).catch((e) => setError(e.message))
    await reload()
  }
  /** Busca campanhas e gasto ja com a configuracao nova; a tela continua livre. */
  async function saved(a: Account, refetch: boolean) {
    setEditing(null)
    await reload()
    if (!refetch) return
    setError('')
    setSyncing((s) => new Set(s).add(a.id))
    const j = await fetch('/api/integrations/sync-meta', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dashboardId, accountId: a.account_id, days: 90 }) }).then((r) => r.json()).catch(() => null)
    const problem = !j ? 'sem resposta' : j.error || j.results?.[0]?.error
    if (problem) setError(`${a.name || a.account_id}: configuração salva, mas os gastos não foram buscados (${problem}). A próxima atualização tenta de novo.`)
    setSyncing((s) => { const next = new Set(s); next.delete(a.id); return next })
    window.dispatchEvent(new Event('scaletrack:meta-sync'))
  }

  return (
    <div className="mt-5">
      <div className="flex flex-wrap items-center gap-2">
        <div role="radiogroup" aria-label="Filtrar contas" className="flex flex-wrap gap-2">
          {[{ id: '', title: 'Todas', total: accounts.length }, ...groups.map((g) => ({ id: g.id, title: g.id === 'idle' ? 'Sem campanha ativa' : g.title, total: g.rows.length }))].map((f) => (
            <button key={f.id} type="button" role="radio" aria-checked={only === f.id} onClick={() => setOnly(f.id)}
                    className={`flex h-9 items-center gap-2 rounded-full border pl-3.5 pr-2 text-sm transition-colors ${only === f.id ? 'border-brand bg-brand/15 text-fg' : 'border-line text-muted hover:text-fg'}`}>
              {f.title}<span className={`min-w-6 rounded-full px-1.5 py-0.5 text-center text-xs tabular-nums ${only === f.id ? 'bg-accent text-white' : 'bg-panel-2'}`}>{num(f.total)}</span>
            </button>
          ))}
        </div>
        <div className="relative w-full lg:ml-auto lg:w-64">
          <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input type="search" aria-label="Buscar conta" placeholder="Buscar conta ou oferta" value={search} onChange={(e) => setSearch(e.target.value)} className="field w-full pl-9" />
        </div>
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-bad">{error}</p>}
      {shown.length === 0 && <p className="py-10 text-center text-sm text-muted">Nenhuma conta com esse filtro.</p>}

      {shown.map((g) => (
        <section key={g.id} className="mt-6">
          <h3 className={`mb-2 flex items-center gap-2 text-sm font-semibold ${g.id === 'off' ? 'text-muted' : ''}`}>{g.id === 'live' && <span className="h-2 w-2 rounded-full bg-good" aria-hidden="true" />}{g.title}<span className="font-normal text-muted">{num(g.rows.length)}</span></h3>
          <ul className={`divide-y overflow-hidden rounded-lg border ${g.id === 'live' ? 'divide-good/20 border-good/40 bg-good/[0.06]' : 'divide-line/60 border-line'}`}>
            {g.rows.map((a) => {
              const campaigns = Number(a.active_campaigns)
              return (
                <li key={a.id} className="flex items-center gap-3 px-3 py-3 md:px-4">
                  <Switch checked={!!a.enabled} onChange={(on) => (on ? setEditing(a) : void turnOff(a))} label={`Sincronizar ${a.name || a.account_id}`} />
                  <div className={`min-w-0 flex-1 ${a.enabled || campaigns ? '' : 'text-muted'}`}>
                    <div className="truncate text-sm font-medium" title={a.name ?? undefined}>{a.name || a.account_id}</div>
                    <div className="truncate text-xs text-muted">{a.account_id}{a.business_name || a.profile_name ? ` · ${a.business_name || a.profile_name}` : ''}</div>
                    {campaigns > 0 && (
                      <div className="mt-1 line-clamp-2 text-xs">
                        <span className={a.enabled ? 'text-good' : 'text-warn'}>{num(campaigns)} {campaigns === 1 ? 'campanha ativa' : 'campanhas ativas'}{a.enabled ? '' : ', conta desligada'}</span>
                        {a.offers.length > 0 && <span className="text-fg"> · {a.offers.slice(0, 2).join(', ')}{a.offers.length > 2 ? ` e mais ${a.offers.length - 2}` : ''}</span>}
                      </div>
                    )}
                    {syncing.has(a.id) && <div role="status" className="mt-1 flex items-center gap-1.5 text-xs text-brand"><Icon name="refresh" className="h-3 w-3 animate-spin" /> Buscando campanhas e gastos...</div>}
                  </div>
                  {!usable(a) && <span className="tag shrink-0 bg-warn/15 text-warn">Restrita</span>}
                  <button type="button" onClick={() => setEditing(a)} aria-label={`Moeda e imposto de ${a.name || a.account_id}`} title="Editar moeda e imposto" className="btn shrink-0 gap-2 px-2.5 text-xs sm:px-3">
                    <span className="tabular-nums">{currencyOf(a)}<span className="hidden sm:inline">{Number(a.tax_percent) > 0 ? ` + ${decimal(Number(a.tax_percent), 2)}%` : ' · sem imposto'}</span></span><Icon name="settings" className="h-4 w-4" />
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
      {editing && <AccountForm key={editing.id} account={editing} onClose={() => setEditing(null)} onSaved={saved} />}
    </div>
  )
}

function Option({ checked, onChange, name, title, hint }: { checked: boolean; onChange: () => void; name: string; title: string; hint: string }) {
  return (
    <label className={`cursor-pointer rounded-lg border p-3 transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-brand ${checked ? 'border-brand bg-brand/15' : 'border-line hover:bg-panel-2'}`}>
      <input type="radio" name={name} checked={checked} onChange={onChange} className="sr-only" />
      <span className="block text-sm font-medium">{title}</span><span className="mt-0.5 block text-xs text-muted">{hint}</span>
    </label>
  )
}

function AccountForm({ account: a, onClose, onSaved }: { account: Account; onClose: () => void; onSaved: (a: Account, refetch: boolean) => Promise<void> }) {
  const isNew = !a.enabled
  const [currency, setCurrency] = useState(currencyOf(a))
  const saved = Number(a.tax_percent) || 0
  const [taxed, setTaxed] = useState(saved > 0)
  const [tax, setTax] = useState(decimal(saved || SUGGESTED_TAX, 2))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const options = [...new Set([a.currency, 'BRL', 'USD'])]
  // Conta brasileira nova: a Meta costuma cobrar imposto na nota.
  useEffect(() => { if (isNew && !saved && a.currency === 'BRL') setTaxed(true) }, [isNew, saved, a.currency])

  async function save(e: React.FormEvent) {
    e.preventDefault()
    const percent = taxed ? Number(tax.replace(',', '.')) : 0
    if (!(percent >= 0 && percent <= 100) || (taxed && !percent)) return setError('Informe a alíquota entre 0,01 e 100.')
    setBusy(true)
    setError('')
    try {
      await patch({ id: a.id, enabled: true, spendCurrency: currency, taxPercent: percent })
      await onSaved(a, isNew || currency !== currencyOf(a) || percent !== saved)
    } catch (err) { setError(errMessage(err)); setBusy(false) }
  }

  return (
    <Modal title={isNew ? 'Ativar conta' : 'Moeda e imposto'} description={a.name || a.account_id} onClose={onClose}>
      <form onSubmit={save} className="space-y-5">
        <fieldset>
          <legend className="mb-2 text-sm font-medium">Moeda do gasto</legend>
          <div className="grid grid-cols-2 gap-2">
            {options.map((c) => <Option key={c} name="currency" checked={currency === c} onChange={() => setCurrency(c)} title={CURRENCY[c] ?? c} hint={c === a.currency ? 'Informada pela Meta' : 'Escolher no lugar da Meta'} />)}
          </div>
          {currency !== a.currency && <p className="mt-2 text-xs text-warn">A Meta informa que esta conta gasta em {a.currency}. Só troque se tiver certeza: o valor será lido como {currency}.</p>}
        </fieldset>
        <fieldset>
          <legend className="mb-2 text-sm font-medium">Imposto sobre a verba</legend>
          <div className="grid grid-cols-2 gap-2">
            <Option name="tax" checked={taxed} onChange={() => setTaxed(true)} title="Com imposto" hint="Entra no gasto e sai do lucro" />
            <Option name="tax" checked={!taxed} onChange={() => setTaxed(false)} title="Sem imposto" hint="Gasto igual ao da Meta" />
          </div>
        </fieldset>
        {taxed && (
          <Field label="Alíquota (%)">
            <input inputMode="decimal" value={tax} onChange={(e) => setTax(e.target.value)} className="field w-full" />
            <span className="mt-1.5 block text-xs text-muted">{SUGGESTED_TAX.toLocaleString('pt-BR')}% é o repasse comum em conta brasileira. Confira na sua nota.</span>
          </Field>
        )}
        {error && <p role="alert" className="text-sm text-bad">{error}</p>}
        <p className="text-xs text-muted">Ao salvar, os gastos dos últimos 90 dias são refeitos com esta configuração.</p>
        <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className="btn">Cancelar</button><button disabled={busy} className="btn btn-primary">{busy ? 'Salvando...' : isNew ? 'Ativar conta' : 'Salvar'}</button></div>
      </form>
    </Modal>
  )
}
