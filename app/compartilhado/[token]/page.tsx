import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { hitRateLimit, loginRateLimitKey } from '@/lib/auth/login-rate-limit'
import { shareView } from '@/lib/auth/share-links'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Resumo compartilhado', robots: { index: false, follow: false }, referrer: 'no-referrer' }

const money = (cents: number, currency: string) => {
  try { return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency }) } catch { return (cents / 100).toFixed(2) }
}
const minus = (cents: number, currency: string) => (cents >= 0 ? `− ${money(cents, currency)}` : `+ ${money(-cents, currency)}`)
const monthLabel = (m: string) => {
  const [y, mo] = m.split('-').map(Number)
  return new Date(Date.UTC(y, mo - 1, 15)).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' })
}

function Notice({ children }: { children: React.ReactNode }) {
  return <main className="mx-auto max-w-md p-6"><p className="card p-6 text-center text-sm text-muted">{children}</p></main>
}

function Line({ label, value, strong, tone }: { label: string; value: string; strong?: boolean; tone?: 'good' | 'bad' }) {
  return (
    <div className={`flex items-center justify-between gap-4 px-4 py-3 text-sm ${strong ? 'font-semibold' : ''}`}>
      <span className={strong ? '' : 'text-muted'}>{label}</span>
      <span className={`tabular-nums ${tone === 'good' ? 'text-good' : tone === 'bad' ? 'text-bad' : ''}`}>{value}</span>
    </div>
  )
}

export default async function SharedPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  if (await hitRateLimit(`share:${loginRateLimitKey(await headers())}`, 60, 15 * 60 * 1000)) return <Notice>Muitas tentativas. Tente de novo em alguns minutos.</Notice>
  const view = await shareView(token)
  if (!view) return <Notice>Este link expirou, foi revogado ou não existe.</Notice>
  const c = view.currency
  const expires = new Date(view.expiresAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })

  return (
    <main className="mx-auto max-w-xl space-y-4 p-4 md:py-10">
      <header>
        <h1 className="text-xl font-semibold">{view.kind === 'dre' ? 'Fechamento' : view.offer?.name || 'Resumo da oferta'}</h1>
        <p className="text-sm capitalize text-muted">{monthLabel(view.month)}</p>
      </header>
      <section className="card divide-y divide-line">
        {view.dre ? (
          <>
            <Line label="Faturamento bruto" value={money(view.dre.gross, c)} />
            <Line label="Taxas de gateway" value={minus(view.dre.gatewayFees, c)} />
            <Line label="Comissões e outros descontos" value={minus(view.dre.otherDeductions, c)} />
            <Line label="Receita líquida" value={money(view.dre.net, c)} strong />
            <Line label="Anúncios" value={minus(view.dre.ads, c)} />
            <Line label="Impostos" value={minus(view.dre.tax, c)} />
            <Line label="Custos de produto" value={minus(view.dre.productCost, c)} />
            <Line label="Despesas" value={minus(view.dre.expenses, c)} />
            <Line label="Lucro final" value={money(view.dre.profit, c)} strong tone={view.dre.profit >= 0 ? 'good' : 'bad'} />
            <Line label="Reembolsos e chargebacks (já fora do bruto)" value={money(view.dre.refunds, c)} />
          </>
        ) : view.offer ? (
          <>
            <Line label="Receita líquida" value={money(view.offer.revenue, c)} />
            <Line label="Investimento" value={money(view.offer.spend, c)} />
            <Line label="Lucro" value={money(view.offer.profit, c)} strong tone={view.offer.profit >= 0 ? 'good' : 'bad'} />
            <Line label="ROAS" value={view.offer.roas != null ? view.offer.roas.toFixed(2).replace('.', ',') : '—'} />
            <Line label="Vendas" value={String(view.offer.sales)} />
            <Line label="Visitantes" value={String(view.offer.visitors)} />
            <Line label="Checkouts iniciados" value={String(view.offer.checkouts)} />
          </>
        ) : null}
      </section>
      <p className="text-center text-xs text-muted">Somente leitura · válido até {expires}</p>
    </main>
  )
}
