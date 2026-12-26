'use client'

import { useEffect, useState } from 'react'
import ScaleButton from '../../components/ui/scale-button'
import { Empty, Loading, Modal, Switch, money, num, pct, ratio, usePanel } from '../../components/ui/ui'
import Criteria from './criteria'

type Creative = {
  name: string; active: boolean; adIds: string[]; adsets: number; adsetsWithSale: number; spend: number; revenue: number; sales: number; refused?: number; pending?: number; roas: number | null
  ctr: number | null; cpc: number | null; cpv: number | null; cpvShare: number | null; costPerCheckout: number | null; checkoutShare: number | null; checkouts: number
  verdict: 'maturando' | 'pausar' | 'observar' | 'promissor' | 'escalar'; reason: string
}
type Campaign = { criteria: { cpvShare: number; checkoutShare: number }; id: string; name: string; status: string; offer: string | null; start: string; days: number; ticket: number | null; creatives: Creative[] }
type Data = { currency: string; days: number; today: string; campaigns: Campaign[] }

const VERDICTS: Record<Creative['verdict'], { label: string; tone: string }> = {
  maturando: { label: 'Maturando', tone: 'border-line text-muted' },
  pausar: { label: 'Pausar', tone: 'border-bad/50 bg-bad/10 text-bad' },
  observar: { label: 'Observar', tone: 'border-amber-400/50 bg-amber-400/10 text-amber-300' },
  promissor: { label: 'Promissor', tone: 'border-sky-400/50 bg-sky-400/10 text-sky-300' },
  escalar: { label: 'Escalar', tone: 'border-good/50 bg-good/10 text-good' },
}
const ORDER: Creative['verdict'][] = ['escalar', 'promissor', 'observar', 'pausar', 'maturando']
const WINDOWS = [3, 7, 14]

const dateBr = (d: string) => d.split('-').reverse().slice(0, 2).join('/')

