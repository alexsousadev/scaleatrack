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
  const [editing, setEditing] = useState('')
  // Ultimo estado salvo: o resumo do remetente mostra so o que ja vale de verdade.
  const [persisted, setPersisted] = useState<RecoverySettings | null>(null)
  const [senderOpen, setSenderOpen] = useState(false)

  useEffect(() => {
    if (!dashboardId) return
    fetch(`/api/recovery/settings?dashboardId=${dashboardId}`).then((r) => r.json())
      .then((j) => { if (!j.settings) throw new Error(); setS(j.settings); setPersisted(j.settings); setInfo(j) })
      .catch(() => setError('Não foi possível carregar a recuperação. Recarregue a página.'))
    fetch(`/api/offers?dashboardId=${dashboardId}`).then((r) => r.json()).then((j) => setOffers(j.offers ?? [])).catch(() => {})
  }, [dashboardId])

  if (!s) return error ? <p role="alert" className="text-sm text-bad">{error}</p> : <Loading rows={3} />

  const save = async (next: RecoverySettings, where = '') => {
    setBusy(true)
    const res = await fetch('/api/recovery/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next) }).catch(() => null)
    const j = res?.ok ? await res.json().catch(() => null) : null
    setBusy(false)
    if (!j?.settings) { setError('Não foi salvo. Tente de novo.'); return }
    if (where === 'remetente' && !j.settings.fromEmail) { setError('E-mail de envio inválido. Confira o endereço.'); return }
    setError(''); setS(j.settings); setPersisted(j.settings); setSaved(where || 'geral')
    if (where === 'remetente') setSenderOpen(false)
    setTimeout(() => setSaved(''), 2500)
  }
  const offerCfg = (id: string) => s.offers[id] ?? EMPTY
  const setOffer = (id: string, patch: Partial<OfferRecovery>) => setS({ ...s, offers: { ...s.offers, [id]: { ...offerCfg(id), ...patch } } })
  const setDelay = (i: number, v: number) => { const d = [...s.delays] as [number, number, number]; d[i] = v; setS({ ...s, delays: d }) }
  const recovered = info?.stats?.steps.reduce((a, x) => a + x.recovered, 0) ?? 0
  const amount = info?.stats?.steps.reduce((a, x) => a + x.amountCents, 0) ?? 0

  const SaveButton = ({ where, label = 'Salvar' }: { where: string; label?: string }) => (
    <div className="flex items-center justify-end gap-3">
      {saved === where && <span role="status" className="text-sm text-good"><Icon name="check" className="inline h-4 w-4" /> Salvo</span>}
      <button type="button" onClick={() => void save(s, where)} disabled={busy} className="btn btn-primary">{busy ? 'Salvando...' : label}</button>
    </div>
  )

  return (
    <div className="space-y-5">
      {error && <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 px-4 py-3 text-sm text-bad">{error}</p>}

      <section className="card p-4 md:p-5">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand/15 text-brand"><Icon name="money" className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold">Envio automático</h2>
            <p className="text-sm text-muted">Liga os lembretes automáticos nas ofertas marcadas como Automático. O envio manual em Pedidos funciona com ele ligado ou desligado.</p>
          </div>
          <Switch checked={s.enabled} onChange={(enabled) => void save({ ...s, enabled }, 'geral')} label="Ligar envio automático" />
        </div>
        <p className="mt-4 text-sm text-muted">
          {s.startedAt
            ? <>O automático só considera pedidos feitos a partir de <b className="text-fg">{new Date(s.startedAt).toLocaleString('pt-BR')}</b>. Pedidos anteriores nunca recebem e-mail sozinhos.</>
            : 'Ao ligar, só os pedidos feitos dali em diante recebem e-mail automático. Os antigos ficam de fora.'}
        </p>
        {!info?.hasApiKey && <p className="mt-3 rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-sm">Falta a variável <code>RESEND_API_KEY</code> no servidor. Sem ela nenhum e-mail sai.</p>}
      </section>

      <section className="card space-y-4 p-4 md:p-5">
        <div>
          <h2 className="font-semibold">Remetente</h2>
          <p className="text-sm text-muted">Quem aparece como remetente dos e-mails. O domínio do e-mail precisa estar verificado na Resend.</p>
        </div>
        {persisted?.fromEmail && !senderOpen ? (
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-good/30 bg-good/5 px-3 py-3">
            <Icon name="check" className="h-5 w-5 shrink-0 text-good" />
            <div className="min-w-0 flex-1">
              <div className="break-all font-medium">{persisted.fromName ? `${persisted.fromName} <${persisted.fromEmail}>` : persisted.fromEmail}</div>
              <div className="break-all text-xs text-muted">{persisted.replyTo ? `Respostas vão para ${persisted.replyTo}` : 'Respostas voltam para o próprio e-mail de envio'}</div>
            </div>
            {saved === 'remetente' && <span role="status" className="text-sm text-good">Salvo</span>}
            <button type="button" onClick={() => setSenderOpen(true)} className="btn"><Icon name="edit" /> Editar</button>
          </div>
        ) : (<>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-sm">Nome que o cliente vê<input className="field mt-1 w-full" value={s.fromName} onChange={(e) => setS({ ...s, fromName: e.target.value })} placeholder="Ex.: Ateliê Criativo" /></label>
          <label className="text-sm">E-mail de envio<input className="field mt-1 w-full" type="email" value={s.fromEmail} onChange={(e) => setS({ ...s, fromEmail: e.target.value })} placeholder="contato@seudominio.com" /></label>
          <label className="text-sm">Respostas vão para (opcional)<input className="field mt-1 w-full" type="email" value={s.replyTo} onChange={(e) => setS({ ...s, replyTo: e.target.value })} placeholder="seuemail@gmail.com" /></label>
        </div>
        <div className="flex items-center justify-end gap-3">
          {persisted?.fromEmail && <button type="button" onClick={() => { setS({ ...s, fromName: persisted.fromName, fromEmail: persisted.fromEmail, replyTo: persisted.replyTo }); setSenderOpen(false) }} className="btn">Cancelar</button>}
          <button type="button" onClick={() => void save(s, 'remetente')} disabled={busy} className="btn btn-primary">{busy ? 'Salvando...' : 'Salvar remetente'}</button>
        </div>
        </>)}
      </section>

      <section className="card p-4 md:p-5">
        <h2 className="font-semibold">Ofertas</h2>
        <p className="text-sm text-muted">Comece no <b className="text-fg">Manual</b>: o e-mail só sai quando você clicar em <i>Enviar lembrete agora</i> no pedido, então dá para testar sem afetar clientes. Passe para <b className="text-fg">Automático</b> quando estiver tudo certo.</p>
        <div className="mt-3 divide-y divide-line/60">
          {offers.filter((o) => o.status !== 'paused').map((o) => {
            const c = offerCfg(o.id)
            const open = editing === o.id
            return (
              <div key={o.id} className="py-4">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="min-w-[12rem] flex-1">
                    <div className="font-medium">{o.name}</div>
                    <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted">
                      <span className={c.accessUrl ? 'text-good' : ''}>{c.accessUrl ? '✓' : '○'} Link de acesso</span>
                      <span className={c.discountUrl ? 'text-good' : ''}>{c.discountUrl ? '✓' : '○'} Desconto do 3º e-mail</span>
                    </div>
                  </div>
                  <div className="segmented" role="radiogroup" aria-label={`Envio em ${o.name}`}>
                    {MODES.map((m) => (
                      <button key={m.id} type="button" role="radio" aria-checked={c.mode === m.id} title={m.hint} disabled={busy}
                        onClick={() => void save({ ...s, offers: { ...s.offers, [o.id]: { ...c, mode: m.id } } }, o.id)}
                        className={`segment ${c.mode === m.id ? 'bg-accent font-medium text-white hover:text-white' : ''}`}>{m.label}</button>
                    ))}
                  </div>
                  <button type="button" onClick={() => setEditing(open ? '' : o.id)} aria-expanded={open} className="btn"><Icon name="edit" /> Links</button>
                </div>
                {saved === o.id && !open && <p role="status" className="mt-1 text-xs text-good">Salvo: {MODES.find((m) => m.id === c.mode)?.hint}</p>}
                {open && (
                  <div className="mt-3 space-y-3 rounded-lg border border-line bg-panel-2/40 p-3">
                    <label className="block text-sm">
                      <span className="font-medium">Link de acesso ao produto</span>
                      <span className="block text-xs text-muted">Onde o cliente acessa o que comprou (área de membros, Drive, página de download). Vai no e-mail enviado logo depois da compra aprovada.</span>
                      <input className="field mt-1 w-full" value={c.accessUrl} onChange={(e) => setOffer(o.id, { accessUrl: e.target.value })} placeholder="https://..." />
                    </label>
                    <div className="grid gap-3 sm:grid-cols-[1fr_9rem]">
                      <label className="block text-sm">
                        <span className="font-medium">Checkout com desconto (3º e-mail)</span>
                        <span className="block text-xs text-muted">Crie na plataforma (Cakto, Kirvano...) um checkout ou cupom com desconto e cole o link aqui. Sem ele, o 3º e-mail não sai.</span>
                        <input className="field mt-1 w-full" value={c.discountUrl} onChange={(e) => setOffer(o.id, { discountUrl: e.target.value })} placeholder="https://..." />
                      </label>
                      <label className="block text-sm">
                        <span className="font-medium">Texto do desconto</span>
                        <span className="block text-xs text-muted">Aparece no assunto.</span>
                        <input className="field mt-1 w-full" value={c.discountLabel} onChange={(e) => setOffer(o.id, { discountLabel: e.target.value })} placeholder="Ex.: 50% OFF" />
                      </label>
                    </div>
                    <SaveButton where={o.id} label="Salvar links" />
                  </div>
                )}
              </div>
            )
          })}
          {!offers.length && <p className="py-4 text-sm text-muted">Nenhuma oferta cadastrada nesta operação.</p>}
        </div>
      </section>

      <details className="card group p-4 md:p-5">
        <summary className="flex cursor-pointer list-none items-center gap-2 font-semibold [&::-webkit-details-marker]:hidden">
          Horários e e-mail de acesso<Icon name="chevron" className="ml-auto h-4 w-4 text-muted transition-transform group-open:rotate-180" />
        </summary>
        <div className="mt-4 space-y-4">
          <div>
            <div className="text-sm font-medium">Quando mandar no automático (horas depois do pedido)</div>
            <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
              {STEP_NAMES.map((name, i) => (
                <label key={name} className="flex items-center gap-2">{name}
                  <input type="number" min={0.25} max={168} step={0.25} className="field w-20" value={s.delays[i]} onChange={(e) => setDelay(i, Number(e.target.value))} />h
                </label>
              ))}
              <label className="flex items-center gap-2">Desconto vale por<input type="number" min={1} max={168} className="field w-20" value={s.discountHours} onChange={(e) => setS({ ...s, discountHours: Number(e.target.value) })} />h</label>
            </div>
            <p className="mt-2 text-xs text-muted">Só sai das 8h às 21h no horário de quem comprou. O prazo do desconto é o que o e-mail promete: desative o cupom na plataforma depois dele.</p>
          </div>
          <label className="flex items-center justify-between gap-3 border-t border-line/60 pt-4 text-sm">
            <span><span className="block font-medium">E-mail de acesso depois da compra</span><span className="text-muted">Nas ofertas no Automático com link de acesso, manda o link assim que a venda é aprovada</span></span>
            <Switch checked={s.accessEmail} onChange={(accessEmail) => setS({ ...s, accessEmail })} label="E-mail de acesso depois da compra" />
          </label>
          <SaveButton where="horarios" />
        </div>
      </details>

      {info?.stats && (
        <section className="card p-4 md:p-5">
          <h2 className="font-semibold">Resultados dos últimos {info.stats.days} dias</h2>
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {STEP_NAMES.map((name, i) => {
              const x = info.stats!.steps.find((v) => v.step === i + 1)
              return <div key={name} className="rounded-lg border border-line p-3"><div className="text-xs text-muted">{name}</div><div className="text-lg font-semibold">{x?.sent ?? 0} enviados</div><div className="text-xs text-muted">{x?.recovered ?? 0} pagos depois</div></div>
            })}
            <div className="rounded-lg border border-brand/40 bg-brand/10 p-3"><div className="text-xs text-muted">Recuperado</div><div className="text-lg font-semibold">{money(amount, currency)}</div><div className="text-xs text-muted">{recovered} vendas · {info.stats.access} acessos enviados</div></div>
          </div>
        </section>
      )}
    </div>
  )
}
