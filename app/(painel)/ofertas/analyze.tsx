'use client'

import { useState } from 'react'
import { errMessage } from '@/lib/errors'
import { usePanel } from '../../components/ui/ui'
import Icon from '../../components/ui/icons'
import type { OfferRow } from './shared'

const DAYS = 3
const TARGETS = [
  ['ChatGPT', 'https://chatgpt.com/?q='],
  ['Claude', 'https://claude.ai/new?q='],
] as const

const day = (offset: number) => {
  const d = new Date()
  d.setDate(d.getDate() - offset)
  return d.toLocaleDateString('en-CA') // AAAA-MM-DD no fuso do navegador
}
const fmt = (n: unknown, digits = 2) => (n == null || Number.isNaN(Number(n)) ? '—' : Number(n).toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits }))
/** A API devolve dinheiro em centavos: o prompt precisa do valor em reais. */
const cash = (cents: unknown) => (cents == null || Number.isNaN(Number(cents)) ? '—' : fmt(Number(cents) / 100))
const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : '—')

type Page = { total: number; devices: any[]; scroll: any[]; medianTimeMs: number | null; ads: any[] } | null
type Detail = { currency: string; result: any; visitors: number; checkouts: number; events: any[]; errors: any[] }

function line(label: string, d: Detail) {
  const r = d.result
  return `| ${label} | ${d.visitors} | ${d.checkouts} | ${r.sales ?? 0} | ${r.pending ?? 0} | ${r.refused ?? 0} | ${pct(d.checkouts, d.visitors)} | ${pct(r.sales ?? 0, d.visitors)} | ${cash(r.spend)} | ${cash(r.revenue)} | ${cash(r.profit)} | ${r.roas == null ? '—' : fmt(r.roas)} |`
}

const sec = (ms: unknown) => (ms == null ? '—' : `${(Number(ms) / 1000).toFixed(1)} s`)
const share = (v: unknown) => (v == null ? '—' : `${(Number(v) * 100).toFixed(0)}%`)

function pageSection(p: Page) {
  if (!p || !p.total) return ''
  const dev = p.devices.map((d) => `${d.device === 'mobile' ? 'celular' : 'desktop'}: ${d.views} visitas, LCP p50 ${sec(d.p50)} / p75 ${sec(d.p75)}, ${share(d.slow)} acima de 4 s`).join('; ')
  const ads = p.ads.slice(0, 5).map((a) => `${a.name} (${share(a.quickExit)} de ${a.views})`).join('; ') || 'poucos dados'
  return `
## Medições reais da página (t.js do ScaleTrack)
- ${p.total} visitas medidas. ${dev}
- Scroll: ${p.scroll.map((s) => `${s.at}%: ${share(s.share)}`).join(', ')} chegaram. Tempo mediano: ${sec(p.medianTimeMs)}
- Anúncios com mais saída em menos de 3 s sem rolar: ${ads}
`
}

