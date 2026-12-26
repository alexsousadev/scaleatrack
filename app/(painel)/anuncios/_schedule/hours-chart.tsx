import { money, num, pct, ratio } from '../../../components/ui/ui'
import { hourSpan } from './constants'
import type { ScheduleCtx } from './use-schedule'

export default function HoursChart({ s }: { s: ScheduleCtx }) {
  const { currency, analysis, selectedShift, setSelectedShift, activeHour, setActiveHour, mode, selectedDef, inSelectedShift, focusedHour, maxPosProfit, maxNegProfit, maxRevenue, maxSpend, maxSales } = s
  return (
        <div className="space-y-2">
          <div className="overflow-x-auto">
            <div className="min-w-[36rem]">
              {/* Faixa dos turnos acima do grafico */}
              <div className="mb-1.5 grid grid-cols-4 gap-1 text-center text-[11px] text-muted">
                {analysis.dayparts.map((d) => (
                  <span
                    key={d.id}
                    className={`rounded py-0.5 transition-colors ${
                      selectedShift === d.id ? 'bg-brand/15 font-medium text-fg' : 'bg-ink/40'
                    }`}
                  >
                    {d.label} ({d.hoursLabel})
                  </span>
                ))}
              </div>

              {mode === 'profit' && (() => {
                const total = maxPosProfit + maxNegProfit || 1
                const topPct = maxPosProfit > 0 ? Math.max(18, Math.min(82, (maxPosProfit / total) * 100)) : 20
                return (
                  <ul className="flex h-56 gap-px sm:gap-1">
                    {analysis.hours.map((h) => {
                      const posH = h.profit > 0 ? `max(3px, ${(h.profit / (maxPosProfit || 1)) * 100}%)` : '0%'
                      const negH = h.profit < 0 ? `max(3px, ${(-h.profit / (maxNegProfit || 1)) * 100}%)` : '0%'
                      const dimmed = !inSelectedShift(h.hour)
                      const selected = activeHour === h.hour
                      const summary = `${hourSpan(h.hour)}: lucro ${money(h.profit, currency)}, ${num(h.sales)} ${h.sales === 1 ? 'venda' : 'vendas'}, receita ${money(h.revenue, currency)}, gasto ${money(h.spend, currency)}`
                      return (
                        <li key={h.hour} className={`flex flex-1 flex-col transition-opacity ${dimmed ? 'opacity-25' : ''}`}>
                          <button
                            type="button"
                            onMouseEnter={() => setActiveHour(h.hour)}
                            onFocus={() => setActiveHour(h.hour)}
                            onClick={() => setActiveHour(h.hour)}
                            title={summary}
                            aria-label={summary}
                            className={`flex h-full w-full flex-col rounded-sm px-px ${selected ? 'bg-panel-2/90' : 'hover:bg-panel-2/50'}`}
                          >
                            <span className="flex w-full flex-col justify-end border-b border-muted/50" style={{ height: `${topPct}%` }}>
                              {h.sales > 0 && <span className="mb-0.5 text-center text-[10px] font-semibold tabular-nums text-good">{h.sales}</span>}
                              <span className="block w-full rounded-t-sm bg-good" style={{ height: h.profit > 0 ? posH : 0 }} />
                            </span>
                            <span className="block w-full flex-1">
                              <span className="block w-full rounded-b-sm bg-bad" style={{ height: h.profit < 0 ? negH : 0 }} />
                            </span>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                )
              })()}

              {mode === 'compare' && (() => {
                const total = maxRevenue + maxSpend || 1
                const topPct = maxRevenue > 0 ? Math.max(18, Math.min(82, (maxRevenue / total) * 100)) : 20
                return (
                  <ul className="flex h-56 gap-px sm:gap-1">
                    {analysis.hours.map((h) => {
                      const dimmed = !inSelectedShift(h.hour)
                      const selected = activeHour === h.hour
                      const summary = `${hourSpan(h.hour)}: receita ${money(h.revenue, currency)}, gasto ${money(h.spend, currency)}, ${num(h.sales)} ${h.sales === 1 ? 'venda' : 'vendas'}`
                      return (
                        <li key={h.hour} className={`flex flex-1 flex-col transition-opacity ${dimmed ? 'opacity-25' : ''}`}>
                          <button
                            type="button"
                            onMouseEnter={() => setActiveHour(h.hour)}
                            onFocus={() => setActiveHour(h.hour)}
                            onClick={() => setActiveHour(h.hour)}
                            title={summary}
                            aria-label={summary}
                            className={`flex h-full w-full flex-col rounded-sm px-px ${selected ? 'bg-panel-2/90' : 'hover:bg-panel-2/50'}`}
                          >
                            <span className="flex w-full flex-col justify-end border-b border-muted/50" style={{ height: `${topPct}%` }}>
                              {h.sales > 0 && <span className="mb-0.5 text-center text-[10px] font-semibold tabular-nums text-good">{h.sales}</span>}
                              <span className="block w-full rounded-t-sm bg-good" style={{ height: h.revenue ? `max(3px, ${(h.revenue / (maxRevenue || 1)) * 100}%)` : 0 }} />
                            </span>
                            <span className="block w-full flex-1">
                              <span className="block w-full rounded-b-sm bg-warn" style={{ height: h.spend ? `max(3px, ${(h.spend / (maxSpend || 1)) * 100}%)` : 0 }} />
                            </span>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                )
              })()}

              {mode === 'sales' && (
                <ul className="flex h-52 items-end gap-px border-b border-line sm:gap-1">
                  {analysis.hours.map((h) => {
                    const dimmed = !inSelectedShift(h.hour)
                    const selected = activeHour === h.hour
                    const barTone = h.spend > 0 ? (h.profit >= 0 ? 'bg-good' : 'bg-warn') : 'bg-brand'
                    const summary = `${hourSpan(h.hour)}: ${num(h.sales)} ${h.sales === 1 ? 'venda' : 'vendas'}, receita ${money(h.revenue, currency)}`
                    return (
                      <li key={h.hour} className={`flex h-full flex-1 flex-col justify-end transition-opacity ${dimmed ? 'opacity-25' : ''}`}>
                        <button
                          type="button"
                          onMouseEnter={() => setActiveHour(h.hour)}
                          onFocus={() => setActiveHour(h.hour)}
                          onClick={() => setActiveHour(h.hour)}
                          title={summary}
                          aria-label={summary}
                          className={`flex h-full w-full flex-col justify-end rounded-sm px-px ${selected ? 'bg-panel-2/90' : 'hover:bg-panel-2/50'}`}
                        >
                          {h.sales > 0 && <span className="mb-0.5 text-center text-[10px] font-semibold tabular-nums text-fg">{h.sales}</span>}
                          <span
                            className={`block w-full rounded-t-sm ${barTone}`}
                            style={{ height: h.sales ? `max(4px, ${(h.sales / (maxSales || 1)) * 82}%)` : 0 }}
                          />
                        </button>
                      </li>
                    )
                  })}
                </ul>
              )}

              <div className="mt-1.5 flex gap-px text-[11px] tabular-nums text-muted sm:gap-1" aria-hidden="true">
                {analysis.hours.map((h) => (
                  <span key={h.hour} className={`flex-1 text-center ${inSelectedShift(h.hour) ? '' : 'opacity-30'}`}>
                    {h.hour % 2 === 0 ? `${String(h.hour).padStart(2, '0')}h` : ''}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-muted">
            {mode === 'profit' && (
              <>
                <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-good" />Lucro (até {money(maxPosProfit, currency)}/h)</span>
                <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-bad" />Prejuízo (até {money(-maxNegProfit, currency)}/h)</span>
                <span>Número acima = vendas aprovadas na hora</span>
              </>
            )}
            {mode === 'compare' && (
              <>
                <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-good" />Receita (até {money(maxRevenue, currency)}/h)</span>
                <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-warn" />Gasto (até {money(maxSpend, currency)}/h)</span>
              </>
            )}
            {mode === 'sales' && (
              <>
                <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-good" />Hora lucrativa</span>
                <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-warn" />Vendeu no prejuízo</span>
                <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-brand" />Sem gasto por hora</span>
              </>
            )}
            {selectedDef && (
              <button type="button" onClick={() => setSelectedShift(null)} className="ml-auto text-brand hover:underline">
                Mostrar todos os turnos
              </button>
            )}
          </div>

          {focusedHour && (
            <div className="rounded-lg border border-line bg-ink/40 px-3 py-2 text-xs text-muted">
              <b className="text-fg">{hourSpan(focusedHour.hour)}</b>
              {' · '}
              {num(focusedHour.sales)} {focusedHour.sales === 1 ? 'venda' : 'vendas'} ({pct(focusedHour.shareSales, 0)})
              {' · '}Receita {money(focusedHour.revenue, currency)}
              {' · '}Gasto {money(focusedHour.spend, currency)}
              {' · '}
              <span className={focusedHour.profit >= 0 ? 'text-good' : 'text-bad'}>Lucro {money(focusedHour.profit, currency)}</span>
              {focusedHour.roas != null && ` · ROAS ${ratio(focusedHour.roas)}x`}
              {focusedHour.refused > 0 && <span className="text-warn"> · {num(focusedHour.refused)} rec.</span>}
              {focusedHour.pending > 0 && <span className="text-warn"> · {num(focusedHour.pending)} pend.</span>}
            </div>
          )}
        </div>
  )
}
