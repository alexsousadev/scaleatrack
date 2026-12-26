import { db, initDb } from './db'
import { errMessage } from './errors'

/** Cotacoes de fechamento do Banco Central Europeu. So manda o par de moedas e as datas. */
const API = 'https://api.frankfurter.dev/v1'
const shiftDay = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 864e5).toISOString().slice(0, 10)

/** Segunda fonte: tem pesos, soles e outras moedas que o Banco Central Europeu nao publica. So a cotacao de hoje. */
async function latestRate(from: string, to: string): Promise<number> {
  const res = await fetch(`https://open.er-api.com/v6/latest/${encodeURIComponent(from)}`, { cache: 'no-store', signal: AbortSignal.timeout(10000) })
  const rate = Number((await res.json())?.rates?.[to])
  if (!(rate > 0)) throw new Error(`sem cotação de ${from}`)
  return rate
}

/** Fim de semana e feriado nao tem cotacao: vale a ultima anterior. */
export function rateAt(rates: { date: string; rate: number }[], date: string): number | null {
  let found: number | null = null
  for (const r of rates) if (r.date <= date) found = r.rate
  return found ?? rates[0]?.rate ?? null
}

/**
 * Devolve um conversor do dia para o periodo. Sem cotacao nenhuma, falha:
 * gravar dolar como se fosse real mostraria um gasto 5x menor, sem ninguem notar.
 */
export async function converter(from: string, to: string, since: string, until: string): Promise<(amount: number, date: string) => number> {
  if (!from || from === to) return (amount) => amount
  await initDb()
  // Uma semana de folga garante um dia util antes do inicio.
  const start = shiftDay(since, -7)
  const read = async () => ((await db.execute({
    sql: `SELECT date, rate FROM fx_rates WHERE base = ? AND quote = ? AND date BETWEEN ? AND ? ORDER BY date`,
    args: [from, to, start, until],
  })).rows).map((r) => ({ date: String(r.date), rate: Number(r.rate) }))

  let rates = await read()
  const fresh = rates.length > 0 && rates[0].date <= since && rates[rates.length - 1].date >= shiftDay(until, -1)
  if (!fresh) {
    try {
      const res = await fetch(`${API}/${start}..${until}?base=${encodeURIComponent(from)}&symbols=${encodeURIComponent(to)}`, { cache: 'no-store', signal: AbortSignal.timeout(15000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const days = Object.entries((await res.json()).rates || {}) as [string, Record<string, number>][]
      const rows = days.filter(([, r]) => Number(r[to]) > 0)
      if (rows.length) {
        await db.batch(rows.map(([date, r]) => ({
          sql: `INSERT INTO fx_rates (base, quote, date, rate) VALUES (?,?,?,?) ON CONFLICT (base, quote, date) DO UPDATE SET rate = excluded.rate`,
          args: [from, to, date, r[to]],
        })), 'write')
        rates = await read()
      }
    } catch (e) {
      console.warn('Cotacao:', errMessage(e))
    }
  }
  if (!rates.length) {
    try {
      const rate = await latestRate(from, to)
      await db.execute({ sql: `INSERT INTO fx_rates (base, quote, date, rate) VALUES (?,?,?,?) ON CONFLICT (base, quote, date) DO UPDATE SET rate = excluded.rate`, args: [from, to, until, rate] })
      rates = [{ date: until, rate }]
    } catch (e) {
      console.warn('Cotacao reserva:', errMessage(e))
      // Cotacao antiga erra pouco; perder a venda erra tudo.
      const last = (await db.execute({ sql: `SELECT date, rate FROM fx_rates WHERE base = ? AND quote = ? ORDER BY date DESC LIMIT 1`, args: [from, to] })).rows[0] as any
      if (last) rates = [{ date: String(last.date), rate: Number(last.rate) }]
    }
  }
  if (!rates.length) throw new Error(`cotação de ${from} para ${to} indisponível`)
  return (amount, date) => Math.round(amount * rateAt(rates, date)!)
}
