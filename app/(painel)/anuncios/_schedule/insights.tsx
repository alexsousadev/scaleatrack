import Link from 'next/link'
import Icon from '../../../components/ui/icons'
import { money, num, pct, ratio } from '../../../components/ui/ui'
import { padHour } from './constants'
import type { ScheduleCtx } from './use-schedule'

export default function Insights({ s }: { s: ScheduleCtx }) {
  const { currency, analysis, suggestion, setRuleModalOpen } = s
  return (
      <>
          {/* Sugestao automatica de regra por horario */}
          {suggestion && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-brand/35 bg-brand/10 p-3 text-sm">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex shrink-0 items-center rounded bg-brand/20 px-1.5 py-0.5 text-[11px] font-medium text-brand">Sugestão de regra</span>
                  <span className="font-medium">
                    Ligar às {padHour(suggestion.activateHour)} e pausar às {padHour(suggestion.pauseHour)}
                  </span>
                </div>
                <p className="text-xs text-muted">
                  Entre <b className="text-fg">{suggestion.windowLabel}</b> saíram <b className="text-fg">{num(suggestion.inSales)} de {num(suggestion.totalSales)} vendas ({pct(suggestion.inSalesShare, 0)})</b>
                  {suggestion.hasSpendData && (
                    <>
                      , lucro de <b className={suggestion.inProfit >= 0 ? 'text-good' : 'text-bad'}>{money(suggestion.inProfit, currency)}</b>
                      {suggestion.inRoas != null && ` (ROAS ${ratio(suggestion.inRoas)}x)`} e <b className="text-good">{money(suggestion.savedLoss, currency)}</b> evitados fora do horário
                    </>
                  )}.
                </p>
              </div>
              <button type="button" onClick={() => setRuleModalOpen(true)} className="btn btn-primary shrink-0">
                <Icon name="rules" /> Sugerir regra ({padHour(suggestion.activateHour)} → {padHour(suggestion.pauseHour)})
              </button>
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
      </>
  )
}
