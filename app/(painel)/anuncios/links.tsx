'use client'

import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import { Loading, num, usePanel } from '../../components/ui'

/** Liga contas ou campanhas a uma oferta cadastrada. `fixed`: dentro da oferta, sem escolher outra. */
export default function LinkCampaigns({ offer, fixed = false, onChange }: { offer: { id: string | null; name: string } | null; fixed?: boolean; onChange?: () => void }) {
  const { dashboardId } = usePanel()
  const [offers, setOffers] = useState<{ id: string; name: string }[] | null>(null)
  const [data, setData] = useState<{ accounts: any[]; campaigns: any[] } | null>(null)
  const [picked, setPicked] = useState(offer?.id ?? '')
  const [account, setAccount] = useState('')
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState('')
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
  const nameOf = (id: string | null) => offers.find((o) => o.id === id)?.name
  // Abre na conta que ja tem campanha desta oferta.
  const accountId = account || data.accounts.find((a) => a.linkedTo === current.id)?.id || data.campaigns.find((c) => c.linkedTo === current.id || c.offer === current.name)?.accountId || data.accounts[0]?.id || ''
  const acc = data.accounts.find((a) => a.id === accountId)
  const q = search.trim().toLowerCase()
  const campaigns = data.campaigns.filter((c) => c.accountId === accountId && (!q || String(c.name).toLowerCase().includes(q) || c.id.includes(q)))
  const linked = [...data.accounts.filter((a) => a.linkedTo === current.id).map((a) => ({ id: a.id, name: `${a.name} (conta)` })), ...data.campaigns.filter((c) => c.linkedTo === current.id)]

  async function toggle(objectId: string, level: 'account' | 'campaign', on: boolean) {
    setBusy(objectId)
    setAccount(accountId)
    setError('')
    const res = await fetch('/api/offers/links', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dashboardId, offerId: current.id, objectId, level, on }) }).catch(() => null)
    if (!res?.ok) setError('Não foi possível salvar o vínculo. Tente novamente.')
    await load()
    setBusy('')
    onChange?.()
  }
  const row = 'flex items-start gap-3 py-3 text-sm'

  return (
    <section className="card p-4 md:p-5">
      <div className="flex flex-wrap items-center gap-3">
        {fixed ? <h3 className="font-semibold">Campanhas desta oferta</h3> : <label className="flex min-w-0 max-w-full flex-wrap items-center gap-3 text-sm font-medium">Vincular à oferta
          <select value={current.id} onChange={(e) => setPicked(e.target.value)} className="field min-w-0 max-w-full sm:max-w-md">{offers.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
        </label>}
        <span className="tag bg-brand/15 text-brand sm:ml-auto">{num(linked.length)} {linked.length === 1 ? 'vínculo' : 'vínculos'}</span>
      </div>
      {linked.length > 0 && <ul className="mt-3 flex flex-wrap gap-2">{linked.slice(0, 20).map((l) => <li key={l.id} className="tag max-w-full truncate bg-panel-2 text-fg">{l.name}</li>)}</ul>}
      <p className="mt-3 text-sm text-muted">O painel já liga sozinho pela página de vendas e pelas vendas. Marque aqui para corrigir ou garantir: o que for marcado sempre vale mais. Vincular a conta inteira inclui as campanhas criadas depois.</p>

      <div className="mt-4 flex flex-wrap gap-2">
        <select aria-label="Conta de anúncio" value={accountId} onChange={(e) => setAccount(e.target.value)} className="field">{data.accounts.map((a) => <option key={a.id} value={a.id}>{a.name || a.id}{Number(a.enabled) ? '' : ' (desligada)'}</option>)}</select>
        <input type="search" aria-label="Buscar campanha" placeholder="Buscar campanha" value={search} onChange={(e) => setSearch(e.target.value)} className="field w-full sm:w-72" />
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-bad">{error}</p>}

      <ul className="mt-3 max-h-[60dvh] divide-y divide-line/60 overflow-y-auto">
        {acc && (
          <li><label className={`${row} cursor-pointer`}>
            <input type="checkbox" className="mt-1" disabled={busy === acc.id} checked={acc.linkedTo === current.id} onChange={(e) => toggle(acc.id, 'account', e.target.checked)} />
            <span className="min-w-0 flex-1"><span className="block font-medium">{acc.name || acc.id}, conta inteira</span>{acc.linkedTo && acc.linkedTo !== current.id && <span className="block text-xs text-warn">Hoje em {nameOf(acc.linkedTo)}. Marcar troca a oferta.</span>}</span>
          </label></li>
        )}
        {campaigns.slice(0, 100).map((c) => {
          const viaAccount = !c.linkedTo && acc?.linkedTo === current.id
          return (
            <li key={c.id}><label className={`${row} ${viaAccount ? '' : 'cursor-pointer'}`}>
              <input type="checkbox" className="mt-1" disabled={viaAccount || busy === c.id} checked={viaAccount || c.linkedTo === current.id} onChange={(e) => toggle(c.id, 'campaign', e.target.checked)} />
              <span className="min-w-0 flex-1">
                <span className="block break-words">{c.name || c.id}</span>
                <span className={`block text-xs ${c.status === 'ACTIVE' ? 'text-good' : 'text-muted'}`}>{c.status === 'ACTIVE' ? 'Ativa' : 'Parada'}</span>
              </span>
              <span className="max-w-[45%] truncate text-right text-xs text-muted" title={c.offer ?? undefined}>{viaAccount ? 'Pela conta' : c.linkedTo ? `Manual: ${nameOf(c.linkedTo) ?? ''}` : c.offer ? `Automático: ${c.offer}` : 'Sem oferta'}</span>
            </label></li>
          )
        })}
        {campaigns.length === 0 && <li className="py-8 text-center text-sm text-muted">{q ? 'Nenhuma campanha com esse nome nesta conta.' : 'Nenhuma campanha sincronizada. Ligue a conta em Integrações e clique em Atualizar.'}</li>}
      </ul>
      {campaigns.length > 100 && <p className="mt-2 text-xs text-muted">Mostrando 100 de {num(campaigns.length)}. Use a busca para achar as outras.</p>}
    </section>
  )
}
