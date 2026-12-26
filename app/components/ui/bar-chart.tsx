'use client'

import { money } from './ui'

/** Barras em HTML puro: para series simples dispensa uma biblioteca de graficos inteira. */
export default function BarChart({ title, rows, xKey, currency, formatLabel = String }: {
  title: string; rows: any[]; xKey: string; currency: string; formatLabel?: (v: any) => string
}) {
  const max = Math.max(0, ...rows.map((r) => Number(r.revenue) || 0))
  const total = rows.reduce((s, r) => s + (Number(r.revenue) || 0), 0)
  const every = Math.max(1, Math.ceil(rows.length / 8))
  const compact = (cents: number) =>
    (cents / 100).toLocaleString('pt-BR', { notation: 'compact', maximumFractionDigits: 1 })

  return (
    <section className="card p-4 md:p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        <span className="text-sm tabular-nums text-muted">{money(total, currency)}</span>
      </div>
      {max === 0 ? (
        <p className="grid h-52 place-items-center text-sm text-muted">Nenhum faturamento nesse período.</p>
      ) : (
        <div className="mt-5 flex gap-3">
          <div className="flex h-44 flex-col justify-between text-right text-xs tabular-nums text-muted" aria-hidden="true">
            <span className="-translate-y-1/2">{compact(max)}</span><span>{compact(max / 2)}</span><span className="translate-y-1/2">0</span>
          </div>
          <div className="min-w-0 flex-1">
            <ul className="relative flex h-44 items-end gap-px border-b border-line sm:gap-1">
              <li className="pointer-events-none absolute inset-x-0 top-0 border-t border-line/60" aria-hidden="true" />
              <li className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-line/60" aria-hidden="true" />
              {rows.map((r, i) => {
                const value = Number(r.revenue) || 0
                const side = i < rows.length / 3 ? 'left-0' : i > (rows.length * 2) / 3 ? 'right-0' : 'left-1/2 -translate-x-1/2'
                return (
                  <li key={r[xKey]} className="group relative flex h-full flex-1 items-end justify-center">
                    <span className="block w-full max-w-10 rounded-t-sm bg-brand/80 transition-colors group-hover:bg-brand"
                          style={{ height: value ? `max(2px, ${(value / max) * 100}%)` : 0 }} />
                    <span className={`pointer-events-none absolute bottom-full z-10 mb-1 hidden whitespace-nowrap rounded-md border border-line bg-panel-2 px-2 py-1 text-xs group-hover:block ${side}`} aria-hidden="true">
                      {formatLabel(r[xKey])}: <b>{money(value, currency)}</b>
                    </span>
                    <span className="sr-only">{formatLabel(r[xKey])}: {money(value, currency)}</span>
                  </li>
                )
              })}
            </ul>
            <div className="mt-2 flex gap-px text-xs text-muted sm:gap-1" aria-hidden="true">
              {rows.map((r, i) => (
                <span key={r[xKey]} className="relative h-4 flex-1">
                  {i % every === 0 && <span className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap">{formatLabel(r[xKey])}</span>}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
