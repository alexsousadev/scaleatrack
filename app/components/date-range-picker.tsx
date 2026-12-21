'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  applyCalendarClick,
  formatMonthTitle,
  formatRangeLabel,
  monthGrid,
  presetRanges,
  previewRange,
  shiftMonth,
} from '@/lib/date-range'
import Icon from './icons'

const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']

function monthOf(iso: string) {
  const [year, month] = iso.split('-').map(Number)
  return { year, month }
}

export default function DateRangePicker({
  from,
  to,
  today,
  onChange,
}: {
  from: string
  to: string
  today: string
  onChange: (from: string, to: string) => void
}) {
  const rootRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [view, setView] = useState(() => monthOf(to || today))
  const [draftStart, setDraftStart] = useState<string | null>(null)
  const [hoverIso, setHoverIso] = useState<string | null>(null)

  const ranges = useMemo(() => presetRanges(today), [today])
  const activePreset = ranges.find((r) => r.from === from && r.to === to)
  const cells = useMemo(() => monthGrid(view.year, view.month), [view.year, view.month])
  const [rangeStart, rangeEnd] = previewRange(from, to, draftStart, hoverIso)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) {
        setOpen(false)
        setDraftStart(null)
        setHoverIso(null)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        setDraftStart(null)
        setHoverIso(null)
      }
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  function toggleCalendar() {
    if (open) {
      setOpen(false)
      setDraftStart(null)
      setHoverIso(null)
      return
    }
    setView(monthOf(to || from || today))
    setDraftStart(null)
    setHoverIso(null)
    setOpen(true)
  }

  function handleDayClick(iso: string, inMonth: boolean) {
    const next = applyCalendarClick(draftStart, iso)
    if (next.committed) {
      onChange(next.committed[0], next.committed[1])
      setDraftStart(null)
      setHoverIso(null)
      setOpen(false)
      return
    }
    setDraftStart(next.draftStart)
    setHoverIso(iso)
    if (!inMonth) setView(monthOf(iso))
  }

  return (
    <div ref={rootRef} className="relative flex min-w-0 max-w-full flex-wrap items-center gap-2">
      <div className="flex max-w-full overflow-x-auto rounded-lg border border-line bg-ink p-0.5 [scrollbar-width:none]" role="group" aria-label="Período">
        {ranges.map((r) => (
          <button
            key={r.label}
            type="button"
            aria-pressed={!open && activePreset?.label === r.label}
            className="chip px-2 sm:px-3"
            onClick={() => {
              setOpen(false)
              setDraftStart(null)
              setHoverIso(null)
              onChange(r.from, r.to)
            }}
          >
            {r.label.endsWith(' dias')
              ? <>{r.label.slice(0, -5)}<span className="sm:hidden">d</span><span className="hidden sm:inline">&nbsp;dias</span></>
              : r.label}
          </button>
        ))}
        <button
          type="button"
          aria-pressed={open || !activePreset}
          aria-expanded={open}
          aria-haspopup="dialog"
          className="chip gap-1.5 px-2.5 sm:px-3"
          onClick={toggleCalendar}
        >
          <Icon name="calendar" className="h-3.5 w-3.5" />
          <span>{!activePreset ? formatRangeLabel(from, to, today) : 'Personalizado'}</span>
        </button>
      </div>

      {open && (
        <div
          role="dialog"
          aria-label="Selecionar período no calendário"
          className="absolute left-0 top-full z-40 mt-2 w-[min(19.5rem,calc(100vw-2rem))] rounded-xl border border-line bg-panel p-3 shadow-2xl"
        >
          <div className="mb-3 flex items-center justify-between gap-2">
            <button
              type="button"
              aria-label="Mês anterior"
              onClick={() => setView((v) => shiftMonth(v.year, v.month, -1))}
              className="btn h-8 w-8 px-0"
            >
              <Icon name="chevron" className="h-4 w-4 rotate-90" />
            </button>
            <div className="text-sm font-semibold text-fg">{formatMonthTitle(view.year, view.month)}</div>
            <button
              type="button"
              aria-label="Próximo mês"
              onClick={() => setView((v) => shiftMonth(v.year, v.month, 1))}
              className="btn h-8 w-8 px-0"
            >
              <Icon name="chevron" className="h-4 w-4 -rotate-90" />
            </button>
          </div>

          <div className="mb-1 grid grid-cols-7 text-center text-[11px] font-medium text-muted">
            {WEEKDAYS.map((w) => <div key={w} className="py-1">{w}</div>)}
          </div>

          <div className="grid grid-cols-7 gap-y-1">
            {cells.map((cell) => {
              const isStart = cell.iso === rangeStart
              const isEnd = cell.iso === rangeEnd
              const isSingle = isStart && isEnd
              const inRange = cell.iso > rangeStart && cell.iso < rangeEnd
              const isToday = cell.iso === today
              const isFuture = cell.iso > today

              let cls = 'h-9 w-full text-xs tabular-nums transition-colors '
              if (isStart || isEnd) {
                cls += 'bg-accent font-semibold text-white '
                cls += isSingle ? 'rounded-md' : isStart ? 'rounded-l-md rounded-r-none' : 'rounded-r-md rounded-l-none'
              } else if (inRange) {
                cls += 'rounded-none bg-accent/20 text-fg hover:bg-accent/35'
              } else {
                cls += 'rounded-md hover:bg-panel-2 '
                cls += cell.inMonth ? 'text-fg' : 'text-muted/40'
                if (isFuture && cell.inMonth) cls += ' opacity-55'
              }
              if (isToday && !isStart && !isEnd) cls += ' ring-1 ring-inset ring-brand/60'

              return (
                <button
                  key={cell.iso}
                  type="button"
                  aria-label={formatRangeLabel(cell.iso, cell.iso, today)}
                  aria-pressed={isStart || isEnd}
                  onMouseEnter={() => { if (draftStart) setHoverIso(cell.iso) }}
                  onMouseLeave={() => { if (draftStart) setHoverIso(null) }}
                  onClick={() => handleDayClick(cell.iso, cell.inMonth)}
                  className={cls}
                >
                  {cell.day}
                </button>
              )
            })}
          </div>

          <div className="mt-3 flex items-center justify-between gap-2 border-t border-line pt-2.5 text-xs">
            {draftStart ? (
              <>
                <span className="min-w-0 truncate text-muted">
                  Início: <b className="text-fg">{formatRangeLabel(draftStart, draftStart, today)}</b> · clique no fim
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onChange(draftStart, draftStart)
                    setDraftStart(null)
                    setHoverIso(null)
                    setOpen(false)
                  }}
                  className="shrink-0 font-medium text-brand hover:underline"
                >
                  Só esse dia
                </button>
              </>
            ) : (
              <>
                <span className="text-muted">Selecione o início e o fim</span>
                <span className="shrink-0 font-medium tabular-nums text-fg">{formatRangeLabel(from, to, today)}</span>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