function buildPrompt(offer: OfferRow, total: Detail, days: [string, Detail][], page: Page = null, notes = '') {
  const from = days[0][0], to = days[days.length - 1][0]
  const events = total.events.map((e) => `${e.event_name}: ${e.sent} enviados, ${e.failed} falharam`).join('; ') || 'nenhum'
  const errors = total.errors.map((e) => `${e.error} (${e.total}x)`).join('; ') || 'nenhum'
  return `Você é um analista de performance de ofertas low ticket (infoproduto, tráfego pago na Meta). Analise a oferta abaixo e me diga o que fazer.

## Oferta
- Nome: ${offer.name}
- Página de vendas: ${offer.pageUrl || offer.adLanding || 'não cadastrada'}
- Checkout: ${offer.checkoutPlatform || '—'}
- Período: ${from} a ${to} (últimos ${DAYS} dias; o último dia ainda em andamento). Valores em ${total.currency} (unidades da moeda, não centavos)

## Funil (dados do ScaleTrack)
| Período | Visitantes | Checkouts | Vendas | Pendentes | Recusadas | Visita→Checkout | Visita→Venda | Gasto | Receita | Lucro | ROAS |
|---|---|---|---|---|---|---|---|---|---|---|---|
${days.map(([d, v]) => line(d, v)).join('\n')}
${line('Total', total)}

Nota: pedidos pendentes e recusados não entram em receita/lucro, mas indicam interesse real no checkout.

Eventos enviados à Meta (CAPI): ${events}
Erros de envio: ${errors}
${pageSection(page)}
${notes}
## Clarity
Use as medições acima como base e o Microsoft Clarity (se tiver acesso pela integração) para a URL ${offer.pageUrl || offer.adLanding || 'da página'} no mesmo período: scroll até o preço/CTA, rage clicks, dead clicks, quick backs, erros de JS, diferença celular x desktop. Assista a algumas gravações de quem chegou ao checkout e não comprou. Se não tiver acesso, diga quais números do Clarity eu devo te mandar.

## O que quero
1. Diagnóstico: onde o funil está vazando (anúncio, página, checkout ou pós-checkout) e por quê, com base nos números.
2. Comparação entre os dias: tendência de melhora ou piora.
3. As 3 ações mais importantes para os próximos dias, em ordem de impacto, com o que medir para saber se funcionou.
4. Se os dados forem poucos para concluir algo, diga isso em vez de chutar.

Responda em português, direto e em tópicos.`
}

