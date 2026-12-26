/** Datas do ano que costumam virar oferta low ticket. Datas moveis (Pascoa, Carnaval, Dia das Maes...) sao calculadas por ano. */

export type CalendarKind = 'data' | 'sazonal' | 'tendencia' | 'custom'
export type CalendarItem = {
  id: string
  title: string
  date: string // AAAA-MM-DD (dia do evento ou inicio da janela)
  endDate?: string | null
  /** Dias antes para comecar a preparar pagina, material e criativos. */
  lead: number
  kind: CalendarKind
  ideas?: string[]
  note?: string | null
}

const pad = (n: number) => String(n).padStart(2, '0')
export const ymd = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
const day = (y: number, m: number, d: number) => ymd(new Date(Date.UTC(y, m - 1, d)))
const addDays = (iso: string, n: number) => ymd(new Date(Date.parse(`${iso}T00:00:00Z`) + n * 864e5))

/** Domingo de Pascoa (algoritmo de Meeus/Jones/Butcher). */
export function easter(y: number) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31), dd = ((h + l - 7 * m + 114) % 31) + 1
  return day(y, month, dd)
}

/** n-esimo dia da semana (0 = domingo) do mes; n = -1 e o ultimo. */
export function nthWeekday(y: number, m: number, weekday: number, n: number) {
  if (n > 0) {
    const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay()
    return day(y, m, 1 + ((weekday - first + 7) % 7) + (n - 1) * 7)
  }
  const lastDay = new Date(Date.UTC(y, m, 0))
  return day(y, m, lastDay.getUTCDate() - ((lastDay.getUTCDay() - weekday + 7) % 7))
}

export function builtinDates(y: number): CalendarItem[] {
  const pascoa = easter(y)
  const carnaval = addDays(pascoa, -47)
  const items: CalendarItem[] = [
    { id: 'volta-aulas', title: 'Volta às aulas', date: day(y, 1, 20), endDate: day(y, 2, 28), lead: 30, kind: 'sazonal',
      ideas: ['Atividades para imprimir', 'Rotina escolar e planner do aluno', 'Etiquetas escolares', 'Kits para professoras (Brasil e América Latina)'] },
    { id: 'carnaval', title: 'Carnaval', date: carnaval, lead: 25, kind: 'data',
      ideas: ['Fantasias de última hora', 'Maquiagem de carnaval', 'Marchinhas e playlists'] },
    { id: 'mulher', title: 'Dia da Mulher', date: day(y, 3, 8), lead: 15, kind: 'data', ideas: ['Mensagens e cartões', 'Autocuidado'] },
    { id: 'imposto', title: 'Imposto de Renda', date: day(y, 3, 15), endDate: day(y, 5, 31), lead: 15, kind: 'sazonal',
      ideas: ['Guia: como declarar sem contador', 'Checklist de documentos'] },
    { id: 'consumidor', title: 'Dia do Consumidor', date: day(y, 3, 15), lead: 10, kind: 'data', ideas: ['Oferta relâmpago com desconto'] },
    { id: 'pascoa', title: 'Páscoa', date: pascoa, lead: 30, kind: 'data', ideas: ['Ovos de colher para vender', 'Receitas de chocolate', 'Atividades infantis'] },
    { id: 'maes', title: 'Dia das Mães', date: nthWeekday(y, 5, 0, 2), lead: 25, kind: 'data', ideas: ['Mensagens e cartões', 'Presentes artesanais', 'Doces para vender'] },
    { id: 'namorados', title: 'Dia dos Namorados', date: day(y, 6, 12), lead: 20, kind: 'data', ideas: ['Cartas e surpresas', 'Cesta/caixa romântica para vender'] },
    { id: 'juninas', title: 'Festas Juninas', date: day(y, 6, 1), endDate: day(y, 7, 15), lead: 25, kind: 'sazonal', ideas: ['Receitas juninas para vender', 'Decoração e brincadeiras'] },
    { id: 'ferias-julho', title: 'Férias de julho', date: day(y, 7, 1), endDate: day(y, 7, 31), lead: 15, kind: 'sazonal', ideas: ['Atividades para crianças em casa'] },
    { id: 'pais', title: 'Dia dos Pais', date: nthWeekday(y, 8, 0, 2), lead: 20, kind: 'data', ideas: ['Mensagens e cartões', 'Churrasco e receitas'] },
    { id: 'professores', title: 'Dia dos Professores', date: day(y, 10, 15), lead: 15, kind: 'data', ideas: ['Lembrancinhas', 'Mensagens'] },
    { id: 'criancas', title: 'Dia das Crianças', date: day(y, 10, 12), lead: 20, kind: 'data', ideas: ['Atividades e brincadeiras', 'Festa em casa'] },
    { id: 'halloween', title: 'Halloween', date: day(y, 10, 31), lead: 15, kind: 'data', ideas: ['Fantasias e decoração', 'Doces temáticos'] },
    { id: 'black-friday', title: 'Black Friday', date: addDays(nthWeekday(y, 11, 4, 4), 1), lead: 20, kind: 'data', ideas: ['Pacote/kit com desconto', 'Order bump agressivo'] },
    { id: 'natal', title: 'Natal', date: day(y, 12, 25), lead: 35, kind: 'data', ideas: ['Receitas de Natal para vender', 'Decoração artesanal', 'Mensagens e cartões'] },
    { id: 'ano-novo', title: 'Ano-Novo', date: day(y, 12, 31), lead: 15, kind: 'data',
      ideas: ['Metas e planner do ano', 'Pack de mensagens prontas para agendar no WhatsApp', 'Simpatias e rituais'] },
  ]
  return items
}

