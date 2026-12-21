export const DATE_PRESETS: readonly [label: string, daysAgo: number, length: number][] = [
  ['Hoje', 0, 1],
  ['Ontem', 1, 1],
  ['3 dias', 0, 3],
  ['7 dias', 0, 7],
  ['15 dias', 0, 15],
  ['30 dias', 0, 30],
]

const MONTH_NAMES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
]

const MONTH_SHORT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

const parseIso = (iso: string): [number, number, number] => {
  const [y, m, d] = iso.split('-').map(Number)
  return [y, m, d]
}

const fmtIso = (date: Date) => date.toISOString().slice(0, 10)

/** Soma ou subtrai dias em UTC puro, evitando deslocamento de fuso/horario de verao. */
export function shiftIsoDay(iso: string, deltaDays: number): string {
  const [y, m, d] = parseIso(iso)
  return fmtIso(new Date(Date.UTC(y, m - 1, d + deltaDays)))
}

export function presetRanges(todayIso: string): { label: string; from: string; to: string }[] {
  return DATE_PRESETS.map(([label, ago, length]) => ({
    label,
    from: shiftIsoDay(todayIso, -(ago + length - 1)),
    to: shiftIsoDay(todayIso, -ago),
  }))
}

export function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const total = year * 12 + (month - 1) + delta
  return { year: Math.floor(total / 12), month: ((total % 12) + 12) % 12 + 1 }
}

export type CalendarCell = { iso: string; day: number; inMonth: boolean }

/** Grade completa de semanas (Dom..Sab) para um mes 1..12. */
export function monthGrid(year: number, month: number): CalendarCell[] {
  const firstDow = new Date(Date.UTC(year, month - 1, 1)).getUTCDay()
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const totalCells = Math.ceil((firstDow + daysInMonth) / 7) * 7
  const cells: CalendarCell[] = []
  for (let i = 0; i < totalCells; i++) {
    const dt = new Date(Date.UTC(year, month - 1, 1 + (i - firstDow)))
    cells.push({
      iso: fmtIso(dt),
      day: dt.getUTCDate(),
      inMonth: dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1,
    })
  }
  return cells
}

/**
 * Selecao por dois cliques: 1o clique marca inicio, 2o confirma o intervalo
 * (invertendo automaticamente se a segunda data for anterior).
 */
export function applyCalendarClick(
  draftStart: string | null,
  clickedIso: string,
): { draftStart: string | null; committed: [string, string] | null } {
  if (draftStart === null) return { draftStart: clickedIso, committed: null }
  const ordered: [string, string] = clickedIso < draftStart ? [clickedIso, draftStart] : [draftStart, clickedIso]
  return { draftStart: null, committed: ordered }
}

/** Intervalo destacado na grade enquanto o usuario escolhe a segunda data. */
export function previewRange(
  activeFrom: string,
  activeTo: string,
  draftStart: string | null,
  hoverIso: string | null,
): [string, string] {
  if (draftStart === null) return [activeFrom, activeTo]
  if (!hoverIso) return [draftStart, draftStart]
  return hoverIso < draftStart ? [hoverIso, draftStart] : [draftStart, hoverIso]
}

export function formatMonthTitle(year: number, month: number): string {
  return `${MONTH_NAMES[month - 1]} ${year}`
}

export function formatRangeLabel(from: string, to: string, todayIso?: string): string {
  const refYear = todayIso ? parseIso(todayIso)[0] : parseIso(to)[0]
  const [fy, fm, fd] = parseIso(from)
  const [ty, tm, td] = parseIso(to)
  const pad = (n: number) => String(n).padStart(2, '0')
  const yr = (y: number) => (y !== refYear ? ` ${String(y).slice(-2)}` : '')
  if (from === to) return `${pad(fd)} ${MONTH_SHORT[fm - 1]}${yr(fy)}`
  if (fy === ty && fm === tm) return `${pad(fd)} – ${pad(td)} ${MONTH_SHORT[tm - 1]}${yr(ty)}`
  if (fy === ty) return `${pad(fd)} ${MONTH_SHORT[fm - 1]} – ${pad(td)} ${MONTH_SHORT[tm - 1]}${yr(ty)}`
  return `${pad(fd)} ${MONTH_SHORT[fm - 1]}${yr(fy)} – ${pad(td)} ${MONTH_SHORT[tm - 1]}${yr(ty)}`
}
