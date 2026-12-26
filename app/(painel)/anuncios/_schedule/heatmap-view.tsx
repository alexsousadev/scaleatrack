import { money, num } from '../../../components/ui/ui'
import { WEEKDAYS, padHour, hourSpan } from './constants'
import type { ScheduleCtx } from './use-schedule'

export default function HeatmapView({ s }: { s: ScheduleCtx }) {
  const { currency, heatCells, heatError, activeCell, setActiveCell, heatKey, inSelectedShift, heatMap, heatMax } = s
  return (
        <div className="space-y-2">
          {heatError ? (
            <p role="alert" className="text-sm text-bad">{heatError}</p>
          ) : heatCells?.key !== heatKey ? (
            <p className="py-8 text-center text-sm text-muted">Carregando mapa semanal...</p>
          ) : heatCells.cells.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted">Nenhuma venda ou gasto por hora no período para esta oferta.</p>
          ) : (
            <div className="overflow-x-auto">
              <div className="grid min-w-[44rem] gap-0.5 text-[10px] text-muted" style={{ gridTemplateColumns: 'auto repeat(24, minmax(0, 1fr))' }}>
                <span />
                {Array.from({ length: 24 }, (_, h) => (
                  <span key={h} className={`text-center tabular-nums ${inSelectedShift(h) ? '' : 'opacity-35'}`}>{h}</span>
                ))}
                {WEEKDAYS.map(([name, dow]) => (
                  <div key={name} className="contents">
                    <span className="pr-2 text-right text-xs leading-7">{name}</span>
                    {Array.from({ length: 24 }, (_, h) => {
                      const c = heatMap.get(`${dow}:${h}`)
                      const a = c ? Math.max(0.14, Math.min(1, Math.abs(Number(c.profit || 0)) / heatMax)) : 0
                      const bg = c && Number(c.profit || 0) !== 0
                        ? `color-mix(in srgb, var(${Number(c.profit) > 0 ? '--good' : '--bad'}) ${Math.round(a * 100)}%, transparent)`
                        : undefined
                      const text = c
                        ? `${name} ${padHour(h)}: lucro ${money(c.profit, currency)} · ${num(c.sales)} ${Number(c.sales) === 1 ? 'venda' : 'vendas'} · receita ${money(c.revenue, currency)} · gasto ${money(c.spend, currency)}`
                        : `${name} ${padHour(h)}: sem dados`
                      return (
                        <button
                          key={h}
                          type="button"
                          onMouseEnter={() => setActiveCell({ name, dow, hour: h, cell: c })}
                          onFocus={() => setActiveCell({ name, dow, hour: h, cell: c })}
                          onClick={() => setActiveCell({ name, dow, hour: h, cell: c })}
                          title={text}
                          aria-label={text}
                          className={`h-7 rounded-sm bg-ink transition-opacity ${inSelectedShift(h) ? '' : 'opacity-30'}`}
                          style={bg ? { background: bg } : undefined}
                        />
                      )
                    })}
                  </div>
                ))}
              </div>
            </div>
          )}
          {activeCell && (
            <div className="rounded-lg border border-line bg-ink/40 px-3 py-2 text-xs text-muted">
              <b className="text-fg">{activeCell.name} {hourSpan(activeCell.hour)}</b>
              {activeCell.cell ? (
                <>
                  {' · '}
                  <span className={Number(activeCell.cell.profit) >= 0 ? 'text-good' : 'text-bad'}>
                    Lucro {money(activeCell.cell.profit, currency)}
                  </span>
                  {' · '}
                  {num(activeCell.cell.sales)} {Number(activeCell.cell.sales) === 1 ? 'venda' : 'vendas'}
                  {' · '}Receita {money(activeCell.cell.revenue, currency)}
                  {' · '}Gasto {money(activeCell.cell.spend, currency)}
                </>
              ) : ' · Sem vendas ou gasto neste horário.'}
            </div>
          )}
        </div>
  )
}
