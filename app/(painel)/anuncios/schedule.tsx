'use client'

import { buildHourlySchedule, type DaypartId, type DaypartVerdict, type HourBucket } from '@/lib/hourly-schedule'
import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { cachedJson } from '../../components/cached-json'
import { money, num, pct, ratio, useQuery } from '../../components/ui'

type ViewMode = 'profit' | 'compare' | 'sales' | 'heatmap'

const MODES: [ViewMode, string][] = [
  ['profit', 'Lucro por hora'],
  ['compare', 'Receita × Gasto'],
  ['sales', 'Vendas por hora'],
  ['heatmap', 'Semana × Hora'],
]

const VERDICT_META: Record<DaypartVerdict, { label: string; badge: string; bar: string }> = {
  keep: { label: 'Manter', badge: 'bg-good/15 text-good', bar: 'bg-good' },
  pause: { label: 'Avaliar pausar', badge: 'bg-bad/15 text-bad', bar: 'bg-bad' },
  watch: { label: 'Observar', badge: 'bg-warn/15 text-warn', bar: 'bg-warn' },
  idle: { label: 'Sem dados', badge: 'bg-panel-2 text-muted', bar: 'bg-line' },
}

const WEEKDAYS = [['Seg', 1], ['Ter', 2], ['Qua', 3], ['Qui', 4], ['Sex', 5], ['Sáb', 6], ['Dom', 0]] as const

const padHour = (h: number) => `${String(h).padStart(2, '0')}h`
const hourSpan = (h: number) => `${padHour(h)}–${padHour((h + 1) % 24)}`

