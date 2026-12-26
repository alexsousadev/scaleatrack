'use client'

import { useEffect, useState } from 'react'
import { Loading, money, usePanel } from '../../components/ui/ui'

const METHODS: [string, string][] = [['*', 'Qualquer'], ['pix', 'Pix'], ['credit_card', 'Cartão'], ['boleto', 'Boleto'], ['paypal', 'PayPal']]
const methodName = (m: string) => METHODS.find(([k]) => k === m)?.[1] ?? m

/** Previsao de caixa: repasses esperados nos proximos dias contra a fatura da Meta e o gasto projetado. */
export default function Cashflow({ bill, prepaid, currency }: { bill: number; prepaid: number; currency: string }) {
  const { dashboardId } = usePanel()
  const [data, setData] = useState<any>(null)
  const [error, setError] = useState('')
  const [platform, setPlatform] = useState('')
  const [method, setMethod] = useState('*')
  const [days, setDays] = useState('')

  const load = () => fetch(`/api/cashflow?dashboardId=${encodeURIComponent(dashboardId)}`).then(async (r) => {
    const j = await r.json()
    if (!r.ok) throw new Error(j.error)
    setData(j); setError('')
  }).catch((e) => setError(e?.message || 'Não foi possível carregar a previsão de caixa.'))
  useEffect(() => { if (dashboardId) load() }, [dashboardId]) // eslint-disable-line react-hooks/exhaustive-deps

  async function send(verb: 'PUT' | 'DELETE', body: Record<string, unknown>) {
    const res = await fetch('/api/cashflow', { method: verb, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dashboardId, ...body }) }).catch(() => null)
    if (!res?.ok) return setError('Não foi possível salvar. Tente novamente.')
    setError(''); load()
  }

  if (!data) return error ? <p role="alert" className="text-sm text-bad">{error}</p> : <Loading rows={2} />
  const platforms: string[] = [...new Set<string>([...data.platforms, ...data.terms.map((t: any) => t.platform)])]
  const chosen = platform || platforms[0] || ''

  return (
    <div className="space-y-4 border-t border-line pt-5">
      <h3 className="text-sm font-medium">Previsão de caixa</h3>
      <div className="grid gap-3 sm:grid-cols-3">
        {data.horizons.map((h: number, i: number) => {
          const out = bill + data.dailySpend * h
          const balance = data.released[i] + prepaid - out
          return (
            <div key={h} className="rounded-lg border border-line p-4 text-sm">
              <p className="text-muted">Próximos {h} dias</p>
              <p className="mt-1 text-lg font-semibold tabular-nums">{money(data.released[i], currency)} <span className="text-xs font-normal text-muted">a liberar</span></p>
              <p className="mt-1 text-xs text-muted">Fatura atual {money(bill, currency)} + gasto projetado {money(data.dailySpend * h, currency)}</p>
              <p className={`mt-1 font-semibold tabular-nums ${balance >= 0 ? 'text-good' : 'text-bad'}`}>{balance >= 0 ? 'Sobra' : 'Falta'} {money(Math.abs(balance), currency)}</p>
            </div>
          )
        })}
      </div>
      <p className="text-xs text-muted">Considera vendas aprovadas e não reembolsadas. Gasto projetado: média dos últimos 7 dias ({money(data.dailySpend, currency)} por dia). Saldo pré-pago disponível entra como caixa.</p>

      <details className="text-sm">
        <summary className="cursor-pointer text-muted hover:text-fg">Prazos de repasse das plataformas</summary>
        <ul className="mt-3 space-y-1.5">
          {data.terms.map((t: any) => (
            <li key={`${t.platform}|${t.method}`} className="flex items-center gap-3"><span className="min-w-0 flex-1 truncate">{t.platform} · {methodName(t.method)}</span><span className="tabular-nums">{t.days} dias</span><button type="button" className="text-xs text-bad hover:underline" onClick={() => send('DELETE', { platform: t.platform, method: t.method })}>Remover</button></li>
          ))}
          {!data.terms.length && <li className="text-muted">Usando o padrão: Pix {data.defaults.pix} dias, boleto {data.defaults.boleto}, cartão {data.defaults.credit_card}.</li>}
        </ul>
        <form className="mt-3 flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (chosen && days) send('PUT', { platform: chosen, method, days: Number(days) }) }}>
          <select aria-label="Plataforma" value={chosen} onChange={(e) => setPlatform(e.target.value)} className="field">{platforms.map((p) => <option key={p} value={p}>{p}</option>)}</select>
          <select aria-label="Meio de pagamento" value={method} onChange={(e) => setMethod(e.target.value)} className="field">{METHODS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
          <input aria-label="Dias para receber" inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, ''))} placeholder="Dias" className="field w-20" />
          <button className="btn btn-primary" disabled={!chosen || !days}>Salvar prazo</button>
        </form>
      </details>
      {error && <p role="alert" className="text-xs text-bad">{error}</p>}
    </div>
  )
}
