'use client'

import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import Icon from '../../components/ui/icons'
import { Loading, num, usePanel } from '../../components/ui/ui'

type Level = 'account' | 'campaign'
type Account = { id: string; name: string; enabled: number; linkedTo: string | null }
type Campaign = { id: string; name: string; accountId: string; status: string | null; linkedTo: string | null; offer: string | null }
type Child = { id: string; name: string; status: string | null; ads: { id: string; name: string; status: string | null }[] }

const PAGE = 100
const statusText = (s?: string | null) => (s === 'ACTIVE' ? 'ativo' : s === 'ARCHIVED' || s === 'DELETED' ? 'arquivado' : 'pausado')

/** Marcador redondo. `soft`: vale por heranca (conta inteira), nao foi marcado aqui. */
function Mark({ checked, soft, disabled, label, onChange }: { checked: boolean; soft?: boolean; disabled?: boolean; label: string; onChange: (on: boolean) => void }) {
  return (
    <span className="relative grid h-5 w-5 shrink-0 place-items-center">
      <input type="checkbox" aria-label={label} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)}
             className="peer absolute inset-0 m-0 h-full w-full cursor-pointer appearance-none rounded-full disabled:cursor-default" />
      <span aria-hidden="true" className={`pointer-events-none grid h-5 w-5 place-items-center rounded-full border-2 transition-colors ${checked ? soft ? 'border-brand text-brand' : 'border-accent bg-accent text-white' : 'border-muted/60 peer-hover:border-brand'}`}>
        {checked && <Icon name="check" className="h-3 w-3" />}
      </span>
    </span>
  )
}

function Kind({ kind, status }: { kind: string; status?: string | null }) {
  return <span className={`block text-xs ${status === 'ACTIVE' ? 'text-good' : 'text-muted'}`}>{kind} · {statusText(status)}</span>
}

