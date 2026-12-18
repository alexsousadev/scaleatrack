'use client'

import { useState } from 'react'
import { usePanel } from '../../components/ui'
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
const fmt = (n: unknown, digits = 2) => (n == null || Number.isNaN(Number(n)) ? '—' : Number(n).toFixed(digits))
const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : '—')

type Detail = { currency: string; result: any; visitors: number; checkouts: number; events: any[]; errors: any[] }

function line(label: string, d: Detail) {
  const r = d.result
  return `| ${label} | ${d.visitors} | ${d.checkouts} | ${r.sales ?? 0} | ${pct(d.checkouts, d.visitors)} | ${pct(r.sales ?? 0, d.visitors)} | ${fmt(r.spend)} | ${fmt(r.revenue)} | ${fmt(r.profit)} | ${r.roas == null ? '—' : fmt(r.roas)} |`
}

function buildPrompt(offer: OfferRow, total: Detail, days: [string, Detail][]) {
  const from = days[0][0], to = days[days.length - 1][0]
  const events = total.events.map((e) => `${e.event_name}: ${e.sent} enviados, ${e.failed} falharam`).join('; ') || 'nenhum'
  const errors = total.errors.map((e) => `${e.error} (${e.total}x)`).join('; ') || 'nenhum'
  return `Você é um analista de performance de ofertas low ticket (infoproduto, tráfego pago na Meta). Analise a oferta abaixo e me diga o que fazer.

## Oferta
- Nome: ${offer.name}
- Página de vendas: ${offer.pageUrl || 'não cadastrada'}
- Checkout: ${offer.checkoutPlatform || '—'}
- Período: ${from} a ${to} (últimos ${DAYS} dias), moeda ${total.currency}

## Funil (dados do ScaleTrack)
| Período | Visitantes | Checkouts | Vendas | Visita→Checkout | Visita→Venda | Gasto | Receita | Lucro | ROAS |
|---|---|---|---|---|---|---|---|---|---|
${days.map(([d, v]) => line(d, v)).join('\n')}
${line('Total', total)}

Eventos enviados à Meta (CAPI): ${events}
Erros de envio: ${errors}

## Clarity
Use o Microsoft Clarity (se tiver acesso pela integração) para a URL ${offer.pageUrl || 'da página'} no mesmo período: scroll até o preço/CTA, rage clicks, dead clicks, quick backs, erros de JS, diferença celular x desktop. Assista a algumas gravações de quem chegou ao checkout e não comprou. Se não tiver acesso, diga quais números do Clarity eu devo te mandar.

## O que quero
1. Diagnóstico: onde o funil está vazando (anúncio, página, checkout ou pós-checkout) e por quê, com base nos números.
2. Comparação entre os dias: tendência de melhora ou piora.
3. As 3 ações mais importantes para os próximos dias, em ordem de impacto, com o que medir para saber se funcionou.
4. Se os dados forem poucos para concluir algo, diga isso em vez de chutar.

Responda em português, direto e em tópicos.`
}

export default function AnalyzeOffer({ offer }: { offer: OfferRow }) {
  const { dashboardId } = usePanel()
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  async function load(from: string, to: string): Promise<Detail> {
    const r = await fetch(`/api/offers/detail?dashboardId=${dashboardId}&from=${from}&to=${to}&id=${offer.id}`)
    const j = await r.json()
    if (!r.ok) throw new Error(j.error || 'Não foi possível carregar os dados.')
    return j
  }

  async function open(label: string, base: string) {
    // Abre a aba já no clique para o navegador não bloquear o pop-up.
    const tab = window.open('about:blank', '_blank')
    setBusy(label); setError('')
    try {
      const dates = Array.from({ length: DAYS }, (_, i) => day(DAYS - 1 - i))
      const [total, ...perDay] = await Promise.all([load(dates[0], dates[DAYS - 1]), ...dates.map((d) => load(d, d))])
      const prompt = buildPrompt(offer, total, dates.map((d, i) => [d, perDay[i]]))
      await navigator.clipboard?.writeText(prompt).catch(() => {})
      const url = base + encodeURIComponent(prompt)
      if (tab) tab.location.href = url
      else window.location.href = url
    } catch (e: any) {
      tab?.close()
      setError(e?.message || 'Não foi possível montar a análise.')
    } finally {
      setBusy('')
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {TARGETS.map(([label, base]) => (
        <button key={label} onClick={() => open(label, base)} disabled={!!busy} className="btn" title={`Analisa os últimos ${DAYS} dias no ${label}`}>
          {busy === label ? 'Montando…' : `Analisar no ${label}`}
        </button>
      ))}
      {error && <span role="alert" className="text-sm text-bad">{error}</span>}
    </div>
  )
}
