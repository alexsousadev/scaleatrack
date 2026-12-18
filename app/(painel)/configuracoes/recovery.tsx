'use client'

import { useEffect, useState } from 'react'
import Icon from '../../components/icons'
import { Loading, Switch, money, usePanel } from '../../components/ui'
import type { OfferRecovery, RecoveryMode, RecoverySettings } from '@/lib/recovery-plan'

type Stats = { days: number; steps: { step: number; sent: number; recovered: number; amountCents: number }[]; access: number }
type OfferRow = { id: string; name: string; status: string }

const MODES: { id: RecoveryMode; label: string; hint: string }[] = [
  { id: 'auto', label: 'Automático', hint: 'Lembretes e acesso saem sozinhos' },
  { id: 'manual', label: 'Manual', hint: 'Só pelo botão em Pedidos' },
  { id: 'off', label: 'Desligado', hint: 'Nenhum e-mail' },
]
const EMPTY: OfferRecovery = { mode: 'manual', accessUrl: '', discountUrl: '', discountLabel: '' }
const STEP_NAMES = ['1º lembrete', '2º lembrete', '3º com desconto']

export default function Recovery() {
  const { dashboardId, currency } = usePanel()
  const [s, setS] = useState<RecoverySettings | null>(null)
  const [info, setInfo] = useState<{ hasApiKey: boolean; ready: boolean; stats: Stats | null } | null>(null)
  const [offers, setOffers] = useState<OfferRow[]>([])
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!dashboardId) return
    fetch(`/api/recovery/settings?dashboardId=${dashboardId}`).then((r) => r.json())
      .then((j) => { if (!j.settings) throw new Error(); setS(j.settings); setInfo(j) })
      .catch(() => setError('Não foi possível carregar a recuperação. Recarregue a página.'))
    fetch(`/api/offers?dashboardId=${dashboardId}`).then((r) => r.json()).then((j) => setOffers(j.offers ?? [])).catch(() => {})
  }, [dashboardId])

  if (!s) return error ? <p role="alert" className="text-sm text-bad">{error}</p> : <Loading rows={3} />

  const save = async (next: RecoverySettings) => {
    setBusy(true)
    const res = await fetch('/api/recovery/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next) }).catch(() => null)
    const j = res?.ok ? await res.json().catch(() => null) : null
    setBusy(false)
    if (!j?.settings) { setError('Não foi salvo. Tente de novo.'); return }
    setError(''); setS(j.settings); setSaved('Salvo')
    setTimeout(() => setSaved(''), 2000)
  }
  const offerCfg = (id: string) => s.offers[id] ?? EMPTY
  const setOffer = (id: string, patch: Partial<OfferRecovery>) => setS({ ...s, offers: { ...s.offers, [id]: { ...offerCfg(id), ...patch } } })
  const setDelay = (i: number, v: number) => { const d = [...s.delays] as [number, number, number]; d[i] = v; setS({ ...s, delays: d }) }
  const recovered = info?.stats?.steps.reduce((a, x) => a + x.recovered, 0) ?? 0
  const amount = info?.stats?.steps.reduce((a, x) => a + x.amountCents, 0) ?? 0

  return (
    <div className="space-y-5">
      {error && <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 px-4 py-3 text-sm text-bad">{error}</p>}

      <section className="card p-4 md:p-5">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand/15 text-brand"><Icon name="money" className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold">Recuperação de vendas</h2>
            <p className="text-sm text-muted">E-mails para quem gerou Pix ou boleto e não pagou</p>
          </div>
          <Switch checked={s.enabled} onChange={(enabled) => void save({ ...s, enabled })} label="Ativar recuperação de vendas" />
        </div>
        <p className="mt-4 text-sm text-muted">
          {s.startedAt
            ? <>Só entram pedidos feitos a partir de <b className="text-fg">{new Date(s.startedAt).toLocaleString('pt-BR')}</b>. Pedidos anteriores nunca recebem e-mail.</>
            : 'Ao ligar, só os pedidos feitos dali em diante recebem e-mail. Os antigos ficam de fora.'}
        </p>
        {!info?.hasApiKey && <p className="mt-3 rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-sm">Falta a variável <code>RESEND_API_KEY</code> no servidor. Sem ela nenhum e-mail sai.</p>}
      </section>

      {info?.stats && (
        <section className="card p-4 md:p-5">
          <h2 className="font-semibold">Últimos {info.stats.days} dias</h2>
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {STEP_NAMES.map((name, i) => {
              const x = info.stats!.steps.find((v) => v.step === i + 1)
              return <div key={name} className="rounded-lg border border-line p-3"><div className="text-xs text-muted">{name}</div><div className="text-lg font-semibold">{x?.sent ?? 0} enviados</div><div className="text-xs text-muted">{x?.recovered ?? 0} pagos depois</div></div>
            })}
            <div className="rounded-lg border border-brand/40 bg-brand/10 p-3"><div className="text-xs text-muted">Recuperado</div><div className="text-lg font-semibold">{money(amount, currency)}</div><div className="text-xs text-muted">{recovered} vendas · {info.stats.access} acessos enviados</div></div>
          </div>
        </section>
      )}

      <section className="card space-y-4 p-4 md:p-5">
        <h2 className="font-semibold">Envio</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-sm">Nome do remetente<input className="field mt-1 w-full" value={s.fromName} onChange={(e) => setS({ ...s, fromName: e.target.value })} placeholder="Equipe Fechou" /></label>
          <label className="text-sm">E-mail de envio<input className="field mt-1 w-full" type="email" value={s.fromEmail} onChange={(e) => setS({ ...s, fromEmail: e.target.value })} placeholder="contato@seudominio.com" /></label>
          <label className="text-sm">Responder para (opcional)<input className="field mt-1 w-full" type="email" value={s.replyTo} onChange={(e) => setS({ ...s, replyTo: e.target.value })} placeholder="suporte@seudominio.com" /></label>
        </div>
        <p className="text-xs text-muted">O domínio do e-mail de envio precisa estar verificado na Resend.</p>
        <div>
          <div className="text-sm font-medium">Quando mandar (horas depois do pedido)</div>
          <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
            {STEP_NAMES.map((name, i) => (
              <label key={name} className="flex items-center gap-2">{name}
                <input type="number" min={0.25} max={168} step={0.25} className="field w-20" value={s.delays[i]} onChange={(e) => setDelay(i, Number(e.target.value))} />h
              </label>
            ))}
            <label className="flex items-center gap-2">Desconto vale por<input type="number" min={1} max={168} className="field w-20" value={s.discountHours} onChange={(e) => setS({ ...s, discountHours: Number(e.target.value) })} />h</label>
          </div>
          <p className="mt-2 text-xs text-muted">Os e-mails só saem das 8h às 21h no horário de quem comprou. O 3º só sai nas ofertas com link de desconto.</p>
        </div>
        <label className="flex items-center justify-between gap-3 border-t border-line/60 pt-4 text-sm">
          <span><span className="block font-medium">E-mail de acesso depois da compra</span><span className="text-muted">Manda o link do produto assim que a venda é aprovada</span></span>
          <Switch checked={s.accessEmail} onChange={(accessEmail) => setS({ ...s, accessEmail })} label="E-mail de acesso depois da compra" />
        </label>
      </section>

      <section className="card p-4 md:p-5">
        <h2 className="font-semibold">Ofertas</h2>
        <p className="text-sm text-muted">Comece no Manual para testar pelo botão em Pedidos sem afetar os clientes. Passe para o Automático quando estiver tudo certo. Sem link de desconto, só saem os 2 primeiros lembretes; sem link de acesso, não sai o e-mail de acesso.</p>
        <div className="mt-3 divide-y divide-line/60">
          {offers.filter((o) => o.status !== 'paused').map((o) => {
            const c = offerCfg(o.id)
            return (
              <div key={o.id} className="space-y-2 py-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="font-medium">{o.name}</span>
                  <div className="segmented" role="radiogroup" aria-label={`Envio em ${o.name}`}>
                    {MODES.map((m) => <button key={m.id} type="button" role="radio" aria-checked={c.mode === m.id} title={m.hint} onClick={() => setOffer(o.id, { mode: m.id })} className={`segment ${c.mode === m.id ? 'bg-accent font-medium text-white hover:text-white' : ''}`}>{m.label}</button>)}
                  </div>
                </div>
                <p className="text-xs text-muted">{MODES.find((m) => m.id === c.mode)?.hint}</p>
                <fieldset disabled={c.mode === 'off'} className={`grid gap-2 sm:grid-cols-[1fr_1fr_8rem] ${c.mode === 'off' ? 'opacity-50' : ''}`}>
                  <input aria-label="Link de acesso ao produto" className="field" value={c.accessUrl} onChange={(e) => setOffer(o.id, { accessUrl: e.target.value })} placeholder="Link de acesso ao produto" />
                  <input aria-label="Link do checkout com desconto" className="field" value={c.discountUrl} onChange={(e) => setOffer(o.id, { discountUrl: e.target.value })} placeholder="Link do checkout com desconto" />
                  <input aria-label="Texto do desconto" className="field" value={c.discountLabel} onChange={(e) => setOffer(o.id, { discountLabel: e.target.value })} placeholder="50% OFF" />
                </fieldset>
              </div>
            )
          })}
          {!offers.length && <p className="py-4 text-sm text-muted">Nenhuma oferta cadastrada nesta operação.</p>}
        </div>
      </section>

      <div className="flex items-center justify-end gap-3">
        {saved && <span className="text-sm text-good"><Icon name="check" /> {saved}</span>}
        <button onClick={() => void save(s)} disabled={busy} className="btn btn-primary">{busy ? 'Salvando...' : 'Salvar'}</button>
      </div>
    </div>
  )
}