/** Liga contas ou campanhas a uma oferta cadastrada. `fixed`: dentro da oferta, sem escolher outra. */
export default function LinkCampaigns({ offer, fixed = false, onChange }: { offer: { id: string | null; name: string } | null; fixed?: boolean; onChange?: () => void }) {
  const { dashboardId } = usePanel()
  const [offers, setOffers] = useState<{ id: string; name: string }[] | null>(null)
  const [data, setData] = useState<{ accounts: Account[]; campaigns: Campaign[] } | null>(null)
  const [picked, setPicked] = useState(offer?.id ?? '')
  const [account, setAccount] = useState('')
  const [search, setSearch] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [children, setChildren] = useState<Record<string, Child[] | 'error'>>({})
  const [syncing, setSyncing] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const [l, o] = await Promise.all([`/api/offers/links?dashboardId=${dashboardId}`, `/api/offers?dashboardId=${dashboardId}`].map(async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(); return r.json() }))
      setData(l)
      setOffers(o.offers)
    } catch { setError('Não foi possível carregar as campanhas. Recarregue a página.') }
  }, [dashboardId])
  useEffect(() => { void load() }, [load])
  useEffect(() => { if (offer?.id) setPicked(offer.id) }, [offer?.id])

  if (!data || !offers) return error ? <p role="alert" className="text-sm text-bad">{error}</p> : <Loading rows={4} />
  if (!offers.length) return <div className="card px-6 py-12 text-center text-sm text-muted">Para vincular campanhas, cadastre primeiro a oferta. <Link href="/ofertas" className="text-brand hover:underline">Cadastrar em Ofertas</Link></div>

  const current = offers.find((o) => o.id === picked) ?? offers[0]
  const live = new Set(data.campaigns.filter((c) => c.status === 'ACTIVE').map((c) => c.accountId))
  const nameOf = (id: string | null) => offers.find((o) => o.id === id)?.name
  // Abre na conta que ja tem campanha desta oferta.
  const accountId = account || data.accounts.find((a) => a.linkedTo === current.id)?.id || data.campaigns.find((c) => c.linkedTo === current.id || c.offer === current.name)?.accountId || data.accounts.find((a) => live.has(a.id))?.id || data.accounts[0]?.id || ''
  const acc = data.accounts.find((a) => a.id === accountId)
  const q = search.trim().toLowerCase()
  const campaigns = data.campaigns.filter((c) => c.accountId === accountId && (!q || String(c.name).toLowerCase().includes(q) || c.id.includes(q)))
  const linked: { id: string; name: string; level: Level }[] = [
    ...data.accounts.filter((a) => a.linkedTo === current.id).map((a) => ({ id: a.id, name: a.name || a.id, level: 'account' as const })),
    ...data.campaigns.filter((c) => c.linkedTo === current.id).map((c) => ({ id: c.id, name: c.name || c.id, level: 'campaign' as const })),
  ]

  async function toggle(objectId: string, level: Level, on: boolean) {
    setError('')
    setAccount(accountId)
    // Marca na hora; se a gravacao falhar, o load abaixo devolve o estado real.
    const mark = <T extends { id: string; linkedTo: string | null }>(list: T[]) => list.map((x) => (x.id === objectId ? { ...x, linkedTo: on ? current.id : null } : x))
    setData((d) => d && (level === 'account' ? { ...d, accounts: mark(d.accounts) } : { ...d, campaigns: mark(d.campaigns) }))
    const res = await fetch('/api/offers/links', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dashboardId, offerId: current.id, objectId, level, on }) }).catch(() => null)
    if (!res?.ok) setError('Não foi possível salvar o vínculo. Tente novamente.')
    await load()
    onChange?.()
  }

  async function expand(id: string) {
    const next = new Set(open)
    if (!next.delete(id)) next.add(id)
    setOpen(next)
    if (!next.has(id) || Array.isArray(children[id])) return
    const j = await fetch(`/api/offers/links?${new URLSearchParams({ dashboardId, campaignId: id })}`).then((r) => (r.ok ? r.json() : null)).catch(() => null)
    setChildren((c) => ({ ...c, [id]: j?.adsets ?? 'error' }))
  }

  async function sync() {
    setSyncing(true)
    setError('')
    setAccount(accountId)
    const j = await fetch('/api/integrations/sync-meta', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dashboardId, accountId, days: 3 }) }).then((r) => r.json()).catch(() => null)
    const problem = !j ? 'Não foi possível sincronizar. Tente novamente.' : j.error || j.results?.[0]?.error
    if (problem) setError(problem)
    setChildren({})
    setOpen(new Set())
    await load()
    setSyncing(false)
  }

  return (
    <section className="card overflow-hidden">
      <div className="space-y-4 p-4 md:p-5">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h3 className="font-semibold">Vincular campanhas</h3>
            <p className="mt-0.5 max-w-3xl text-sm text-muted">Marque a conta inteira quando ela for só desta oferta: as campanhas criadas depois entram sozinhas. Senão, marque as campanhas.</p>
          </div>
          <span className={`tag shrink-0 rounded-full px-2.5 py-1 ${linked.length ? 'bg-accent text-white' : 'bg-panel-2 text-muted'}`}>{num(linked.length)} {linked.length === 1 ? 'vínculo' : 'vínculos'}</span>
        </div>

        {!fixed && (
          <label className="block space-y-1.5 text-xs text-muted">Oferta
            <select value={current.id} onChange={(e) => { setPicked(e.target.value); setAccount('') }} className="field block w-full sm:max-w-md">{offers.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
          </label>
        )}

        {linked.length > 0 && (
          <ul aria-label="Vinculadas a esta oferta" className="flex max-h-28 flex-wrap gap-2 overflow-y-auto">
            {linked.map((l) => (
              <li key={l.id} className="flex max-w-full items-center gap-1.5 rounded-full bg-panel-2 py-0 pl-3 pr-1 text-xs md:py-0.5">
                <span className="text-muted">{l.level === 'account' ? 'conta' : 'campanha'}</span>
                <span className="min-w-0 truncate font-medium">{l.name}</span>
                <button type="button" onClick={() => toggle(l.id, l.level, false)} aria-label={`Desvincular ${l.name}`} className="grid h-10 w-10 shrink-0 place-items-center rounded-full md:h-6 md:w-6 text-muted hover:bg-line hover:text-fg"><Icon name="close" className="h-3 w-3" /></button>
              </li>
            ))}
          </ul>
        )}

        <div className="flex flex-wrap gap-2">
          <select aria-label="Conta de anúncio" value={accountId} onChange={(e) => { setAccount(e.target.value); setLimit(PAGE) }} className="field min-w-0 flex-1 sm:w-56 sm:flex-none">{([['Com campanha ativa', data.accounts.filter((a) => live.has(a.id))], ['Outras contas', data.accounts.filter((a) => !live.has(a.id))]] as const).map(([label, list]) => list.length > 0 && <optgroup key={label} label={label}>{list.map((a) => <option key={a.id} value={a.id}>{a.name || a.id}{Number(a.enabled) ? '' : ' (desligada)'}</option>)}</optgroup>)}</select>
          <button type="button" onClick={sync} disabled={syncing || !Number(acc?.enabled)} title={Number(acc?.enabled) ? undefined : 'Ligue a conta em Integrações para sincronizar'} className="btn">
            <Icon name="refresh" className={syncing ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} /> {syncing ? 'Sincronizando...' : <>Sincronizar<span className="-ml-1 hidden sm:inline">conta</span></>}
          </button>
          <div className="relative w-full sm:w-auto sm:min-w-[14rem] sm:flex-1">
            <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <input type="search" aria-label="Buscar campanha" placeholder="Buscar campanha" value={search} onChange={(e) => { setSearch(e.target.value); setLimit(PAGE) }} className="field w-full pl-9" />
          </div>
        </div>
        {error && <p role="alert" className="text-sm text-bad">{error}</p>}
      </div>

      <ul className="max-h-[65dvh] divide-y divide-line/60 overflow-y-auto border-t border-line text-sm">
        {acc && (
          <li className="bg-panel-2/40">
            <label className="flex cursor-pointer items-center gap-3 px-4 py-3 md:px-5">
              <Mark checked={acc.linkedTo === current.id} label={`Vincular a conta ${acc.name} inteira`} onChange={(on) => toggle(acc.id, 'account', on)} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{acc.name || acc.id}, conta inteira</span>
                <span className={`block text-xs ${Number(acc.enabled) ? 'text-good' : 'text-muted'}`}>conta de anúncio · {Number(acc.enabled) ? 'ligada' : 'desligada'}</span>
              </span>
              {acc.linkedTo && acc.linkedTo !== current.id && <Other name={nameOf(acc.linkedTo) ?? ''} />}
            </label>
          </li>
        )}
        {campaigns.slice(0, limit).map((c) => {
          const viaAccount = !c.linkedTo && acc?.linkedTo === current.id
          const mine = viaAccount || c.linkedTo === current.id
          const auto = !c.linkedTo && !viaAccount && c.offer === current.name
          const other = mine || auto ? null : nameOf(c.linkedTo) ?? (acc?.linkedTo ? nameOf(acc.linkedTo) : null) ?? c.offer
          const expanded = open.has(c.id)
          const kids = children[c.id]
          return (
            <li key={c.id}>
              <div className={`flex items-center gap-1 pl-2 pr-4 transition-colors hover:bg-panel-2/50 md:pl-3 md:pr-5 ${mine ? 'bg-accent/10' : ''}`}>
                <button type="button" onClick={() => expand(c.id)} aria-expanded={expanded} aria-label={`Ver conjuntos de ${c.name}`} className="grid h-10 w-8 shrink-0 place-items-center rounded-md text-muted hover:text-fg">
                  <Icon name="chevron" className={`h-4 w-4 transition-transform ${expanded ? '' : '-rotate-90'}`} />
                </button>
                <label className={`flex min-w-0 flex-1 items-center gap-3 py-2.5 ${viaAccount ? '' : 'cursor-pointer'}`}>
                  <Mark checked={mine} soft={viaAccount} disabled={viaAccount} label={`Vincular ${c.name}`} onChange={(on) => toggle(c.id, 'campaign', on)} />
                  <span className={`min-w-0 flex-1 ${other ? 'opacity-70' : ''}`}><span className="block truncate" title={c.name}>{c.name || c.id}</span><Kind kind="campanha" status={c.status} /></span>
                  {viaAccount ? <span className="shrink-0 text-xs text-muted">Pela conta</span>
                    : auto ? <span className="tag shrink-0 rounded-full bg-brand/15 text-brand" title="Ligada sozinha pela página de vendas ou pelas vendas">Automático</span>
                    : other ? <Other name={other} /> : null}
                </label>
              </div>
              {expanded && (
                <div className="bg-ink/50 py-2 pl-12 pr-4 md:pl-14 md:pr-5">
                  {!kids ? <p role="status" className="py-1 text-muted">Carregando...</p>
                    : kids === 'error' ? <p className="py-1 text-bad">Não foi possível abrir. Feche e abra de novo.</p>
                    : kids.length === 0 ? <p className="py-1 text-muted">Nenhum conjunto sincronizado.</p>
                    : <ul className="space-y-2">
                        {kids.map((s) => (
                          <li key={s.id}>
                            <span className="block truncate" title={s.name}>{s.name}</span><Kind kind="conjunto" status={s.status} />
                            {s.ads.length > 0 && <ul className="mt-1.5 space-y-1.5 pl-5">{s.ads.map((a) => <li key={a.id}><span className="block truncate" title={a.name}>{a.name}</span><Kind kind="anúncio" status={a.status} /></li>)}</ul>}
                          </li>
                        ))}
                      </ul>}
                </div>
              )}
            </li>
          )
        })}
        {campaigns.length === 0 && <li className="px-4 py-10 text-center text-muted">{q ? 'Nenhuma campanha com esse nome nesta conta.' : 'Nenhuma campanha sincronizada nesta conta.'}</li>}
        {campaigns.length > limit && <li className="p-3 text-center"><button type="button" onClick={() => setLimit(limit + PAGE)} className="btn">Mostrar mais {num(Math.min(PAGE, campaigns.length - limit))} de {num(campaigns.length - limit)}</button></li>}
      </ul>
    </section>
  )
}

/** Oferta a que o item pertence hoje. Marcar aqui troca. */
function Other({ name }: { name: string }) {
  return <span className="tag block max-w-[38%] shrink-0 truncate rounded-full bg-panel-2 text-muted md:max-w-[16rem]" title={`Hoje em ${name}. Marcar troca a oferta.`}>{name}</span>
}
