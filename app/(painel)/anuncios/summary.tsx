'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import Breakdown from './breakdown'
import Icon from '../../components/icons'
import { decimal, money, num, pct, ratio } from '../../components/ui'

const METHODS: Record<string, string> = { credit_card: 'Cartão', pix: 'Pix', boleto: 'Boleto', bank_slip: 'Boleto', billet: 'Boleto', paypal: 'PayPal', outro: 'Outro' }
const SOURCES: Record<string, string> = { meta: 'Meta Ads', google: 'Google Ads', tiktok: 'TikTok Ads', kwai: 'Kwai Ads', organic: 'Orgânico', other: 'Outros' }
const label = (map: Record<string, string>, v: string) => map[String(v).toLowerCase()] ?? String(v || 'Outro').replace(/_/g, ' ')
let regions: Intl.DisplayNames | null = null
const country = (code: string) => {
  if (!/^[A-Z]{2}$/.test(code)) return code || 'Não informado'
  try { return (regions ??= new Intl.DisplayNames('pt-BR', { type: 'region' })).of(code) ?? code } catch { return code }
}

export default function Summary({ data }: { data: any }) {
  const { summary: s, currency } = data
  const share = (v: any, total: number) => (total ? Number(v) / total : 0)
  const paid = Number(s.approved)
  const refusedList = data.refused || []
  const refusedCount = Number(s.refusedCount || 0)
  const stats: [string, string, string?][] = [
    ['Faturamento líquido', money(s.revenue, currency)], ['Pendente', money(s.pending, currency)],
    ['Gasto com anúncios', money(s.spend, currency)], ['Ticket médio', money(s.averageTicket, currency)],
    ['Lucro', money(s.profit, currency), s.profit >= 0 ? 'text-good' : 'text-bad'], ['Reembolsado', money(s.refunded, currency)],
    ['ROAS', s.roas == null ? '—' : `${ratio(s.roas)}x`, s.roas == null ? '' : s.roas >= 1 ? 'text-good' : 'text-bad'], ['Margem', pct(s.margin), s.margin == null ? '' : s.margin >= 0 ? 'text-good' : 'text-bad'],
    ['CPA', s.cpa == null ? '—' : money(s.cpa, currency)], ['Custos e impostos', money(s.costs, currency)],
    ['Recusadas', refusedCount > 0 ? `${num(refusedCount)} · ${money(s.refusedRevenue, currency)}` : '0', refusedCount > 0 ? 'text-warn' : ''],
    ['Taxa de aprovação', s.initiated > 0 ? pct(paid / s.initiated) : '—'],
  ]
  return (
    <div className="space-y-5">
      {data.losing.count > 0 && <Losing losing={data.losing} currency={currency} />}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Funnel summary={s} />
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line">
          {stats.map(([title, value, tone]) => (
            <div key={title} className="min-w-0 bg-panel px-4 py-3"><dt className="truncate text-sm text-muted">{title}</dt><dd className={`mt-0.5 truncate text-lg font-semibold tabular-nums ${tone || ''}`}>{value}</dd></div>
          ))}
        </dl>
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Block title="Vendas por produto">
          <Bars empty="Nenhuma venda no período." rows={[...s.products].sort((a: any, b: any) => b.sales - a.sales).map((p: any) => ({ key: p.name, name: Number(p.bump) ? `${p.name} (order bump)` : p.name, count: p.sales, share: share(p.sales, paid) }))} />
        </Block>
        <Hours data={data} />
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Block title="Pagamentos e aprovação">
          <Bars empty="Nenhum pedido no período." rows={s.methods.map((m: any) => ({ key: m.method, name: label(METHODS, m.method), detail: `${num(m.sales)} de ${num(m.total)}${Number(m.refused || 0) > 0 ? ` · ${num(m.refused)} rec.` : ''}`, share: Number(m.rate) / 100 }))} />
          {s.initiated > 0 && <p className="mt-4 text-sm text-muted">Taxa geral: <b className="text-fg">{pct(paid / s.initiated)}</b>, {num(paid)} aprovadas de {num(s.initiated)} pedidos.</p>}
        </Block>
        <Block title="Vendas por fonte">
          {/* bySource conta pedidos de qualquer status; a receita e so das pagas. */}
          <Bars empty="Nenhuma venda no período." rows={s.sources.filter((r: any) => Number(r.revenue) > 0).map((r: any) => ({ key: r.source, name: label(SOURCES, r.source), detail: money(r.revenue, currency), share: share(r.revenue, s.revenue) }))} />
        </Block>
        <Block title="Vendas por posicionamento">
          <Bars empty="Nenhuma venda no período." rows={s.placements.filter((p: any) => p.sales > 0).map((p: any) => ({ key: p.placement, name: /^\{\{/.test(p.placement) ? 'Não informado' : label({}, p.placement), count: p.sales, share: Number(p.pct) / 100 }))} />
        </Block>
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Countries rows={data.countries} currency={currency} />
        <div className="space-y-5">
          <Block title="Tentativas recusadas" aside={refusedList.length > 0 ? `${num(refusedCount || refusedList.length)} · sinal de interesse` : undefined}>
            {refusedList.length === 0 ? <p className="text-sm text-muted">Nenhuma tentativa recusada no período.</p> : (
              <ul className="-my-2 max-h-96 divide-y divide-line/60 overflow-y-auto">
                {refusedList.map((o: any) => {
                  const adLabel = o.ad_name || o.campaign_name
                  const adTitle = o.campaign_name && o.ad_name ? `${o.campaign_name} › ${o.ad_name}` : adLabel || undefined
                  return (
                    <li key={o.id}>
                      <Link href={`/pedidos?pedido=${encodeURIComponent(o.id)}`} className="flex items-center gap-4 py-2.5 text-sm transition-colors hover:bg-panel-2/60">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate">{o.customer || 'Cliente sem nome'}</span>
                          <span className="block truncate text-xs text-muted">{label(METHODS, o.method)} · {o.product || 'Produto sem nome'}{o.source ? ` · ${o.source}` : ''}</span>
                          <span className={`block truncate text-xs ${adLabel ? 'text-warn' : 'text-muted'}`} title={adTitle}>{adLabel || 'Sem anúncio identificado'}</span>
                        </span>
                        <span className="shrink-0 text-right">
                          <span className="block font-semibold tabular-nums text-warn">{money(o.value, currency)}</span>
                          {o.original_currency && <span className="block text-xs tabular-nums text-muted">{money(o.original_net_cents, o.original_currency)}</span>}
                          <span className="block text-xs text-muted">{new Date(o.created_at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
                        </span>
                      </Link>
                    </li>
                  )
                })}
              </ul>
            )}
          </Block>
          <Block title="Pagamentos em aberto">
            {data.open.length === 0 ? <p className="text-sm text-muted">Nenhum pagamento gerado sem confirmação no período.</p> : (
              <ul className="-my-2 max-h-96 divide-y divide-line/60 overflow-y-auto">
                {data.open.map((o: any) => (
                  <li key={o.id} className="flex items-center gap-4 py-2.5 text-sm">
                    <span className="min-w-0 flex-1"><span className="block truncate">{o.customer || 'Cliente sem nome'}</span><span className="block truncate text-xs text-muted">{label(METHODS, o.method)} · {o.product || 'Produto sem nome'}</span></span>
                    <span className="text-right"><span className="block font-semibold tabular-nums">{money(o.value, currency)}</span><span className="block text-xs text-muted">{new Date(o.created_at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span></span>
                  </li>
                ))}
              </ul>
            )}
          </Block>
        </div>
      </div>

      <Breakdown currency={currency} />
    </div>
  )
}

function Block({ title, aside, children }: { title: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return <section className="card min-w-0 p-4 md:p-5"><div className="mb-4 flex items-baseline justify-between gap-3"><h3 className="font-semibold">{title}</h3>{aside && <span className="text-sm text-muted">{aside}</span>}</div>{children}</section>
}

function Bars({ rows, empty }: { rows: { key: string; name: string; count?: number; detail?: string; share: number }[]; empty: string }) {
  if (!rows.length) return <p className="text-sm text-muted">{empty}</p>
  return (
    <ul className="max-h-72 space-y-3 overflow-y-auto">
      {rows.map((r) => (
        <li key={r.key} className="text-sm">
          <div className="flex items-baseline gap-3"><span className="min-w-0 flex-1 truncate" title={r.name}>{r.name}</span><span className="tabular-nums text-muted">{r.detail ?? num(r.count)}</span><span className="w-14 text-right font-semibold tabular-nums">{pct(r.share)}</span></div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-ink" aria-hidden="true"><div className="h-full rounded-full bg-brand" style={{ width: `${Math.min(100, r.share * 100)}%` }} /></div>
        </li>
      ))}
    </ul>
  )
}

function Losing({ losing, currency }: { losing: any; currency: string }) {
  return (
    <details className="group rounded-xl border border-bad/40 bg-bad/10 text-sm">
      <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 md:px-5 [&::-webkit-details-marker]:hidden">
        <Icon name="alert" className="h-4 w-4 text-bad" />
        <span className="min-w-0 flex-1"><b>{num(losing.count)} {losing.count === 1 ? 'anúncio ativo no prejuízo' : 'anúncios ativos no prejuízo'}</b> <span className="text-muted">no período, somando</span> <b className="text-bad">{money(losing.total, currency)}</b></span>
        <Icon name="chevron" className="h-4 w-4 text-muted transition-transform group-open:rotate-180" />
      </summary>
      <ul className="max-h-72 divide-y divide-line/60 overflow-y-auto border-t border-bad/30 px-4 md:px-5">
        {losing.ads.map((a: any) => (
          <li key={a.id} className="flex items-center gap-4 py-2.5"><span className="min-w-0 flex-1"><span className="block truncate" title={a.name}>{a.name}</span><span className="block text-xs text-muted">{a.accountName ? `${a.accountName} · ` : ''}Gasto {money(a.spend, currency)} · {num(a.sales)} {a.sales === 1 ? 'venda' : 'vendas'}{Number(a.refused || 0) > 0 && <span className="text-warn"> · {num(a.refused)} {Number(a.refused) === 1 ? 'recusada' : 'recusadas'}</span>}{Number(a.pending || 0) > 0 && <span className="text-warn"> · {num(a.pending)} {Number(a.pending) === 1 ? 'pendente' : 'pendentes'}</span>}</span></span><span className="font-semibold tabular-nums text-bad">{money(a.profit, currency)}</span></li>
        ))}
      </ul>
    </details>
  )
}

function Funnel({ summary: s }: { summary: any }) {
  const steps: [string, number][] = [['Cliques', s.funnel.clicks], ['Visitas', s.funnel.landing], ['Checkouts', s.funnel.ic], ['Pedidos', s.initiated], ['Vendas', s.approved]]
  const base = steps[0][1]
  const W = 500, H = 160, w = W / steps.length
  const half = (v: number) => (base ? Math.max(2, Math.min(1, v / base) * (H / 2)) : 2)
  // Cada etapa fica plana no meio e so afina na divisa com a proxima.
  const edge = (sign: 1 | -1) => steps.map(([, v], i) => {
    const y = H / 2 + sign * half(v), x = i * w
    const prev = i ? H / 2 + sign * half(steps[i - 1][1]) : y
    return i ? `C${x} ${prev} ${x} ${y} ${x + w * 0.35} ${y} L${x + w * 0.65} ${y}` : `L${x + w * 0.65} ${y}`
  }).join(' ')
  const points = (sign: 1 | -1) => `${edge(sign)} L${W} ${H / 2 + sign * half(steps[steps.length - 1][1])}`
  return (
    <Block title="Funil de conversão" aside="Meta Ads e vendas">
      {!base ? <p className="grid h-48 place-items-center text-sm text-muted">Nenhum clique nos anúncios no período.</p> : <>
        <div className="grid grid-cols-5 text-center text-xs text-muted sm:text-sm">{steps.map(([name]) => <span key={name} className="truncate">{name}</span>)}</div>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="my-3 h-36 w-full md:h-44" aria-hidden="true">
          <defs><linearGradient id="funnel" x1="0" x2="1"><stop offset="0" stopColor="var(--sky)" /><stop offset="1" stopColor="var(--accent)" /></linearGradient>
            <clipPath id="funnel-top"><rect width={W} height={H / 2 + 1} /></clipPath><clipPath id="funnel-bottom"><rect y={H / 2} width={W} height={H / 2} /></clipPath></defs>
          <path clipPath="url(#funnel-top)" fill="url(#funnel)" d={`M0 ${H / 2} L0 ${H / 2 - half(base)} ${points(-1)} L${W} ${H / 2 + 1} L0 ${H / 2 + 1} Z`} />
          <path clipPath="url(#funnel-bottom)" fill="url(#funnel)" d={`M0 ${H / 2} L0 ${H / 2 + half(base)} ${points(1)} L${W} ${H / 2} Z`} />
          {steps.slice(1).map(([name], i) => <line key={name} x1={(i + 1) * w} x2={(i + 1) * w} y1="0" y2={H} stroke="var(--line)" vectorEffect="non-scaling-stroke" />)}
        </svg>
        <div className="grid grid-cols-5 text-center">{steps.map(([name, v]) => <span key={name} className="min-w-0"><span className="block font-semibold tabular-nums">{num(v)}</span><span className="block text-xs tabular-nums text-muted">{decimal((v / base) * 100, 1)}%</span></span>)}</div>
      </>}
    </Block>
  )
}

function Hours({ data }: { data: any }) {
  const { hours, currency, hourlySpend, summary } = data
  const up = Math.max(...hours.map((h: any) => h.revenue), 0), down = Math.max(...hours.map((h: any) => h.spend), 0)
  const total = up + down
  const missing = summary.spend - hourlySpend
  return (
    <Block title="Vendas × investimento por horário">
      {!total ? <p className="grid h-48 place-items-center text-sm text-muted">Nenhuma venda ou gasto por hora no período.</p> : <>
        <ul className="flex h-52 gap-px sm:gap-1">
          {hours.map((h: any) => {
            const text = `${h.hour}h: vendas ${money(h.revenue, currency)}, investido ${money(h.spend, currency)}`
            return (
              <li key={h.hour} title={text} className="group flex flex-1 flex-col hover:bg-panel-2">
                <span className="sr-only">{text}</span>
                <span className="flex items-end border-b border-muted/50" style={{ height: `${(up / total) * 100}%` }}><span className="block w-full rounded-t-sm bg-good" style={{ height: h.revenue ? `max(2px, ${(h.revenue / (up || 1)) * 100}%)` : 0 }} /></span>
                <span className="block flex-1"><span className="block w-full rounded-b-sm bg-warn" style={{ height: h.spend ? `max(2px, ${(h.spend / (down || 1)) * 100}%)` : 0 }} /></span>
              </li>
            )
          })}
        </ul>
        <div className="mt-2 flex gap-px text-xs text-muted sm:gap-1" aria-hidden="true">{hours.map((h: any) => <span key={h.hour} className="relative h-4 flex-1">{h.hour % 4 === 0 && <span className="absolute left-1/2 -translate-x-1/2">{h.hour}h</span>}</span>)}</div>
        <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
          <span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-good" />Vendas, até {money(up, currency)} na hora</span>
          <span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-warn" />Investido, até {money(down, currency)} na hora</span>
        </div>
      </>}
      {missing > 100 && <p className="mt-3 text-xs text-muted">{money(missing, currency)} do gasto ainda não têm a hora informada. A Meta é consultada por hora só para os últimos 3 dias.</p>}
    </Block>
  )
}

function Countries({ rows, currency }: { rows: any[]; currency: string }) {
  const [map, setMap] = useState<{ viewBox: string; paths: Record<string, string> } | null>(null)
  useEffect(() => { fetch('/world.json').then((r) => r.json()).then(setMap).catch(() => {}) }, [])
  const sales = rows.reduce((s, r) => s + Number(r.sales), 0)
  const by = new Map(rows.map((r) => [r.country, Number(r.sales)]))
  const max = Math.max(1, ...by.values())
  return (
    <Block title="Vendas por país" aside={sales > 0 && `${num(sales)} ${sales === 1 ? 'venda' : 'vendas'}`}>
      {!rows.length ? <p className="text-sm text-muted">Nenhuma venda no período.</p> : <>
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {rows.slice(0, 8).map((r) => (
            <li key={r.country} className="rounded-lg border border-line p-3 text-sm">
              <span className="block truncate text-muted" title={country(r.country)}>{country(r.country)}</span>
              <span className="mt-1 block font-semibold tabular-nums">{money(r.revenue, currency)}</span>
              <span className="mt-1 flex justify-between text-xs tabular-nums text-muted"><span>{num(r.sales)} {Number(r.sales) === 1 ? 'venda' : 'vendas'}</span><span>{pct(Number(r.sales) / sales, 0)}</span></span>
            </li>
          ))}
        </ul>
        {map && (
          <svg viewBox={map.viewBox} className="mt-4 w-full" aria-hidden="true">
            {Object.entries(map.paths).map(([code, d]) => {
              const n = by.get(code)
              return <path key={code} d={d} stroke="var(--panel)" strokeWidth="0.6" fill={n ? 'var(--sky)' : 'var(--line)'} fillOpacity={n ? 0.4 + 0.6 * (n / max) : 1}>{n ? <title>{`${country(code)}: ${num(n)}`}</title> : null}</path>
            })}
          </svg>
        )}
      </>}
    </Block>
  )
}