/** Tendencias pontuais pesquisadas (dez/2026). Ficam no ano em que aconteceram. */
const TRENDS: CalendarItem[] = [
  { id: 't-wa-agendar', title: 'Agendamento de mensagens no WhatsApp', date: '2026-12-01', endDate: '2026-12-31', lead: 0, kind: 'tendencia',
    ideas: ['Pack de mensagens de Ano-Novo e aniversário + tutorial', 'Promessa: "deseje Feliz Ano Novo à meia-noite sem pegar no celular"'] },
  { id: 't-ig-lives', title: 'Novos recursos de Lives do Instagram (Brasil primeiro)', date: '2026-12-10', endDate: '2027-01-31', lead: 0, kind: 'tendencia',
    ideas: ['Guia + 30 roteiros de live para quem vende no Instagram'] },
  { id: 't-wa-username', title: 'Nome de usuário no WhatsApp', date: '2026-12-01', endDate: '2027-01-31', lead: 0, kind: 'tendencia',
    ideas: ['Guia de privacidade (melhor como bônus)'] },
  { id: 't-morango', title: 'Morango cravejado (top TikTok e Google 2026)', date: '2026-12-04', endDate: '2027-03-20', lead: 0, kind: 'tendencia',
    ideas: ['E-book de receitas para vender no verão (confeitaria renda extra)'] },
  { id: 't-ia', title: 'Claude/IA no top 10 de buscas', date: '2026-12-09', endDate: '2027-02-28', lead: 0, kind: 'tendencia',
    ideas: ['Pack de prompts para ganhar dinheiro ou trabalhar em 2027'] },
]

export function calendarFor(y: number): CalendarItem[] {
  const trends = TRENDS.filter((t) => t.date.startsWith(String(y)) || (t.endDate || '').startsWith(String(y)))
  return [...builtinDates(y), ...trends].sort((a, b) => a.date.localeCompare(b.date))
}

/** Quando comecar a preparar e se a janela ja passou. */
export function prepStatus(item: Pick<CalendarItem, 'date' | 'endDate' | 'lead'>, today: string) {
  const start = addDays(item.date, -item.lead)
  const end = item.endDate || item.date
  const daysTo = Math.round((Date.parse(`${item.date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 864e5)
  const state = end < today ? 'passou' : today >= item.date ? 'acontecendo' : today >= start ? 'preparar' : 'futuro'
  return { prepStart: start, daysTo, state } as const
}
