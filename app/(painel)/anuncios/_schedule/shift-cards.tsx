import { money, num, pct, ratio } from '../../../components/ui/ui'
import { VERDICT_META } from './constants'
import type { ScheduleCtx } from './use-schedule'

export default function ShiftCards({ s }: { s: ScheduleCtx }) {
  const { currency, analysis, selectedShift, setSelectedShift } = s
  return (
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {analysis.dayparts.map((d) => {
          const meta = VERDICT_META[d.verdict]
          const isSelected = selectedShift === d.id
          return (
            <button
              key={d.id}
              type="button"
              aria-pressed={isSelected}
              onClick={() => setSelectedShift((cur) => (cur === d.id ? null : d.id))}
              className={`min-w-0 rounded-lg border p-3 text-left text-sm transition-colors ${
                isSelected ? 'border-brand bg-brand/10' : 'border-line bg-ink/30 hover:bg-panel-2/60'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="min-w-0">
                  <span className="block font-medium">{d.label}</span>
                  <span className="block text-xs text-muted">{d.hoursLabel}</span>
                </span>
                <span className={`inline-flex shrink-0 items-center rounded px-1.5 py-0.5 text-[11px] font-medium ${meta.badge}`}>
                  {meta.label}
                </span>
              </div>
              <div className="mt-2.5 flex items-baseline justify-between gap-2">
                <span className="font-semibold tabular-nums">
                  {num(d.sales)} {d.sales === 1 ? 'venda' : 'vendas'}
                </span>
                <span className="text-xs tabular-nums text-muted">{pct(d.shareSales, 0)}</span>
              </div>
              <div className={`mt-0.5 text-sm font-semibold tabular-nums ${d.spend > 0 ? (d.profit >= 0 ? 'text-good' : 'text-bad') : d.revenue > 0 ? 'text-good' : 'text-muted'}`}>
                {d.spend > 0 ? money(d.profit, currency) : money(d.revenue, currency)}
                <span className="ml-1 text-[11px] font-normal text-muted">{d.spend > 0 ? 'lucro' : 'receita'}</span>
              </div>
              <div className="mt-1 truncate text-xs tabular-nums text-muted">
                {d.spend > 0 ? `Gasto ${money(d.spend, currency)} · ROAS ${ratio(d.roas)}x` : d.sales > 0 ? 'Sem gasto por hora' : 'Sem gasto'}
                {d.refused > 0 && <span className="text-warn"> · {num(d.refused)} rec.</span>}
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-ink" aria-hidden="true">
                <div className={`h-full rounded-full ${meta.bar}`} style={{ width: `${Math.min(100, d.shareSales * 100)}%` }} />
              </div>
            </button>
          )
        })}
      </div>
  )
}
