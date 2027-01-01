'use client'

import { dailyTotal } from '@/lib/launch/launch'
import { money } from '../../components/ui/ui'
import type { Launch, LaunchData } from './page'

/** Agora no fuso da operacao, no mesmo formato de startAt ("2026-12-24T00:05"). */
const nowLocal = (tz: number) => new Date(Date.now() + tz * 3600 * 1000).toISOString().slice(0, 16)

/** Enviada ativa para a Meta com inicio no futuro: ainda nao gasta. */
export const isScheduled = (l: Launch, tz = -3) => l.status === 'done' && !!l.result.active && !!l.config.startAt && l.config.startAt > nowLocal(tz)

const dayLabel = (day: string, today: string) => {
  const d = new Date(`${day}T12:00:00Z`)
  const diff = Math.round((d.getTime() - new Date(`${today}T12:00:00Z`).getTime()) / 86400000)
  const date = d.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit', timeZone: 'UTC' })
  return diff === 0 ? `Hoje, ${date}` : diff === 1 ? `Amanhã, ${date}` : date.charAt(0).toUpperCase() + date.slice(1)
}

export default function Scheduled({ data, onOpen }: { data: LaunchData; onOpen: (l: Launch) => void }) {
  const tz = data.tzOffset ?? -3
  const scheduled = data.launches.filter((l) => isScheduled(l, tz)).sort((a, b) => a.config.startAt.localeCompare(b.config.startAt))
  if (!scheduled.length) return null

  const currencyOf = (accountId: string) => data.accounts.find((a) => a.id === accountId)?.currency ?? 'BRL'
  // As campanhas programadas ja existem na Meta e podem aparecer como ativas: nao contar duas vezes.
  const scheduledIds = new Set(scheduled.flatMap((l) => Object.values(l.result.ids ?? {})))
  const running: Record<string, number> = {}
  for (const b of data.activeBudgets ?? []) {
    if (scheduledIds.has(b.campaignId)) continue
    const cur = currencyOf(b.accountId)
    running[cur] = (running[cur] ?? 0) + b.cents
  }

  const days = [...new Set(scheduled.map((l) => l.config.startAt.slice(0, 10)))]
  const today = nowLocal(tz).slice(0, 10)
  const fmt = (byCur: Record<string, number>) => Object.entries(byCur).filter(([, v]) => v > 0).map(([c, v]) => money(v, c)).join(' + ') || money(0)

  return (
    <section className="card">
      <div className="border-b border-line px-4 py-3 md:px-5">
        <h2 className="font-semibold">Programadas</h2>
        <p className="text-sm text-muted">Campanhas enviadas com início futuro. O gasto previsto soma o orçamento diário do que já está ativo ({fmt(running)}) com o que entra até aquele dia.</p>
      </div>
      <ul className="divide-y divide-line">
        {days.map((day) => {
          const items = scheduled.filter((l) => l.config.startAt.slice(0, 10) === day)
          const total: Record<string, number> = { ...running }
          for (const l of scheduled) if (l.config.startAt.slice(0, 10) <= day) {
            const cur = currencyOf(l.config.accountId)
            total[cur] = (total[cur] ?? 0) + dailyTotal(l.config)
          }
          return (
            <li key={day} className="px-4 py-3 md:px-5">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h3 className="mr-auto font-medium">{dayLabel(day, today)}</h3>
                <span className="text-sm text-muted">Gasto previsto no dia</span>
                <span className="font-semibold tabular-nums">{fmt(total)}</span>
              </div>
              <ul className="mt-2 space-y-1">
                {items.map((l) => (
                  <li key={l.id} className="flex flex-wrap items-center gap-3 text-sm">
                    <span className="tag bg-brand/15 text-brand tabular-nums">{l.config.startAt.slice(11, 16)}</span>
                    <button onClick={() => onOpen(l)} className="mr-auto min-w-0 truncate text-left hover:underline">{l.name}</button>
                    <span className="text-muted">{data.accounts.find((a) => a.id === l.config.accountId)?.name ?? 'Sem conta'}</span>
                    <span className="tabular-nums">+{money(dailyTotal(l.config), currencyOf(l.config.accountId))}/dia</span>
                  </li>
                ))}
              </ul>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
