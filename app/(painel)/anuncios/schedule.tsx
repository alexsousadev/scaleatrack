'use client'

import { money } from '../../components/ui/ui'
import { MODES } from './_schedule/constants'
import { useSchedule, type ScheduleData } from './_schedule/use-schedule'
import ScheduleRuleModal from './_schedule/rule-modal'
import ShiftCards from './_schedule/shift-cards'
import HeatmapView from './_schedule/heatmap-view'
import HoursChart from './_schedule/hours-chart'
import Insights from './_schedule/insights'

export default function OfferSchedule(props: { data: ScheduleData; offer: string }) {
  const s = useSchedule(props)
  const { data, offer, currency, suggestion, selectedOfferId, setUserMode, ruleModalOpen, setRuleModalOpen, mode, missing, hasAnyActivity } = s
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

      <ShiftCards s={s} />

      {mode === 'heatmap' ? (
        <HeatmapView s={s} />
      ) : !hasAnyActivity ? (
        <p className="grid h-44 place-items-center text-sm text-muted">Nenhuma venda ou gasto por hora no período.</p>
      ) : (
        <HoursChart s={s} />
      )}

      <Insights s={s} />

      {missing > 100 && (
        <p className="text-xs text-muted">
          {money(missing, currency)} do gasto ainda não tem a quebra por hora (a Meta envia gasto por hora só para os últimos 3 dias). As vendas por hora consideram todo o período selecionado — use 7 ou 15 dias para enxergar o padrão com mais segurança.
        </p>
      )}

      {ruleModalOpen && suggestion && (
        <ScheduleRuleModal
          suggestion={suggestion}
          offerName={offer}
          initialOfferId={selectedOfferId}
          currency={currency}
          tzOffset={Number(data.tzOffset ?? -3)}
          onClose={() => setRuleModalOpen(false)}
        />
      )}
    </section>
  )
}