/** Botoes que montam o prompt e abrem o ChatGPT ou o Claude com ele preenchido (e copiado). */
function AiButtons({ build, label, hint }: { build: () => Promise<string>; label: (ai: string) => string; hint: string }) {
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  async function open(ai: string, base: string) {
    // Abre a aba ja no clique para o navegador nao bloquear o pop-up.
    const tab = window.open('about:blank', '_blank')
    setBusy(ai); setError('')
    try {
      const prompt = await build()
      await navigator.clipboard?.writeText(prompt).catch(() => {})
      const url = base + encodeURIComponent(prompt)
      if (tab) tab.location.href = url
      else window.location.href = url
    } catch (e) {
      tab?.close()
      setError(errMessage(e) || 'Não foi possível montar a análise.')
    } finally {
      setBusy('')
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {TARGETS.map(([ai, base]) => (
        <button key={ai} onClick={() => open(ai, base)} disabled={!!busy} className="btn" title={hint}>
          <Icon name="chart" /> {busy === ai ? 'Montando…' : label(ai)}
        </button>
      ))}
      {error && <span role="alert" className="text-sm text-bad">{error}</span>}
    </div>
  )
}

async function loadDetail(dashboardId: string, id: string, from: string, to: string): Promise<Detail> {
  const r = await fetch(`/api/offers/detail?dashboardId=${dashboardId}&from=${from}&to=${to}&id=${id}`)
  const j = await r.json()
  if (!r.ok) throw new Error(j.error || 'Não foi possível carregar os dados.')
  return j
}

export default function AnalyzeOffer({ offer }: { offer: OfferRow }) {
  const { dashboardId } = usePanel()
  const build = async () => {
    const dates = Array.from({ length: DAYS }, (_, i) => day(DAYS - 1 - i))
    const load = (from: string, to: string) => loadDetail(dashboardId, offer.id, from, to)
    const [total, ...perDay] = await Promise.all([load(dates[0], dates[DAYS - 1]), ...dates.map((d) => load(d, d))])
    const page = await fetch(`/api/metrics/quality?dashboardId=${dashboardId}&from=${dates[0]}&to=${dates[DAYS - 1]}&offer=${offer.id}`)
      .then((r) => (r.ok ? r.json() : null)).then((j) => j?.page ?? null).catch(() => null)
    const notes = await fetch(`/api/offers/notes?dashboardId=${dashboardId}&offerId=${offer.id}&from=${dates[0]}&to=${dates[DAYS - 1]}`)
      .then((r) => (r.ok ? r.json() : null)).then((j) => j?.text ?? '').catch(() => '')
    return buildPrompt(offer, total, dates.map((d, i) => [d, perDay[i]]), page, notes)
  }
  return <AiButtons build={build} label={(ai) => `Analisar no ${ai}`} hint={`Analisa os últimos ${DAYS} dias desta oferta`} />
}

function buildDayPrompt(rows: [OfferRow, Detail, Detail][], today: string, yesterday: string, currency: string) {
  const table = rows.map(([o, t, y]) => `${line(`${o.name} (hoje)`, t)}\n${line(`${o.name} (ontem)`, y)}`).join('\n')
  const sum = (k: 'spend' | 'revenue' | 'profit', i: 1 | 2) => cash(rows.reduce((a, r) => a + Number(r[i].result[k] || 0), 0))
  return `Você é um analista de performance de ofertas low ticket (infoproduto, tráfego pago na Meta). Analise o dia de hoje de todas as minhas ofertas e me diga o que fazer.

Hoje: ${today}, parcial até ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} (dia em andamento). Comparação: ontem, ${yesterday}, dia inteiro: para comparar, proporcione ontem pelo horário de agora. Valores em ${currency} (unidades da moeda, não centavos).
Total hoje: gasto ${sum('spend', 1)}, receita ${sum('revenue', 1)}, lucro ${sum('profit', 1)}. Ontem: gasto ${sum('spend', 2)}, receita ${sum('revenue', 2)}, lucro ${sum('profit', 2)}.

## Ofertas (dados do ScaleTrack)
| Oferta | Visitantes | Checkouts | Vendas | Pendentes | Recusadas | Visita→Checkout | Visita→Venda | Gasto | Receita | Lucro | ROAS |
|---|---|---|---|---|---|---|---|---|---|---|---|
${table}

Nota: pedidos pendentes e recusados não entram em receita/lucro, mas indicam interesse real no checkout.

Páginas: ${rows.map(([o]) => `${o.name}: ${o.pageUrl || o.adLanding || 'sem página cadastrada'}`).join('; ')}

## Clarity
Se tiver acesso ao Microsoft Clarity, compare hoje com ontem nas páginas acima: rage clicks, dead clicks, scroll até o preço e erros de JS. Se não tiver, ignore esta parte.

## O que quero
1. Um placar do dia: quais ofertas estão no lucro, quais no prejuízo e quanto.
2. Para cada oferta com gasto: manter, cortar verba, pausar ou escalar, com o motivo em uma linha.
3. O que mudou de ontem para hoje que merece atenção (queda de conversão, CPA subindo, oferta que parou de vender).
4. Lembre que hoje ainda não acabou: não conclua nada com poucos dados, diga quando é cedo demais.

Responda em português, direto e em tópicos.`
}

export function AnalyzeAllOffers({ offers }: { offers: OfferRow[] }) {
  const { dashboardId } = usePanel()
  const active = offers.filter((o) => o.status === 'active')
  if (!active.length) return null
  const build = async () => {
    const today = day(0), yesterday = day(1)
    const rows = await Promise.all(active.map(async (o) => [o, await loadDetail(dashboardId, o.id, today, today), await loadDetail(dashboardId, o.id, yesterday, yesterday)] as [OfferRow, Detail, Detail]))
    const moved = rows.filter(([, t, y]) => t.visitors || t.result.spend || t.result.sales || y.result.spend || y.result.sales)
    if (!moved.length) throw new Error('Nenhuma oferta ativa teve gasto, visita ou venda hoje ou ontem.')
    return buildDayPrompt(moved, today, yesterday, rows[0][1].currency)
  }
  return <AiButtons build={build} label={(ai) => `Analisar o dia no ${ai}`} hint="Analisa hoje de todas as ofertas ativas, comparando com ontem" />
}