export default function TestsPage() {
  const { dashboardId } = usePanel()
  const [window, setWindow] = useState(7)
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState('')
  const [onlyActive, setOnlyActive] = useState(true)
  const [rev, setRev] = useState(0)
  const [busy, setBusy] = useState<Set<string>>(new Set())
  const [notice, setNotice] = useState<{ bad?: boolean; text: string } | null>(null)

  // Liga/desliga na Meta (mesma rota de Campanhas). key identifica o item na tela.
  async function turn(key: string, label: string, ids: string[], on: boolean, apply: (d: Data) => Data) {
    setNotice(null); setBusy((b) => new Set(b).add(key))
    const results = await Promise.all(ids.map((id) => fetch('/api/ads/status', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dashboardId, id, on }) })
      .then(async (r) => ({ ok: r.ok, j: await r.json().catch(() => null) })).catch(() => ({ ok: false, j: null as any }))))
    const failed = results.filter((r) => !r.ok)
    if (failed.length < results.length) setData((d) => (d ? apply(d) : d))
    setNotice(failed.length
      ? { bad: true, text: `${label}: ${failed.length} de ${ids.length} não mudou. ${failed[0].j?.error || 'A Meta não respondeu.'}` }
      : { text: `${label}: ${on ? 'ligado' : 'desligado'} na Meta.` })
    setBusy((b) => { const n = new Set(b); n.delete(key); return n })
  }
  const turnCampaign = (c: Campaign, on: boolean) => turn(c.id, c.name, [c.id], on, (d) => ({ ...d, campaigns: d.campaigns.map((x) => (x.id === c.id ? { ...x, status: on ? 'ACTIVE' : 'PAUSED' } : x)) }))
  const turnCreative = (c: Campaign, x: Creative, on: boolean) => turn(`${c.id}:${x.name}`, x.name, x.adIds, on, (d) => ({
    ...d, campaigns: d.campaigns.map((k) => (k.id === c.id ? { ...k, creatives: k.creatives.map((y) => (y.name === x.name ? { ...y, active: on } : y)) } : k)),
  }))

  useEffect(() => {
    if (!dashboardId) return
    let active = true
    setData(null); setError('')
    fetch(`/api/testes?dashboardId=${dashboardId}&dias=${window}`).then(async (r) => {
      const j = await r.json()
      if (!r.ok) throw new Error(j.error)
      if (active) setData(j)
    }).catch((e) => active && setError(e?.message || 'Não foi possível carregar.'))
    return () => { active = false }
  }, [dashboardId, window, rev])

  const campaigns = (data?.campaigns ?? [])
    .filter((c) => !onlyActive || c.status === 'ACTIVE')
    .map((c) => (onlyActive ? { ...c, creatives: c.creatives.filter((x) => x.active) } : c))
    .filter((c) => !onlyActive || c.creatives.length)
  const groups = Object.entries(campaigns.reduce<Record<string, Campaign[]>>((acc, c) => {
    const k = c.offer || 'Sem oferta'
    ;(acc[k] ||= []).push(c)
    return acc
  }, {})).sort(([a], [b]) => (a === 'Sem oferta' ? 1 : b === 'Sem oferta' ? -1 : a.localeCompare(b, 'pt-BR')))

  const all = data?.campaigns.flatMap((c) => c.creatives.filter((x) => x.active)) ?? []
  const count = (v: Creative['verdict']) => all.filter((x) => x.verdict === v).length

  // Pausa em lote: so o que esta ligado com veredito Pausar. Economia = gasto medio por dia desde que subiu.
  const [confirmingPause, setConfirmingPause] = useState(false)
  const toPause = (data?.campaigns ?? []).flatMap((c) => c.creatives.filter((x) => x.active && x.verdict === 'pausar').map((x) => ({ c, x })))
  const daily = toPause.reduce((sum, { c, x }) => sum + x.spend / Math.max(1, c.days), 0)
  async function pauseAll() {
    setConfirmingPause(false); setNotice(null)
    const ids = toPause.flatMap(({ x }) => x.adIds)
    setBusy((b) => new Set([...b, 'all']))
    const ok = new Set<string>()
    let error = ''
    for (let i = 0; i < ids.length; i += 50) {
      const res = await fetch('/api/ads/status', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dashboardId, ids: ids.slice(i, i + 50), on: false }) }).catch(() => null)
      const j = await res?.json().catch(() => null)
      if (res?.ok && j?.results) for (const r of j.results) { if (r.ok) ok.add(r.id); else error ||= r.error }
      else error ||= j?.error || 'A Meta não respondeu.'
    }
    const done = toPause.filter(({ x }) => x.adIds.every((id) => ok.has(id)))
    if (done.length) setData((d) => d && ({ ...d, campaigns: d.campaigns.map((k) => ({ ...k, creatives: k.creatives.map((y) => (done.some(({ c, x }) => c.id === k.id && x.name === y.name) ? { ...y, active: false } : y)) })) }))
    setNotice(done.length === toPause.length ? { text: `${done.length} ${done.length === 1 ? 'criativo desligado' : 'criativos desligados'} na Meta.` } : { bad: true, text: `${done.length} de ${toPause.length} desligados. ${error}` })
    setBusy((b) => { const n = new Set(b); n.delete('all'); return n })
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="segmented" role="tablist" aria-label="Campanhas que subiram">
          {WINDOWS.map((d) => <button key={d} role="tab" aria-selected={window === d} onClick={() => setWindow(d)} className="segment">Subiram nos últimos {d} dias</button>)}
        </div>
        <div className="segmented" role="tablist" aria-label="Filtro de status">
          <button role="tab" aria-selected={onlyActive} onClick={() => setOnlyActive(true)} className="segment">Só ativas</button>
          <button role="tab" aria-selected={!onlyActive} onClick={() => setOnlyActive(false)} className="segment">Todas</button>
        </div>
        {data && (
          <div className="ml-auto flex flex-wrap gap-2 text-sm">
            {ORDER.map((v) => <span key={v} className={`rounded-full border px-2.5 py-0.5 ${VERDICTS[v].tone}`}>{count(v)} {VERDICTS[v].label.toLowerCase()}</span>)}
          </div>
        )}
      </div>

      <p className="text-sm text-muted">Métricas desde o dia em que a campanha subiu.</p>
      <Criteria dashboardId={dashboardId} onSaved={() => setRev((v) => v + 1)} />

      {error && <p role="alert" className="text-sm text-bad">{error}</p>}
      {toPause.length > 0 && (
        <div>
          <button type="button" onClick={() => setConfirmingPause(true)} disabled={busy.has('all')} className="btn btn-danger">Pausar todos com veredito Pausar ({toPause.length})</button>
        </div>
      )}
      {confirmingPause && (
        <Modal title={`Pausar ${toPause.length} ${toPause.length === 1 ? 'criativo' : 'criativos'}?`} onClose={() => setConfirmingPause(false)}
               footer={<><button type="button" onClick={() => setConfirmingPause(false)} className="btn">Cancelar</button><button type="button" onClick={() => void pauseAll()} className="btn btn-danger">Pausar agora</button></>}>
          <p className="text-sm text-muted">Você economiza cerca de {money(daily, data?.currency)} por dia (gasto médio desde que subiram). Os anúncios são desligados na Meta na hora.</p>
        </Modal>
      )}
      {notice && <p role="status" className={`text-sm ${notice.bad ? 'text-bad' : 'text-good'}`}>{notice.text}</p>}
      {!data && !error && <Loading rows={3} />}
      {data && !data.campaigns.length && <Empty>Nenhuma campanha subiu nos últimos {data.days} dias.</Empty>}

      {data && data.campaigns.length > 0 && !groups.length && <Empty>Nenhuma campanha ativa. Use “Todas” para ver as pausadas.</Empty>}

      {data && groups.map(([offer, list]) => (
      <section key={offer} className="card overflow-hidden">
        <header className="flex flex-wrap items-baseline gap-x-3 border-b border-line bg-white/[0.02] px-4 py-3 md:px-5">
          <h2 className="text-lg font-semibold">{offer}</h2>
          <span className="text-sm text-muted">{list.length} campanha{list.length > 1 ? 's' : ''}{list[0].ticket ? ` · ticket ${money(list[0].ticket, data.currency)}` : ''}</span>
        </header>
        <div className="divide-y divide-line">
      {list.map((c) => (
        <div key={c.id}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 md:px-5">
            <span className={busy.has(c.id) ? 'pointer-events-none opacity-50' : ''}><Switch checked={c.status === 'ACTIVE'} onChange={(on) => turnCampaign(c, on)} label={`${c.status === 'ACTIVE' ? 'Desligar' : 'Ligar'} campanha ${c.name}`} /></span>
            <h3 className="min-w-0 truncate font-medium" title={c.name}>{c.name}</h3>
            <span className="text-sm text-muted">
              Subiu {dateBr(c.start)} · {c.days === 0 ? 'hoje' : `${c.days} dia${c.days > 1 ? 's' : ''} no ar`}
              {c.status !== 'ACTIVE' ? ' · campanha pausada' : ''}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1000px] text-sm">
              <thead>
                <tr className="text-left text-xs text-muted [&>th]:px-3 [&>th]:py-2 [&>th]:font-medium">
                  <th className="sticky left-0 z-10 bg-panel shadow-[1px_0_0_var(--line)] !pl-4 md:!pl-5">Criativo</th><th>Veredito</th>
                  <th className="text-right">Gasto</th><th className="text-right">Vendas</th><th className="text-right">Recus.</th><th className="text-right">ROAS</th>
                  <th className="text-right">CPV</th><th className="text-right">IC</th><th className="text-right">Custo checkout</th><th className="text-right">Conjuntos c/ venda</th><th className="text-right">CTR</th><th className="text-right">CPC</th>
                </tr>
              </thead>
              <tbody>
                {c.creatives.map((x) => (
                  <tr key={x.name} className={`border-t border-line align-top [&>td]:px-3 [&>td]:py-2.5 ${x.active ? '' : '[&>td:not(:first-child)]:opacity-50'}`}>
                    <td className="sticky left-0 z-10 bg-panel shadow-[1px_0_0_var(--line)] !pl-4 md:!pl-5"><div className="flex items-start gap-3"><span className={busy.has(`${c.id}:${x.name}`) ? 'pointer-events-none opacity-50' : ''}><Switch checked={x.active} onChange={(on) => turnCreative(c, x, on)} label={`${x.active ? 'Desligar' : 'Ligar'} criativo ${x.name}`} /></span><div className="min-w-0"><div className="max-w-64 truncate font-medium" title={x.name}>{x.name}</div>{!x.active && <div className="text-xs text-muted">pausado</div>}</div></div></td>
                    <td className="min-w-56">
                      <span className={`inline-block rounded-full border px-2 py-0.5 text-xs font-medium ${VERDICTS[x.verdict].tone}`}>{VERDICTS[x.verdict].label}</span>
                      <div className="mt-1 text-xs text-muted">{x.reason}</div>
                      {x.active && (x.verdict === 'escalar' || x.verdict === 'promissor') && x.adIds[0] && <div className="mt-2"><ScaleButton adId={x.adIds[0]} /></div>}
                    </td>
                    <td className="text-right tabular-nums">{money(x.spend, data.currency)}</td>
                    <td className="text-right tabular-nums">{num(x.sales)}</td>
                    <td className={`text-right tabular-nums ${Number(x.refused || 0) > 0 ? 'font-medium text-warn' : ''}`}>
                      {num(x.refused || 0)}
                      {Number(x.pending || 0) > 0 && <div className="text-xs text-warn">{num(x.pending)} pend.</div>}
                    </td>
                    <td className="text-right tabular-nums font-medium">{ratio(x.roas)}</td>
                    <td className="text-right tabular-nums">{x.cpv == null ? '—' : money(x.cpv, data.currency)}<div className={`text-xs ${x.cpvShare != null && x.cpvShare > c.criteria.cpvShare ? 'text-bad' : 'text-muted'}`}>{pct(x.cpvShare)} do ticket</div></td>
                    <td className="text-right tabular-nums">{num(x.checkouts)}</td>
                    <td className="text-right tabular-nums">{x.costPerCheckout == null ? '—' : money(x.costPerCheckout, data.currency)}<div className={`text-xs ${x.checkoutShare != null && x.checkoutShare > c.criteria.checkoutShare ? 'text-bad' : 'text-muted'}`}>{pct(x.checkoutShare)} do ticket</div></td>
                    <td className="text-right tabular-nums">{x.adsetsWithSale} de {x.adsets}</td>
                    <td className="text-right tabular-nums">{pct(x.ctr, 2)}</td>
                    <td className="text-right tabular-nums">{x.cpc == null ? '—' : money(x.cpc, data.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
        </div>
      </section>
      ))}
    </div>
  )
}
