'use client'

import Link from 'next/link'
import { createPortal } from 'react-dom'
import MetricGuide from '../../components/metric-guide'
import { metricBand, BAND_LABELS } from '../../../lib/metric-thresholds'
import { useEffect, useRef, useState } from 'react'
import BarChart from '../../components/bar-chart'
import { cachedJson } from '../../components/cached-json'
import Icon, { type IconName } from '../../components/icons'
import LinkLoose from '../../components/link-loose'
import LinkOffer from '../../components/link-offer'
import { CardGroup, decimal, Empty, Loading, money, num, pct, ratio, usePanel } from '../../components/ui'

export default function DashboardPage() {
  const { dashboardId, from, to, currency } = usePanel()
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [selectedAccount, setSelectedAccount] = useState<string>('all')
  const [editingThresholdId, setEditingThresholdId] = useState<string | null>(null)
  const [thresholdInput, setThresholdInput] = useState<string>('')
  const dataRef = useRef<any>(null)

  useEffect(() => {
    dataRef.current = data
  }, [data])

  const saveThreshold = async (accId: string) => {
    const cleanStr = thresholdInput.replace(/\./g, '').replace(',', '.')
    const numVal = parseFloat(cleanStr)
    const cents = isNaN(numVal) ? 0 : Math.round(numVal * 100)
    try {
      await fetch('/api/integrations/accounts', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: accId, billingThresholdCents: cents }),
      })
      setEditingThresholdId(null)
      fetchSummary()
    } catch {}
  }

  const latest = useRef(0)
  const shown = useRef('')
  const fetchSummary = () => {
    if (!dashboardId) return
    const hasData = Boolean(dataRef.current)
    if (!hasData) setLoading(true)

    let url = `/api/metrics/summary?dashboardId=${dashboardId}&from=${from}&to=${to}`
    if (selectedAccount && selectedAccount !== 'all') {
      url += `&accounts=${encodeURIComponent(selectedAccount)}`
    }

    const mine = ++latest.current
    cachedJson(url, (j) => { if (mine === latest.current) { shown.current = url; setData(j); setLoading(false) } })
      .catch((e) => {
        // Falha passageira nao apaga o que ja esta na tela.
        if (mine === latest.current && shown.current !== url) setData({ error: e?.message || 'Falha ao carregar dashboard.' })
      })
      .finally(() => {
        if (mine === latest.current) setLoading(false)
      })
  }

  useEffect(() => {
    fetchSummary()
    const refresh = () => { if (document.visibilityState === 'visible') fetchSummary() }
    const timer = window.setInterval(refresh, 30000)
    window.addEventListener('focus', refresh)
    window.addEventListener('scaletrack:meta-sync', fetchSummary)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('scaletrack:meta-sync', fetchSummary)
    }
  }, [dashboardId, from, to, selectedAccount])

  const exportSummaryCsv = () => {
    if (!data) return
    const rows = [
      ['Métrica', 'Valor'],
      ['Faturamento Líquido', money(data.revenue, currency)],
      ['Faturamento Bruto', money(data.grossRevenue, currency)],
      ['Gasto em Ads', money(data.spend, currency)],
      ['Lucro', money(data.profit, currency)],
      ['ROAS', ratio(data.roas)],
      ['CPA', data.cpa == null ? '—' : money(data.cpa, currency)],
      ['Vendas Aprovadas', String(data.ordersCount?.approved || 0)],
      ['Vendas Pendentes', String(data.ordersCount?.pending || 0)],
      ['Período', `${from} até ${to}`],
    ]
    const csvContent =
      'data:text/csv;charset=utf-8,' + rows.map((e) => e.map((c) => `"${c}"`).join(',')).join('\n')
    const encodedUri = encodeURI(csvContent)
    const link = document.createElement('a')
    link.setAttribute('href', encodedUri)
    link.setAttribute('download', `dashboard_${from}_${to}.csv`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
  }

  if (loading && !data) return <Loading rows={5} label="Carregando métricas" />

  if (data?.error) {
    return <div role="alert" className="rounded-lg border border-bad/40 bg-bad/10 px-4 py-3 text-sm text-bad">Não foi possível carregar as métricas: {data.error}</div>
  }

  const o = data.ordersCount || {}
  const totalApprovedSales = Number(o.approved || 0)
  const roasBand = metricBand('roas', data.roas)
  const empty = o.total === 0 && Number(data.spend || 0) === 0
  const arpu = totalApprovedSales > 0 ? Math.round(Number(data.revenue || 0) / totalApprovedSales) : 0
  const accounts = (data.byAdAccount || []).map((acc: any) => {
    const prepaid = Boolean(acc.isPrepay) || Boolean(acc.fundingSourceLabel?.includes('Saldo'))
    const balance = Number(acc.balanceCents) || 0
    const enabled = Number(acc.enabled) === 1
    return { ...acc, prepaid, balance, enabled, low: enabled && prepaid && balance <= 2000 }
  }).sort((a: any, b: any) => Number(b.enabled) - Number(a.enabled))
  const prepaidTotal = accounts.reduce((sum: number, a: any) => sum + (a.enabled && a.prepaid ? a.balance : 0), 0)
  const payments = (data.byPaymentMethod || []).filter((m: any) => Number(m.sales || 0) > 0)
  const chargeback = totalApprovedSales > 0 ? Number(o.chargedback || 0) / totalApprovedSales : 0

  return (
    <div className="space-y-5">
      {createPortal(
        <select aria-label="Conta de anúncio" value={selectedAccount} onChange={(e) => setSelectedAccount(e.target.value)} className="field">
          <option value="all">Todas as contas</option>
          {accounts.map((acc: any) => <option key={acc.accountId} value={acc.accountId}>{acc.name || acc.accountId}</option>)}
        </select>, document.getElementById('header-filters')!)}
      {createPortal(
        <button onClick={exportSummaryCsv} className="btn h-11 md:h-11" aria-label="Exportar"><Icon name="download" /><span className="hidden sm:inline">Exportar</span></button>,
        document.getElementById('header-actions')!)}

      {empty && <PrimeiroUso />}

      <div className="grid grid-cols-2 gap-3 md:gap-5 xl:grid-cols-4">
        <Kpi icon="money" title="Faturamento líquido" value={money(data.revenue, currency)} tone="sky" sub={`Bruto ${money(data.grossRevenue, currency)}`} />
        <Kpi icon="target" title="Investimento total" value={money(data.spend, currency)} tone="warn" sub="Gasto na Meta Ads" />
        <Kpi icon={data.profit >= 0 ? 'up' : 'down'} title="Lucro operacional" value={money(data.profit, currency)} tone={data.profit >= 0 ? 'good' : 'bad'} sub={data.margin == null ? 'Sem faturamento' : `Margem ${pct(data.margin)}`} highlight />
        <Kpi icon="chart" title="ROAS médio" value={data.roas == null ? '—' : `${ratio(data.roas)}x`} tone={roasBand === 'ideal' ? 'good' : roasBand === 'attention' ? 'warn' : roasBand ? 'bad' : 'sky'} sub={roasBand ? BAND_LABELS[roasBand] : 'Sem gasto no período'} />
      </div>

      <CardGroup className="grid-cols-2 sm:grid-cols-3 xl:grid-cols-6">
        <Stat title="Vendas" value={num(o.approved)} />
        <Stat title="Pendentes" value={money(data.pendingRevenue, currency)} sub={`${num(o.pending)} vendas`} />
        <Stat title="Reembolsos" value={money(data.refundedRevenue, currency)} sub={`${num(o.refunded)} vendas`} />
        <Stat title="Chargeback" value={pct(chargeback)} sub={`${num(o.chargedback)} vendas`} />
        <Stat title="CPA" value={data.cpa == null ? '—' : money(data.cpa, currency)} sub="Custo por venda" />
        <Stat title="Ticket médio" value={money(arpu, currency)} sub="Receita por venda" />
      </CardGroup>

      <section className="card p-4 md:p-5">
        <h2 className="mb-4 flex items-center gap-3 font-semibold"><Badge icon="chart" tone="brand" /> Distribuição de lucro nas ofertas</h2>
        <div className="grid gap-4 lg:grid-cols-2">
          <Offers title="Ofertas positivas" tone="good" rows={data.offers?.positive || []} currency={currency} empty="Nenhuma oferta no positivo nesse período." />
          <Offers title="Ofertas negativas" tone="bad" rows={data.offers?.negative || []} currency={currency} empty="Nenhuma oferta no negativo nesse período." />
        </div>
        <p className="mt-3 text-xs text-muted">O gasto de cada campanha vai para a oferta que ela mais vendeu ou, se ainda não vendeu, para a oferta da mesma página de destino.</p>
      </section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Block title="Funil de conversão" hint="Do clique no anúncio até a venda aprovada">
          {data.funnel ? (
            <ol className="space-y-3">
              {([['Cliques', 'clicks'], ['Visitas na página', 'pageViews'], ['Checkouts iniciados', 'ics'], ['Vendas iniciadas', 'initiatedSales'], ['Vendas aprovadas', 'approvedSales']] as const).map(([label, key], i) => {
                const step = data.funnel[key] || {}
                const rate = i ? Number(step.rate || 0) : 100
                return (
                  <li key={key} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1.5 text-sm md:grid-cols-[10rem_1fr_4rem_4rem] 2xl:grid-cols-[10rem_1fr_4rem_4rem_7.5rem]">
                    <span>{label}</span>
                    <Meter value={rate} className="order-last col-span-2 bg-brand md:order-none md:col-span-1" />
                    <span className="text-right font-semibold tabular-nums">{num(step.count || 0)}</span>
                    <span className="hidden text-right tabular-nums text-muted md:block">{decimal(rate, 1)}%</span>
                    <span className="hidden text-right text-xs tabular-nums text-muted 2xl:block">{i ? `queda de ${decimal(Number(step.drop || 0), 1)}%` : ''}</span>
                  </li>
                )
              })}
            </ol>
          ) : <p className="text-sm text-muted">Sem dados suficientes para o funil.</p>}
        </Block>

        <Block title="Últimas vendas" hint="No período" aside={<Link href="/pedidos" className="text-sm text-brand hover:underline">Ver todas</Link>}>
          {data.offers?.latest?.length ? (
            <ul className="-my-3 divide-y divide-line/60">
              {data.offers.latest.map((sale: any) => (
                <li key={sale.id} className="flex items-center gap-3 py-3 text-sm">
                  <Badge icon="money" tone="good" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium" title={sale.product}>{sale.product || 'Produto sem nome'}</div>
                    <div className="truncate text-xs text-muted">{new Date(sale.createdAt).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}{sale.bump ? ` · Order bump de ${sale.offer}` : sale.offer !== sale.product ? ` · ${sale.offer}` : ''}</div>
                  </div>
                  <span className="font-semibold tabular-nums text-good">{money(sale.revenue, currency)}</span>
                </li>
              ))}
            </ul>
          ) : <p className="py-8 text-center text-sm text-muted">Nenhuma venda aprovada no período.</p>}
        </Block>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <BarChart title="Faturamento por dia" rows={data.byDay || []} xKey="day" currency={currency} formatLabel={dayLabel} />
        <BarChart title="Faturamento por hora" rows={data.byHour || []} xKey="hour" currency={currency} />
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Block title="Taxa de aprovação" hint="Por método de pagamento">
          <List empty="Nenhum pedido no período." rows={(data.approvalByMethod || []).map((m: any) => {
            const rate = Number(m.rate || 0)
            return { key: m.method, label: formatMethodName(m.method), detail: `${m.sales} de ${m.total}`, value: `${rate.toFixed(0)}%`, width: rate, tone: rate >= 70 ? 'bg-good' : rate >= 40 ? 'bg-warn' : 'bg-bad' }
          })} />
        </Block>
        <Block title="Vendas por pagamento" hint="Compras aprovadas">
          <List empty="Nenhuma venda aprovada no período." rows={payments.map((m: any) => {
            const share = totalApprovedSales ? (Number(m.sales) / totalApprovedSales) * 100 : 0
            return { key: m.method, label: formatMethodName(m.method), detail: `${share.toFixed(0)}%`, value: num(m.sales), width: share }
          })} />
        </Block>
        <Block title="Vendas por posicionamento" hint="Onde o anúncio apareceu">
          <List empty="Nenhum dado de posicionamento no período." rows={(data.byPlacement || []).map((p: any) => ({
            key: p.placement, label: String(p.placement).replace(/_/g, ' '), detail: `${decimal(Number(p.pct || 0), 1)}%`, value: num(p.sales), width: Number(p.pct || 0),
          }))} />
        </Block>
      </div>

      <MetricGuide currency={currency} current={{ ctr: data.ctr, cpc: data.cpc, roas: data.roas, clicks: data.clicks, visits: data.funnel?.pageViews?.count, ic: data.funnel?.ics?.count, approvedOrders: o.approved }} />

      <Block title="Saldo das contas" hint="Saldo pré-pago ou fatura atual de cada conta" aside={prepaidTotal > 0 && <span className="text-sm text-muted">Pré-pago total <b className="tabular-nums text-fg">{money(prepaidTotal, currency)}</b></span>}>
        {accounts.length === 0 ? <Empty>Nenhuma conta importada. <Link href="/integracoes" className="text-brand hover:underline">Conectar em Integrações</Link></Empty> : (
          <ul className="-my-3 divide-y divide-line/60">
            {accounts.map((acc: any) => {
              const cur = acc.currency || currency
              const limit = Number(acc.billingThresholdCents) || 0
              const used = limit ? (acc.balance / limit) * 100 : 0
              return (
                <li key={acc.accountId} className="grid items-center gap-x-6 gap-y-2 py-3 text-sm md:grid-cols-[minmax(0,1.4fr)_9rem_minmax(0,1.6fr)]">
                  <div className="min-w-0">
                    <div className="truncate font-medium" title={acc.name}>{acc.name || acc.accountId}</div>
                    <div className="truncate text-xs text-muted" title={acc.fundingSourceLabel}>{acc.enabled ? '' : 'Desativada · '}{acc.prepaid ? 'Pré-pago' : 'Pós-pago'} · {acc.fundingSourceLabel || acc.accountId}</div>
                  </div>
                  <div className="md:text-right">
                    <div className={`font-semibold tabular-nums ${acc.low ? 'text-bad' : ''}`}>{money(acc.balance, cur)}</div>
                    <div className="text-xs text-muted">{acc.prepaid ? 'disponível' : 'a pagar'}</div>
                  </div>
                  {!acc.prepaid && (
                    editingThresholdId === acc.id ? (
                      <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); void saveThreshold(acc.id) }}>
                        <input autoFocus inputMode="decimal" aria-label="Valor em que a Meta cobra o cartão" value={thresholdInput} onChange={(e) => setThresholdInput(e.target.value)} placeholder="415,00" className="field w-28" />
                        <button className="btn btn-primary">Salvar</button>
                        <button type="button" onClick={() => setEditingThresholdId(null)} className="btn">Cancelar</button>
                      </form>
                    ) : (
                      <div className="min-w-0">
                        <button className="flex items-center gap-2 text-xs text-muted hover:text-fg" onClick={() => {
                          setEditingThresholdId(acc.id)
                          setThresholdInput(limit > 0 ? (limit / 100).toFixed(2).replace('.', ',') : '')
                        }}>
                          {limit ? <>Cobrança ao chegar a <b className="tabular-nums text-fg">{money(limit, cur)}</b> · restam {money(Math.max(0, limit - acc.balance), cur)}</> : 'Definir valor de cobrança'}
                          <Icon name="edit" className="h-3.5 w-3.5" />
                        </button>
                        {limit > 0 && <Meter value={used} className={`mt-2 ${used >= 90 ? 'bg-bad' : used >= 70 ? 'bg-warn' : 'bg-brand'}`} />}
                      </div>
                    )
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </Block>
    </div>
  )
}

/* ---------------- componentes auxiliares ---------------- */

type Tone = 'brand' | 'sky' | 'good' | 'warn' | 'bad'
const TONES: Record<Tone, { text: string; badge: string }> = {
  brand: { text: 'text-brand', badge: 'bg-brand/15 text-brand' },
  sky: { text: 'text-sky', badge: 'bg-sky/15 text-sky' },
  good: { text: 'text-good', badge: 'bg-good/15 text-good' },
  warn: { text: 'text-warn', badge: 'bg-warn/15 text-warn' },
  bad: { text: 'text-bad', badge: 'bg-bad/15 text-bad' },
}

function Badge({ icon, tone }: { icon: IconName; tone: Tone }) {
  return <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${TONES[tone].badge}`}><Icon name={icon} className="h-[18px] w-[18px]" /></span>
}

/** O lucro leva destaque: e o numero que decide o dia. */
function Kpi({ icon, title, value, sub, tone, highlight }: { icon: IconName; title: string; value: string; sub: string; tone: Tone; highlight?: boolean }) {
  return (
    <div className={`card min-w-0 p-4 md:p-5 ${highlight ? (tone === 'bad' ? '!border-bad/50 !bg-bad/10' : '!border-brand/60 !bg-brand/10') : ''}`}>
      <div className="flex items-center gap-3">
        <span className="hidden sm:block"><Badge icon={icon} tone={tone} /></span>
        <span className="text-sm text-muted">{title}</span>
      </div>
      <div className={`mt-2 truncate text-xl font-semibold tabular-nums sm:mt-4 md:text-3xl ${TONES[tone].text}`} title={value}>{value}</div>
      <div className="mt-1 truncate text-xs text-muted md:text-sm">{sub}</div>
    </div>
  )
}

const NO_OFFER = 'Sem oferta identificada'

function Offers({ title, tone, rows, currency, empty }: { title: string; tone: 'good' | 'bad'; rows: any[]; currency: string; empty: string }) {
  const total = rows.reduce((sum, r) => sum + r.profit, 0)
  const [linking, setLinking] = useState('')
  return (
    <div className={`flex flex-col overflow-hidden rounded-lg border ${tone === 'good' ? 'border-good/30 bg-good/5' : 'border-bad/30 bg-bad/5'}`}>
      <div className={`flex items-center gap-2 border-b px-4 py-2.5 text-sm font-medium ${tone === 'good' ? 'border-good/30 text-good' : 'border-bad/30 text-bad'}`}>
        <Icon name={tone === 'good' ? 'up' : 'down'} /> {title}
        <span className="ml-auto text-xs font-normal text-muted">{num(rows.length)} {rows.length === 1 ? 'oferta' : 'ofertas'}</span>
      </div>
      {rows.length === 0 ? <p className="grid flex-1 place-items-center px-4 py-10 text-center text-sm text-muted">{empty}</p> : (
        <ul className="max-h-80 flex-1 divide-y divide-line/60 overflow-y-auto">
          {rows.map((r) => (
            <li key={r.name} className="flex items-center gap-3 px-4 py-3 text-sm">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <Link href={`/anuncios?oferta=${encodeURIComponent(r.name)}&aba=resumo`} className="truncate font-medium underline-offset-4 hover:text-brand hover:underline" title={`${r.name}: ver funil`}>{r.name}</Link>
                  {r.paused ? <span className="tag bg-warn/15 text-warn">Em pausa</span> : r.active && <span className="tag bg-brand/15 text-brand">Ativa</span>}
                </div>
                <div className="mt-0.5 truncate text-xs text-muted">
                  {r.spend > 0 ? `ROAS ${ratio(r.roas)}x · ` : ''}{num(r.sales)} {r.sales === 1 ? 'venda' : 'vendas'} · {r.spend > 0 ? `gasto ${money(r.spend, currency)}` : 'sem gasto registrado'}
                </div>
                {!r.id && <button type="button" onClick={() => setLinking(r.name)} className="btn mt-2 h-8 px-3 text-xs"><Icon name="plus" className="h-3.5 w-3.5" /> {r.name === NO_OFFER ? 'Vincular campanhas' : 'Vincular a uma oferta'}</button>}
              </div>
              <span className={`shrink-0 font-semibold tabular-nums ${TONES[tone].text}`}>{money(r.profit, currency)}</span>
            </li>
          ))}
        </ul>
      )}
      <div className={`flex items-center justify-between border-t px-4 py-2.5 text-sm font-semibold ${tone === 'good' ? 'border-good/30' : 'border-bad/30'}`}>
        Total no {tone === 'good' ? 'positivo' : 'negativo'}<span className={`tabular-nums ${TONES[tone].text}`}>{money(total, currency)}</span>
      </div>
      {linking && (linking === NO_OFFER ? <LinkLoose onClose={() => setLinking('')} /> : <LinkOffer product={linking} onClose={() => setLinking('')} />)}
    </div>
  )
}

function Stat({ title, value, sub }: { title: string; value: string; sub?: string }) {
  return (
    <div className="min-w-0 bg-panel px-4 py-3 md:px-5">
      <div className="truncate text-sm text-muted">{title}</div>
      <div className="mt-1 truncate font-semibold tabular-nums" title={value}>{value}</div>
      {sub && <div className="mt-0.5 truncate text-xs text-muted">{sub}</div>}
    </div>
  )
}

function Block({ title, hint, aside, children }: { title: string; hint: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="card p-4 md:p-5">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-sm font-semibold">{title}<span className="ml-2 font-normal text-muted">{hint}</span></h2>
        {aside}
      </div>
      {children}
    </section>
  )
}

function Meter({ value, className = 'bg-brand' }: { value: number; className?: string }) {
  const [layout, color] = [className.replace(/bg-\S+/, ''), className.match(/bg-\S+/)?.[0] || 'bg-brand']
  return (
    <div className={`h-1.5 overflow-hidden rounded-full bg-ink ${layout}`} aria-hidden="true">
      <div className={`h-full rounded-full ${color}`} style={{ width: `${Math.min(100, value > 0 ? Math.max(1, value) : 0)}%` }} />
    </div>
  )
}

function List({ rows, empty }: { rows: { key: string; label: string; detail: string; value: string; width: number; tone?: string }[]; empty: string }) {
  if (!rows.length) return <p className="py-8 text-center text-sm text-muted">{empty}</p>
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.key} className="space-y-1.5 text-sm">
          <div className="flex items-baseline gap-3">
            <span className="min-w-0 flex-1 truncate" title={r.label}>{r.label}</span>
            <span className="text-xs tabular-nums text-muted">{r.detail}</span>
            <span className="min-w-8 text-right font-semibold tabular-nums">{r.value}</span>
          </div>
          <Meter value={r.width} className={r.tone} />
        </li>
      ))}
    </ul>
  )
}

/** "2026-12-16" -> "16/12" */
const dayLabel = (v: any) => String(v).replace(/^\d{4}-(\d{2})-(\d{2}).*/, '$2/$1')

function PrimeiroUso() {
  return (
    <div className="card p-5">
      <h2 className="font-medium">Nenhum dado nesse período</h2>
      <p className="mt-1 text-sm text-muted">Se você está começando, faltam três passos:</p>
      <ol className="mt-3 list-inside list-decimal space-y-1.5 text-sm text-muted">
        <li>Instale o script na sua página de vendas</li>
        <li>Configure as UTMs no anúncio da Meta</li>
        <li>Aponte o webhook da plataforma de pagamento</li>
      </ol>
      <Link href="/rastreamento" className="mt-4 inline-block text-sm text-brand hover:underline">Ver o script e as UTMs</Link>
    </div>
  )
}

function formatMethodName(method: string) {
  if (!method) return 'Outro'
  const m = method.toLowerCase()
  if (m === 'cartão' || m === 'credit_card') return 'Cartão'
  if (m === 'mercado_pago') return 'Mercado Pago'
  if (m === 'paypal') return 'PayPal'
  if (m === 'bank_transfer') return 'Bank Transfer / Boleto'
  if (m === 'pix' || m === 'cashpayment') return 'Pix'
  return (method.charAt(0).toUpperCase() + method.slice(1)).replace(/_/g, ' ')
}
