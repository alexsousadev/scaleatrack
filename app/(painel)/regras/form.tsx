'use client'

import { useEffect, useRef, useState } from 'react'
import Icon from '../../components/ui/icons'
import { Field, Modal, money, num, usePanel } from '../../components/ui/ui'
import { ACTIONS, changesAmount, cleanRule, FREQUENCIES, groupsOf, isCut, isMoney, readsSales as readsSalesOf, LEVELS, levelsFor, LIMITS, METRICS, OPS, PERIODS, ruleSentence, type Action, type Level, type Metric } from '@/lib/rules/rule-config'
import Picker from './picker'
import type { Campaign, Offer, Rule, Verdict } from './types'

type Draft = { key: number; metric: Metric; op: keyof typeof OPS; text: string; or?: boolean; period?: keyof typeof PERIODS }
const toText = (cents: number) => (cents ? (cents / 100).toFixed(2).replace('.', ',') : '')
/** "1.250,50", "1250.50" e "15" sao aceitos. */
const toNumber = (t: string) => { const v = t.trim(); return v ? Number(v.includes(',') ? v.replace(/\./g, '').replace(',', '.') : v) : NaN }

export function usePreview() {
  const { dashboardId } = usePanel()
  const [state, setState] = useState<'idle' | 'loading' | 'done'>('idle')
  const [items, setItems] = useState<Verdict[]>([])
  const [error, setError] = useState('')
  const turn = useRef(0)
  const run = async (offerId: string, config: object, id = '') => {
    const mine = ++turn.current
    setState('loading'); setError('')
    const res = await fetch('/api/rules/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dashboardId, offerId, config, id }) }).catch(() => null)
    const j = await res?.json().catch(() => null)
    if (mine !== turn.current) return
    if (res?.ok) setItems(j.items); else setError(j?.error || 'Não foi possível conferir agora.')
    setState('done')
  }
  const reset = () => { turn.current++; setState('idle'); setError('') }
  return { state, items, error, run, reset }
}

export function Preview({ state, items, error, currency }: { state: string; items: Verdict[]; error: string; currency: string }) {
  if (state === 'idle') return null
  if (state === 'loading') return <p role="status" className="text-sm text-muted">Conferindo com os dados de agora...</p>
  if (error) return <p role="alert" className="text-sm text-bad">{error}</p>
  const act = items.filter((i) => i.outcome === 'act').length
  return (
    <div className="text-sm">
      <p className="font-medium">{act ? `Agora mudaria ${num(act)} ${act === 1 ? 'item' : 'itens'}` : 'Agora não mudaria nada'}{items.length > act ? <span className="font-normal text-muted"> e deixaria {num(items.length - act)} como está</span> : ''}</p>
      {items.length > 0 && (
        <ul className="mt-2 max-h-56 divide-y divide-line/60 overflow-y-auto rounded-lg border border-line px-3">
          {items.map((i) => (
            <li key={i.id} className="py-2">
              <div className="flex items-baseline gap-3"><span className="min-w-0 flex-1 truncate" title={i.name}>{i.name}</span><span className="shrink-0 text-xs tabular-nums text-muted">{money(i.values.spend, currency)} · {num(i.values.sales)} {i.values.sales === 1 ? 'venda' : 'vendas'}{Number(i.values.refused || 0) > 0 && <span className="text-warn"> · {num(i.values.refused)} recus.</span>}</span></div>
              <div className={`text-xs ${i.outcome === 'act' ? 'text-good' : 'text-warn'}`}>{i.detail}</div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** Liga uma condicao a anterior. OU abre um grupo novo. */
function Joint({ or = false, onChange }: { or?: boolean; onChange: (or: boolean) => void }) {
  const item = (on: boolean) => `h-8 w-11 rounded text-xs font-semibold transition-colors ${on ? 'bg-accent text-white' : 'text-muted hover:text-fg'}`
  return (
    <div role="group" aria-label="Ligação com a condição anterior" className="my-2 flex w-fit rounded-md border border-line bg-ink p-0.5">
      <button type="button" aria-pressed={!or} onClick={() => onChange(false)} className={item(!or)}>E</button>
      <button type="button" aria-pressed={or} onClick={() => onChange(true)} className={item(or)}>OU</button>
    </div>
  )
}

export default function RuleForm({ rule, offers, onClose, onSaved }: { rule: Partial<Rule>; offers: Offer[]; onClose: () => void; onSaved: () => void }) {
  const { dashboardId, currency } = usePanel()
  const c = rule.config
  const key = useRef(10)
  const [name, setName] = useState(rule.name ?? '')
  const [picked, setPicked] = useState<string[] | null>(rule.config ? (rule.offerId && !rule.offerIds?.length ? null : rule.offerIds ?? []) : null)
  const offerId = picked?.join(',') ?? null
  const [campaigns, setCampaigns] = useState<Campaign[] | null>(null)
  const [campaignError, setCampaignError] = useState(false)
  const [only, setOnly] = useState<string[] | null>(c?.campaigns?.map((x) => x.id) ?? [])
  useEffect(() => {
    fetch(`/api/rules/campaigns?dashboardId=${dashboardId}`).then(async (r) => { if (!r.ok) throw new Error(); setCampaigns((await r.json()).campaigns) }).catch(() => setCampaignError(true))
  }, [dashboardId])
  // So as campanhas das ofertas marcadas. A ja escolhida que saiu da Meta continua visivel, para poder tirar.
  const inOffers = (x: Campaign, ids: string[] | null) => !ids?.length || (x.offerId !== null && ids.includes(x.offerId))
  const nameOf = new Map([...(c?.campaigns ?? []), ...(campaigns ?? [])].map((x) => [x.id, x.name]))
  const choices = [
    ...(campaigns ?? []).filter((x) => inOffers(x, picked) || only?.includes(x.id)).map((x) => ({ id: x.id, name: x.name, note: `${x.active ? 'No ar' : 'Desligada'} · ${x.account}` })),
    ...(only ?? []).filter((id) => !campaigns?.some((x) => x.id === id)).map((id) => ({ id, name: nameOf.get(id) ?? id, note: campaigns ? 'Não está mais na Meta' : undefined })),
  ]
  const [f, setF] = useState({
    level: (c?.level ?? 'campaign') as Level, nameFilter: c?.nameFilter ?? '', action: (c?.action ?? 'pause') as Action, percent: String(c?.percent || 20), limit: toText(c?.limitCents ?? 0),
    period: c?.period ?? 'today', when: c?.when ?? 'interval', everyMin: c?.everyMin ?? 60, hour: c?.hour ?? 9, maxPerDay: c?.maxPerDay ?? 1, guard: c?.guard ?? true,
  })
  const [conditions, setConditions] = useState<Draft[]>(c ? c.conditions.map((x, i) => ({ key: i, or: x.or, period: x.period, metric: x.metric, op: x.op, text: isMoney(x.metric) ? (x.value ? toText(x.value) : '0') : String(x.value).replace('.', ',') }))
    : [{ key: 0, metric: 'spend', op: 'gte', text: '' }, { key: 1, metric: 'sales', op: 'eq', text: '0' }])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const preview = usePreview()
  const set = (patch: Partial<typeof f>) => { setF((x) => ({ ...x, ...patch })); preview.reset() }
  const edit = (id: number, patch: Partial<Draft>) => { setConditions((l) => l.map((x) => (x.key === id ? { ...x, ...patch } : x))); preview.reset() }

  const draft = { ...f, campaigns: (only ?? []).map((id) => ({ id, name: nameOf.get(id) ?? id })), percent: toNumber(f.percent), limitCents: Math.round((toNumber(f.limit) || 0) * 100), conditions: conditions.map((x) => ({ or: x.or, period: x.period, metric: x.metric, op: x.op, value: isMoney(x.metric) ? toNumber(x.text) * 100 : toNumber(x.text) })) }
  const clean = cleanRule(draft)
  const ready = typeof clean !== 'string' && offerId !== null && only !== null
  const up = f.action.endsWith('_up')
  const readsSales = readsSalesOf(conditions)
  const eager = isCut(f.action) && groupsOf(conditions).some((g) => g.every((x) => x.metric === 'sales')) && f.period === 'today'
  const options = (map: object) => Object.entries(map).map(([v, t]) => <option key={v} value={v}>{t as string}</option>)

  const grouped = conditions.some((x, i) => i > 0 && x.or)
  // Tirou a primeira de um grupo: a seguinte continua comecando esse grupo.
  const remove = (id: number) => {
    setConditions((l) => { const at = l.findIndex((y) => y.key === id); return l.flatMap((y, i) => (i === at ? [] : [i === at + 1 ? { ...y, or: at > 0 && (y.or || l[at].or) } : y])) })
    preview.reset()
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) return setError('Dê um nome para a regra.')
    if (offerId === null) return setError('Escolha pelo menos uma oferta, ou todas.')
    if (only === null) return setError('Escolha pelo menos uma campanha, ou todas.')
    if (typeof clean === 'string') return setError(clean)
    setBusy(true); setError('')
    const res = await fetch('/api/rules', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dashboardId, id: rule.id, name, offerId, config: draft }) }).catch(() => null)
    const j = await res?.json().catch(() => null)
    setBusy(false)
    if (!res?.ok) return setError(j?.error || 'Não foi possível salvar. Tente novamente.')
    onSaved()
  }

  return (
    <Modal wide title={rule.id ? 'Editar regra' : 'Nova regra'} onClose={onClose}
           description={rule.id && rule.live ? 'Ao salvar, ela volta a simular até você mandar agir de novo.' : 'A regra começa simulando: ela registra o que faria, sem mexer na Meta.'}
           footer={<><button type="button" onClick={onClose} className="btn">Cancelar</button><button form="rule-form" disabled={busy} className="btn btn-primary">{busy ? 'Salvando...' : rule.id ? 'Salvar regra' : 'Criar regra'}</button></>}>
      <form id="rule-form" onSubmit={save} className="space-y-5">
        <Field label="Nome"><input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Pausar sem venda" className="field w-full" /></Field>
        <Picker label="Ofertas" items={offers} value={picked} all="Todas as ofertas" allNote="Inclui campanhas sem oferta e as que você criar depois" placeholder="Escolha uma ou mais ofertas" many="ofertas" search="Buscar oferta" empty="Nenhuma oferta cadastrada."
          onChange={(v) => {
            setPicked(v)
            // Campanha de oferta desmarcada sai junto, senao a regra nunca a encontraria.
            if (only?.length && campaigns) { const keep = only.filter((id) => { const x = campaigns.find((y) => y.id === id); return !x || inOffers(x, v) }); setOnly(keep.length ? keep : null) }
            preview.reset()
          }} />
        <Picker label="Campanhas" items={choices} value={only} all="Todas as campanhas" allNote={picked?.length ? 'Das ofertas escolhidas, inclusive as que você criar depois' : 'Inclusive as que você criar depois'} placeholder="Escolha uma ou mais campanhas" many="campanhas" search="Buscar campanha"
          empty={campaignError ? 'Não foi possível carregar as campanhas.' : campaigns ? 'Nenhuma campanha nestas ofertas.' : 'Carregando...'} onChange={(v) => { setOnly(v); preview.reset() }} />
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Ação" hint={f.action === 'activate' ? 'Só religa o que uma regra pausou. O que você desligou na mão pelo painel continua desligado.' : 'Vale só para o que está no ar.'}>
            <select value={f.action} onChange={(e) => { const action = e.target.value as Action, levels = levelsFor(action); set({ action, level: levels.includes(f.level) ? f.level : levels[0] }) }} className="field w-full">{options(ACTIONS)}</select>
          </Field>
          <Field label="Aplicar em" hint={f.action.startsWith('bid') ? 'O lance fica no conjunto.' : f.action.startsWith('budget') ? 'Escolha onde está o seu orçamento.' : undefined}>
            <select value={f.level} onChange={(e) => set({ level: e.target.value as Level })} className="field w-full">{levelsFor(f.action).map((l) => <option key={l} value={l}>{LEVELS[l]}</option>)}</select>
          </Field>
          {changesAmount(f.action) && <>
            <Field label={up ? 'Aumentar em (%)' : 'Diminuir em (%)'}><input inputMode="numeric" value={f.percent} onChange={(e) => set({ percent: e.target.value })} className="field w-full" /></Field>
            <Field label={`${up ? 'Não passar de' : 'Não descer de (opcional)'} (${currency})`} hint={f.action.startsWith('budget') ? 'Valor do orçamento de cada item.' : undefined}><input inputMode="decimal" value={f.limit} onChange={(e) => set({ limit: e.target.value })} placeholder="100,00" className="field w-full" /></Field>
          </>}
        </div>
        <Field label="Filtrar por nome" hint="Só os itens com este texto no nome. Vazio vale para todos."><input value={f.nameFilter} onChange={(e) => set({ nameFilter: e.target.value })} maxLength={100} placeholder="Qualquer nome" className="field w-full" /></Field>

        <fieldset className="space-y-3">
          <legend className="mb-2 text-xs text-muted">Condições</legend>
          <div>
            {groupsOf(conditions).map((group, g) => (
              <div key={group[0].key}>
                {g > 0 && <Joint or onChange={(or) => edit(group[0].key, { or })} />}
                <div className={grouped ? 'rounded-lg border border-line p-3' : ''}>
                  {group.map((x, i) => (
                    <div key={x.key}>
                      {i > 0 && <Joint onChange={(or) => edit(x.key, { or })} />}
                      <div className="grid grid-cols-[5rem_minmax(0,1fr)_2.25rem] items-center gap-2 sm:grid-cols-[minmax(0,1fr)_4.5rem_minmax(0,1fr)_2.25rem]">
                        <select aria-label="Métrica" value={x.metric} onChange={(e) => edit(x.key, { metric: e.target.value as Metric, text: '' })} className="field col-span-3 min-w-0 sm:col-span-1">{options(METRICS)}</select>
                        <select aria-label="Comparação" value={x.op} onChange={(e) => edit(x.key, { op: e.target.value as Draft['op'] })} className="field min-w-0">{options(OPS)}</select>
                        <input aria-label={`Valor de ${METRICS[x.metric]}`} inputMode="decimal" value={x.text} onChange={(e) => edit(x.key, { text: e.target.value })} placeholder={isMoney(x.metric) ? `${currency} 15,00` : x.metric === 'roas' ? '1,5' : x.metric === 'ctr' ? '1,2' : '0'} className="field min-w-0" />
                        <button type="button" aria-label="Remover condição" disabled={conditions.length === 1} onClick={() => { remove(x.key) }} className="grid h-9 w-9 place-items-center rounded-md text-muted hover:text-bad disabled:opacity-30"><Icon name="close" /></button>
                      </div>
                      <select aria-label="Período desta condição" value={x.period ?? ''} onChange={(e) => edit(x.key, { period: (e.target.value || undefined) as Draft['period'] })} className="field mt-2 w-full sm:w-64">
                        <option value="">{`Período da regra (${PERIODS[f.period].toLowerCase()})`}</option>
                        {Object.entries(PERIODS).filter(([v]) => v !== f.period).map(([v, t]) => <option key={v} value={v}>{`Só esta: ${t.toLowerCase()}`}</option>)}
                      </select>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <p className="text-xs text-muted">{conditions.length > 1 && (grouped ? 'A regra age quando um dos grupos vale por inteiro. ' : 'A regra age quando todas valem. Troque E por OU para bastar uma delas. ')}Vendas são só as pagas, sem contar order bump. {conditions.some((x) => x.metric === 'cpa') && 'Sem venda não existe CPA: para isso use Gasto com Vendas = 0.'}</p>
          {conditions.length < 6 && <button type="button" onClick={() => { setConditions((l) => [...l, { key: key.current++, metric: 'roas', op: 'lt', text: '' }]); preview.reset() }} className="btn"><Icon name="plus" /> Condição</button>}
          {eager && <p className="rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-sm">Só com Vendas, a regra vale já no começo do dia, antes de qualquer gasto. Junte uma condição de Gasto.</p>}
        </fieldset>

        {isCut(f.action) && readsSales && (
          <label className="flex items-start gap-3 text-sm"><input type="checkbox" checked={f.guard} onChange={(e) => set({ guard: e.target.checked })} className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--brand)]" />
            <span>Não mexer se houver venda sem origem identificada<span className="block text-xs text-muted">Se a oferta vendeu e o painel não sabe de qual anúncio veio, a regra espera. Sem isso, ela pode desligar uma campanha que está vendendo.</span></span></label>
        )}

        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Período de cálculo"><select value={f.period} onChange={(e) => set({ period: e.target.value as typeof f.period })} className="field w-full">{options(PERIODS)}</select></Field>
          <Field label="Quando conferir"><select value={f.when} onChange={(e) => set({ when: e.target.value as typeof f.when })} className="field w-full"><option value="interval">De tempos em tempos</option><option value="daily">Todo dia, em um horário</option></select></Field>
          {f.when === 'interval'
            ? <Field label="Frequência"><select value={f.everyMin} onChange={(e) => set({ everyMin: Number(e.target.value) })} className="field w-full">{options(FREQUENCIES)}</select></Field>
            : <Field label="Horário"><select value={f.hour} onChange={(e) => set({ hour: Number(e.target.value) })} className="field w-full">{Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{`${h}h`}</option>)}</select></Field>}
          <Field label="Limite por dia, em cada item"><select value={f.maxPerDay} onChange={(e) => set({ maxPerDay: Number(e.target.value) })} className="field w-full">{LIMITS.map((l) => <option key={l} value={l}>{l}x</option>)}</select></Field>
        </div>

        <div className="space-y-3 rounded-lg bg-panel-2 p-4">
          <p className="text-sm">{ready ? ruleSentence(clean, currency, offers.filter((o) => picked?.includes(o.id)).map((o) => o.name)) : <span className="text-muted">Preencha os campos para ver a regra em uma frase.</span>}</p>
          {ready && preview.state === 'idle' && <button type="button" onClick={() => void preview.run(offerId!, draft)} className="btn bg-panel">Ver o que faria agora</button>}
          <Preview {...preview} currency={currency} />
        </div>
        {error && <p role="alert" className="text-sm text-bad">{error}</p>}
      </form>
    </Modal>
  )
}