export default function OfferSchedule({ data, offer }: { data: any; offer: string }) {
  const query = useQuery()
  const currency = data.currency || 'BRL'
  const analysis = useMemo(() => buildHourlySchedule(data.hours || []), [data.hours])
  const [userMode, setUserMode] = useState<ViewMode | null>(null)
  const [selectedShift, setSelectedShift] = useState<DaypartId | null>(null)
  const [activeHour, setActiveHour] = useState<number | null>(null)

  const mode: ViewMode = userMode ?? (analysis.totalSpend > 0 ? 'profit' : 'sales')
  const missing = Number(data.summary?.spend || 0) - Number(data.hourlySpend || 0)

  const [heatCells, setHeatCells] = useState<{ key: string; cells: any[] } | null>(null)
  const [heatError, setHeatError] = useState('')
  const [activeCell, setActiveCell] = useState<{ name: string; dow: number; hour: number; cell?: any } | null>(null)
  const heatKey = `${query}|${offer}`

  useEffect(() => {
    if (mode !== 'heatmap' || !query) return
    let active = true
    const url = `/api/metrics/heatmap?${query}${offer ? `&offer=${encodeURIComponent(offer)}` : ''}`
    cachedJson(url, (j: any) => {
      if (!active) return
      setHeatCells({ key: heatKey, cells: j.cells || [] })
      setHeatError('')
    }).catch((e) => {
      if (active) setHeatError(e?.message || 'Não foi possível carregar o mapa semanal.')
    })
    return () => { active = false }
  }, [mode, query, offer, heatKey])

  const selectedDef = selectedShift ? analysis.dayparts.find((d) => d.id === selectedShift) ?? null : null
  const inSelectedShift = (h: number) => !selectedDef || (h >= selectedDef.startHour && h <= selectedDef.endHour)
  const focusedHour: HourBucket | null = activeHour != null ? analysis.hours[activeHour] ?? null : analysis.peakHours[0] ?? null

  const maxPosProfit = Math.max(0, ...analysis.hours.map((h) => Math.max(0, h.profit)))
  const maxNegProfit = Math.max(0, ...analysis.hours.map((h) => Math.max(0, -h.profit)))
  const maxRevenue = Math.max(0, ...analysis.hours.map((h) => h.revenue))
  const maxSpend = Math.max(0, ...analysis.hours.map((h) => h.spend))
  const maxSales = Math.max(0, ...analysis.hours.map((h) => h.sales))
  const hasAnyActivity = analysis.totalSales > 0 || analysis.totalRevenue > 0 || analysis.totalSpend > 0

  const heatMap = useMemo(
    () => new Map((heatCells?.key === heatKey ? heatCells.cells : []).map((c: any) => [`${c.dow}:${c.hour}`, c])),
    [heatCells, heatKey],
  )
  const heatMax = useMemo(
    () => Math.max(1, ...(heatCells?.key === heatKey ? heatCells.cells : []).map((c: any) => Math.abs(Number(c.profit || 0)))),
    [heatCells, heatKey],
  )

  return (
    <section className="card min-w-0 space-y-4 p-4 md:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold">Horários que vendem</h3>
            <span className="tag max-w-full truncate rounded-full bg-panel-2 text-muted" title={offer || 'Todas as ofertas'}>
              {offer || 'Todas as ofertas'}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-muted">Veja em quais turnos e horas compensa manter rodando ou pausar.</p>
        </div>
        <div className="segmented flex-wrap" role="tablist" aria-label="Visualização por horário">
          {MODES.map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={mode === id} onClick={() => setUserMode(id)} className="segment">
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* 4 cards de turno */}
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

      {/* Grafico 24h ou mapa semanal */}
      {mode === 'heatmap' ? (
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
      ) : !hasAnyActivity ? (
        <p className="grid h-44 place-items-center text-sm text-muted">Nenhuma venda ou gasto por hora no período.</p>
      ) : (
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
      )}

      {/* Leitura acionavel */}
      {(analysis.bestDaypart || analysis.worstDaypart) && (
        <div className="space-y-2 border-t border-line pt-3 text-sm">
          {analysis.bestDaypart && (
            <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <span className="inline-flex shrink-0 items-center rounded bg-good/15 px-1.5 py-0.5 text-xs font-medium text-good">Onde vende mais</span>
              <span>
                <b>{analysis.bestDaypart.label} ({analysis.bestDaypart.hoursLabel})</b> — {num(analysis.bestDaypart.sales)}{' '}
                {analysis.bestDaypart.sales === 1 ? 'venda' : 'vendas'} ({pct(analysis.bestDaypart.shareSales, 0)}), receita{' '}
                {money(analysis.bestDaypart.revenue, currency)}
                {analysis.bestDaypart.spend > 0 && `, lucro ${money(analysis.bestDaypart.profit, currency)}, ROAS ${ratio(analysis.bestDaypart.roas)}x`}.
                {analysis.peakHours.length > 0 && (
                  <> Picos: {analysis.peakHours.map((h) => `${padHour(h.hour)} (${h.sales})`).join(', ')}.</>
                )}
              </span>
            </p>
          )}
          {analysis.worstDaypart && (
            <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <span className="inline-flex shrink-0 items-center rounded bg-bad/15 px-1.5 py-0.5 text-xs font-medium text-bad">Onde dá prejuízo</span>
              <span>
                <b>{analysis.worstDaypart.label} ({analysis.worstDaypart.hoursLabel})</b> — {num(analysis.worstDaypart.sales)}{' '}
                {analysis.worstDaypart.sales === 1 ? 'venda' : 'vendas'}, gasto {money(analysis.worstDaypart.spend, currency)}, prejuízo{' '}
                <b className="text-bad">{money(analysis.worstDaypart.profit, currency)}</b>.
                {analysis.pauseRanges.length > 0 && <> Sem venda queimando verba em: {analysis.pauseRanges.join(', ')}.</>}{' '}
                <Link href="/regras" className="text-brand underline underline-offset-2">Criar regra por horário</Link>
              </span>
            </p>
          )}
        </div>
      )}

      {missing > 100 && (
        <p className="text-xs text-muted">
          {money(missing, currency)} do gasto ainda não tem a quebra por hora (a Meta envia gasto por hora só para os últimos 3 dias). As vendas por hora consideram todo o período selecionado — use 7 ou 15 dias para enxergar o padrão com mais segurança.
        </p>
      )}
    </section>
  )
}
