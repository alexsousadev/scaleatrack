import type { Rule } from '@/lib/rules/rules'
import type { RuleConfig } from '@/lib/rules/rule-config'
import { buildScheduleRules, isOutsideActiveWindow, localHourNow, type ScheduleRuleSuggestion } from '@/lib/rules/hourly-schedule'
import { errMessage } from '@/lib/errors'
import { LEVELS, ruleSentence, type Level } from '@/lib/rules/rule-config'
import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { clearCachedJson } from '../../../components/ui/cached-json'
import { Field, Modal, money, num, pct, ratio, usePanel } from '../../../components/ui/ui'
import { padHour } from './constants'

type ExistingRule = Pick<Rule, 'enabled' | 'offerId' | 'name' | 'config'> & { offerIds?: string[] }

export default function ScheduleRuleModal({
  suggestion,
  offerName,
  initialOfferId,
  currency,
  tzOffset,
  onClose,
}: {
  suggestion: ScheduleRuleSuggestion
  offerName: string
  initialOfferId: string | null
  currency: string
  tzOffset: number
  onClose: () => void
}) {
  const { dashboardId } = usePanel()
  const [offers, setOffers] = useState<{ id: string; name: string }[]>([])
  const [existingRules, setExistingRules] = useState<ExistingRule[]>([])
  const [loading, setLoading] = useState(true)
  const [offerId, setOfferId] = useState(initialOfferId ?? '')
  const [level, setLevel] = useState<Level>('campaign')
  const [activateHour, setActivateHour] = useState(suggestion.activateHour)
  const [pauseHour, setPauseHour] = useState(suggestion.pauseHour)
  const [goLive, setGoLive] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const [immediateNote, setImmediateNote] = useState<{ bad?: boolean; text: string } | null>(null)
  const currentHour = localHourNow(tzOffset)
  const outsideNow = isOutsideActiveWindow(currentHour, activateHour, pauseHour)

  useEffect(() => {
    if (!dashboardId) return
    let active = true
    setLoading(true)
    fetch(`/api/rules?dashboardId=${encodeURIComponent(dashboardId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!active || !j) return
        setOffers(j.offers || [])
        setExistingRules(j.rules || [])
      })
      .catch(() => {})
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [dashboardId])

  const pickedOffer = offerId ? offers.find((o) => o.id === offerId) ?? null : null
  const labelOffer = pickedOffer?.name ?? (offerId ? offerName : null)
  const offerNames = labelOffer ? [labelOffer] : []
  const built = useMemo(
    () => buildScheduleRules({ offerName: labelOffer, level, activateHour, pauseHour }),
    [labelOffer, level, activateHour, pauseHour],
  )

  const conflictRules = useMemo(() => {
    return existingRules.filter((r) => {
      if (!r.enabled || r.config?.when !== 'daily') return false
      if (r.config?.action !== 'pause' && r.config?.action !== 'activate') return false
      if (!offerId) return true
      return !r.offerId || (Array.isArray(r.offerIds) && r.offerIds.includes(offerId))
    })
  }, [existingRules, offerId])

  const unregisteredOffer = Boolean(offerName && !initialOfferId)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (activateHour === pauseHour) {
      setError('O horário de ligar e o de pausar precisam ser diferentes.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const createOne = async (payload: { name: string; config: RuleConfig }) => {
        const res = await fetch('/api/rules', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dashboardId, name: payload.name, offerId, config: payload.config }),
        }).catch(() => null)
        const j = await res?.json().catch(() => null)
        if (!res?.ok || !j?.id) throw new Error(j?.error || `Não foi possível criar "${payload.name}".`)
        return String(j.id)
      }

      const pauseId = await createOne(built.pauseRule)
      let activateId: string
      try {
        activateId = await createOne(built.activateRule)
      } catch (e) {
        clearCachedJson('/api/rules')
        throw new Error(`A regra "${built.pauseRule.name}" foi criada, mas falhou ao criar a de ligar: ${errMessage(e) || 'erro inesperado'}`)
      }

      if (goLive) {
        // Ativa "ligar" primeiro e "pausar" por ultimo para disparar a pausa imediata uma unica vez se estiver fora da janela.
        for (const id of [activateId, pauseId]) {
          const res = await fetch('/api/rules', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ dashboardId, id, live: true }),
          }).catch(() => null)
          const j = await res?.json().catch(() => null)
          if (!res?.ok) {
            clearCachedJson('/api/rules')
            throw new Error(j?.error || 'As regras foram criadas em simulação, mas não foi possível ativar o modo real.')
          }
          if (j?.immediate) {
            if (j.immediate.error) {
              setImmediateNote({ bad: true, text: `Regras criadas, mas a pausa imediata falhou: ${j.immediate.error}` })
            } else {
              setImmediateNote({ text: `Execução imediata (fora do horário): ${j.immediate.summary} — será religada automaticamente às ${padHour(activateHour)}.` })
            }
          }
        }
      }

      clearCachedJson()
      window.dispatchEvent(new Event('scaletrack:meta-sync'))
      setDone(true)
    } catch (err) {
      setError(errMessage(err) || 'Não foi possível criar as regras.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      wide
      title="Criar regras de horário sugeridas"
      description="Cria duas regras diárias (pausar e religar) com base na faixa de maior venda e lucro desta oferta."
      onClose={onClose}
      footer={
        done ? (
          <>
            <button type="button" onClick={onClose} className="btn">Fechar</button>
            <Link href={offerId ? `/regras?oferta=${encodeURIComponent(offerId)}` : '/regras'} className="btn btn-primary">
              Ver regras criadas
            </Link>
          </>
        ) : (
          <>
            <button type="button" onClick={onClose} className="btn">Cancelar</button>
            <button form="schedule-rule-form" disabled={busy || loading} className="btn btn-primary">
              {busy ? 'Criando regras...' : 'Criar as 2 regras'}
            </button>
          </>
        )
      }
    >
      {done ? (
        <div className="space-y-3 text-sm">
          <p className="rounded-lg border border-good/40 bg-good/10 px-3 py-2.5 text-good">
            Regras criadas{goLive ? ' e já agindo na Meta' : ' em modo simulação (nada muda na Meta até você ativar)'}!
          </p>
          {immediateNote && (
            <p role="status" className={`rounded-lg border px-3 py-2 text-xs ${immediateNote.bad ? 'border-bad/40 bg-bad/10 text-bad' : 'border-brand/40 bg-brand/10 text-fg'}`}>
              {immediateNote.text}
            </p>
          )}
          <ul className="space-y-1.5 text-muted">
            <li><b className="text-fg">{built.activateRule.name}</b> — {ruleSentence(built.activateRule.config, currency, offerNames)}</li>
            <li><b className="text-fg">{built.pauseRule.name}</b> — {ruleSentence(built.pauseRule.config, currency, offerNames)}</li>
          </ul>
        </div>
      ) : (
        <form id="schedule-rule-form" onSubmit={submit} className="space-y-4">
          <div className="grid gap-3 rounded-lg border border-line bg-ink/40 p-3 text-xs sm:grid-cols-3">
            <div>
              <span className="block text-muted">Janela que vende</span>
              <b className="text-sm text-fg">{suggestion.windowLabel}</b>
              <span className="block text-muted">{num(suggestion.inSales)} de {num(suggestion.totalSales)} vendas ({pct(suggestion.inSalesShare, 0)})</span>
            </div>
            <div>
              <span className="block text-muted">{suggestion.hasSpendData ? 'Lucro na janela' : 'Receita na janela'}</span>
              <b className={`text-sm ${suggestion.hasSpendData && suggestion.inProfit < 0 ? 'text-bad' : 'text-good'}`}>
                {money(suggestion.hasSpendData ? suggestion.inProfit : suggestion.inRevenue, currency)}
              </b>
              {suggestion.hasSpendData && suggestion.inRoas != null && <span className="block text-muted">ROAS {ratio(suggestion.inRoas)}x</span>}
            </div>
            <div>
              <span className="block text-muted">{suggestion.hasSpendData ? 'Prejuízo fora da janela' : 'Gasto por hora'}</span>
              <b className={`text-sm ${suggestion.hasSpendData ? 'text-good' : 'text-muted'}`}>
                {suggestion.hasSpendData ? money(suggestion.savedLoss, currency) : 'Sem dado'}
              </b>
              {suggestion.hasSpendData && <span className="block text-muted">evitado ao pausar</span>}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Oferta">
              <select value={offerId} onChange={(e) => setOfferId(e.target.value)} disabled={loading} className="field w-full">
                <option value="">Todas as ofertas</option>
                {offers.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
              {unregisteredOffer && !offerId && (
                <span className="block text-xs text-warn">
                  Esta oferta ainda não está cadastrada em Ofertas — escolha uma oferta cadastrada ou aplique em Todas as ofertas.
                </span>
              )}
            </Field>
            <Field label="Aplicar em">
              <select value={level} onChange={(e) => setLevel(e.target.value as Level)} className="field w-full">
                {Object.entries(LEVELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            <Field label="Horário de ligar" hint={`1h antes das ${padHour(suggestion.windowStart)} para aquecer a entrega`}>
              <select value={activateHour} onChange={(e) => setActivateHour(Number(e.target.value))} className="field w-full">
                {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{padHour(h)}</option>)}
              </select>
            </Field>
            <Field label="Horário de pausar" hint={`Logo após fechar o pico das ${padHour(suggestion.windowEnd)}`}>
              <select value={pauseHour} onChange={(e) => setPauseHour(Number(e.target.value))} className="field w-full">
                {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{padHour(h)}</option>)}
              </select>
            </Field>
          </div>

          <div className="space-y-2 rounded-lg bg-panel-2 p-3 text-xs">
            <p><b className="text-fg">1. {built.activateRule.name}:</b> {ruleSentence(built.activateRule.config, currency, offerNames)}</p>
            <p><b className="text-fg">2. {built.pauseRule.name}:</b> {ruleSentence(built.pauseRule.config, currency, offerNames)}</p>
          </div>

          <p className="text-xs text-muted">
            A regra de ligar só religa campanhas pausadas pela regra de pausa; o que você desligar na mão continua desligado.
          </p>

          {conflictRules.length > 0 && (
            <p className="rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-xs text-warn">
              Já existe{conflictRules.length > 1 ? 'm' : ''} {num(conflictRules.length)} {conflictRules.length === 1 ? 'regra diária ativa' : 'regras diárias ativas'} de ligar/pausar para este escopo ({conflictRules.map((r) => r.name).join(', ')}). Confira em Regras para não duplicar.
            </p>
          )}

          <label className="flex items-start gap-2.5 text-sm">
            <input type="checkbox" checked={goLive} onChange={(e) => setGoLive(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--brand)]" />
            <span>
              Já ativar agindo de verdade na Meta
              <span className="block text-xs text-muted">Se deixar desmarcado, começa simulando para você validar antes.</span>
            </span>
          </label>

          {outsideNow && (
            <p className="rounded-lg border border-brand/40 bg-brand/10 px-3 py-2 text-xs text-fg">
              {goLive
                ? `Agora são ${padHour(currentHour)} (fora da janela ${padHour(activateHour)}–${padHour(pauseHour)}): ao criar, já vamos pausar as campanhas agora e religar automaticamente às ${padHour(activateHour)}.`
                : `Agora são ${padHour(currentHour)} (fora da janela ${padHour(activateHour)}–${padHour(pauseHour)}). Marque "Já ativar agindo de verdade na Meta" acima se quiser pausar agora e religar às ${padHour(activateHour)}.`}
            </p>
          )}

          {error && <p role="alert" className="text-sm text-bad">{error}</p>}
        </form>
      )}
    </Modal>
  )
}
