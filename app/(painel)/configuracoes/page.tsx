'use client'

import { useRouter, useSearchParams } from 'next/navigation'
import { errMessage } from '@/lib/errors'
import { Suspense, useEffect, useRef, useState } from 'react'
import Icon, { type IconName } from '../../components/ui/icons'
import { ColorPicker, NewOperation, colorOf } from '../../components/features/operations'
import { NoticeCard } from '../../components/features/sale-notifier'
import { Loading, Modal, Switch, usePanel } from '../../components/ui/ui'
import { DETAILS, SOUNDS, SUMMARY_HOURS, type NotificationSettings } from '@/lib/notifications/notification-settings'
import { playSound } from '@/lib/notifications/sale-sound'
import Hooks from './hooks'
import Recovery from './recovery'
import ConfigPack from './pack'

export default function SettingsPage() {
  return <Suspense fallback={<Loading rows={3} />}><Settings /></Suspense>
}

function Settings() {
  const router = useRouter()
  const aba = useSearchParams().get('aba')
  const tab = aba === 'operacoes' || aba === 'recuperacao' || aba === 'destinos' ? aba : 'avisos'
  const tabs: [string, string, IconName][] = [['avisos', 'Avisos de venda', 'bell'], ['recuperacao', 'Recuperação', 'money'], ['destinos', 'Webhooks', 'bell'], ['operacoes', 'Operações', 'dashboard']]
  return (
    <div className="max-w-3xl space-y-5">
      <div className="segmented" role="tablist" aria-label="Configurações">
        {tabs.map(([id, label, icon]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => router.replace(`/configuracoes?aba=${id}`)} className="segment"><Icon name={icon} /> {label}</button>
        ))}
      </div>
      {tab === 'avisos' ? <Notifications /> : tab === 'recuperacao' ? <Recovery /> : tab === 'destinos' ? <Hooks /> : <Operations />}
    </div>
  )
}

function Section({ icon, title, hint, aside, children }: { icon: IconName; title: string; hint: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="card p-4 md:p-5">
      <div className="flex items-center gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand/15 text-brand"><Icon name={icon} className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1"><h2 className="font-semibold">{title}</h2><p className="text-sm text-muted">{hint}</p></div>
        {aside}
      </div>
      <div className="mt-5">{children}</div>
    </section>
  )
}

function Row({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3 py-4">
      <div className="min-w-[12rem] flex-1"><div className="text-sm font-medium">{title}</div><div className="text-sm text-muted">{hint}</div></div>
      {children}
    </div>
  )
}

function Choices<T extends string>({ label, options, value, onChange, className }: { label: string; options: readonly { id: T; label: string; hint: string }[]; value: T; onChange: (id: T) => void; className: string }) {
  return (
    <div role="radiogroup" aria-label={label} className={`grid gap-2 ${className}`}>
      {options.map((o) => <Choice key={o.id} role="radio" on={value === o.id} title={o.label} hint={o.hint} onClick={() => onChange(o.id)} />)}
    </div>
  )
}

function Choice({ role, on, title, hint, onClick }: { role: 'radio' | 'checkbox'; on: boolean; title: string; hint: string; onClick: () => void }) {
  return (
    <button role={role} aria-checked={on} onClick={onClick} className={`rounded-lg border px-3 py-2.5 text-left transition-colors ${on ? 'border-brand bg-brand/10' : 'border-line hover:bg-panel-2'}`}>
      <span className="block text-sm font-medium">{title}</span><span className="block text-xs text-muted">{hint}</span>
    </button>
  )
}

function Notifications() {
  const { dashboards, dashboardId } = usePanel()
  const [s, setS] = useState<NotificationSettings | null>(null)
  const [publicKey, setPublicKey] = useState('')
  const [error, setError] = useState('')
  const queue = useRef(Promise.resolve())

  useEffect(() => {
    fetch('/api/notifications/settings').then((r) => r.json())
      .then((j) => { if (!j.settings) throw new Error(); setS(j.settings); setPublicKey(j.publicKey) })
      .catch(() => setError('Não foi possível carregar as configurações. Recarregue a página.'))
  }, [])

  if (!s) return error ? <p role="alert" className="text-sm text-bad">{error}</p> : <Loading rows={3} />

  const change = (patch: Partial<NotificationSettings>) => {
    const next = { ...s, ...patch }
    setS(next)
    // Em fila: dois cliques rapidos nao podem chegar fora de ordem.
    queue.current = queue.current.then(async () => {
      const res = await fetch('/api/notifications/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next) }).catch(() => null)
      setError(res?.ok ? '' : 'A última mudança não foi salva. Tente de novo.')
      if (res?.ok) window.dispatchEvent(new Event('scaletrack:notification-settings'))
    })
  }
  const operation = dashboards.length > 1 ? dashboards.find((d) => d.id === dashboardId)?.name : ''
  const detail = s.detail === 'product' ? 'Kit de Comandos Recortables' : s.detail === 'campaign' ? '16-DEZ-TECH' : ''
  const hours = Array.from({ length: 24 }, (_, h) => h)
  const quietOn = s.quietFrom != null && s.quietTo != null && s.quietFrom !== s.quietTo

  return (
    <div className="space-y-5">
      {error && <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 px-4 py-3 text-sm text-bad">{error}</p>}

      <Section icon="bell" title="Avisos de venda" hint="Na tela, quando uma venda chega com o painel aberto" aside={<Switch checked={s.enabled} onChange={(enabled) => change({ enabled })} label="Ativar avisos de venda" />}>
        <fieldset disabled={!s.enabled} className={s.enabled ? '' : 'opacity-50'}>
          <div className="mb-2 text-sm font-medium">Som da venda</div>
          <Choices label="Som da venda" options={SOUNDS} value={s.sound} onChange={(sound) => { change({ sound }); void playSound(sound, s.volume) }} className="grid-cols-2 sm:grid-cols-4" />
          {s.sound !== 'none' && (
            <div className="mt-3 flex items-center gap-3">
              <label htmlFor="volume" className="text-sm text-muted">Volume</label>
              <input id="volume" type="range" min={10} max={100} step={5} value={s.volume} onChange={(e) => setS({ ...s, volume: Number(e.target.value) })}
                     onPointerUp={() => change({})} onKeyUp={() => change({})} className="min-w-0 flex-1 accent-[var(--accent)]" />
              <button onClick={() => void playSound(s.sound, s.volume)} className="btn"><Icon name="sound" /> Ouvir</button>
            </div>
          )}
          <p className="mt-2 text-xs text-muted">O navegador só libera o som depois de um clique na página. Deixe o painel aberto em uma aba.</p>

          <div className="mb-2 mt-6 text-sm font-medium">O que aparece junto do valor</div>
          <Choices label="O que aparece junto do valor" options={DETAILS} value={s.detail} onChange={(d) => change({ detail: d })} className="sm:grid-cols-3" />

          <div className="mt-3 divide-y divide-line/60">
            <Row title="Reembolsos e chargebacks" hint="Avisa também quando o dinheiro volta"><Switch checked={s.refunds} onChange={(refunds) => change({ refunds })} label="Avisar reembolsos e chargebacks" /></Row>
            <Row title="Pix e boleto gerados" hint="Chega antes do pagamento, sem som"><Switch checked={s.pending} onChange={(pending) => change({ pending })} label="Avisar Pix e boleto gerados" /></Row>
            <Row title="Silenciar de noite" hint={quietOn ? `Nenhum aviso de venda das ${s.quietFrom}h às ${s.quietTo}h` : 'Avisando a qualquer hora'}>
              <div className="flex items-center gap-2 text-sm text-muted">
                {(['quietFrom', 'quietTo'] as const).map((key, i) => (
                  <span key={key} className="flex items-center gap-2">
                    {i === 1 && 'até'}
                    <select aria-label={i ? 'Silenciar até' : 'Silenciar a partir de'} value={s[key] ?? ''} className="field"
                      onChange={(e) => {
                        const v = e.target.value === '' ? null : Number(e.target.value)
                        // Um lado so nao significa nada: liga e desliga os dois juntos.
                        change(v == null ? { quietFrom: null, quietTo: null } : i ? { quietTo: v, quietFrom: s.quietFrom ?? 22 } : { quietFrom: v, quietTo: s.quietTo ?? 7 })
                      }}>
                      <option value="">Desligado</option>
                      {hours.map((h) => <option key={h} value={h}>{h}h</option>)}
                    </select>
                  </span>
                ))}
              </div>
            </Row>
            <Row title="Sentinela: página fora do ar" hint="Página de vendas com erro ou muito lenta enquanto há anúncio gastando"><Switch checked={s.alertPage} onChange={(alertPage) => change({ alertPage })} label="Avisar página de vendas fora do ar" /></Row>
            <Row title="Sentinela: saldo acabando" hint="Saldo pré-pago para menos de 24h no ritmo atual"><Switch checked={s.alertBalance} onChange={(alertBalance) => change({ alertBalance })} label="Avisar saldo acabando" /></Row>
            <Row title="Sentinela: anúncio reprovado ou conta restrita" hint="Quando a Meta reprova um anúncio ou restringe a conta"><Switch checked={s.alertAds} onChange={(alertAds) => change({ alertAds })} label="Avisar anúncio reprovado ou conta restrita" /></Row>
            <Row title="Sentinela: rastreamento caindo" hint="Gasto sem visitas no site ou falhas no envio de eventos"><Switch checked={s.alertTracking} onChange={(alertTracking) => change({ alertTracking })} label="Avisar rastreamento caindo" /></Row>
            <Row title="Sentinela: fadiga de criativo" hint="Criativo que cansou: hora de subir novos"><Switch checked={s.alertFatigue} onChange={(alertFatigue) => change({ alertFatigue })} label="Avisar fadiga de criativo" /></Row>
            <Row title="Sentinela: página clonada" hint="Alguém usando o seu script em um domínio que não é o seu"><Switch checked={s.alertClone} onChange={(alertClone) => change({ alertClone })} label="Avisar página clonada" /></Row>
          </div>
          <div className="border-t border-line pt-4">
            <div className="mb-2 text-xs text-muted">Prévia</div>
            <NoticeCard notice={{ kind: 'sale', title: '💰 Venda', body: [[detail, operation].filter(Boolean).join(' · '), 'R$ 15,31'].filter(Boolean).join(' — ') }} />
          </div>
        </fieldset>
      </Section>

      <Push publicKey={publicKey} />

      <Section icon="clock" title="Resumo do dia" hint="Faturamento, investimento, lucro e vendas nos horários que você escolher">
        {dashboards.length > 1 && (
          <select aria-label="Operação do resumo" value={s.summaryDashboard} onChange={(e) => change({ summaryDashboard: e.target.value })} className="field mb-4">
            <option value="all">Todas, um resumo por operação</option>
            {dashboards.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        )}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {SUMMARY_HOURS.map(({ hour, hint }) => {
            const on = s.summaryHours.includes(hour)
            return <Choice key={hour} role="checkbox" on={on} title={`${hour}h`} hint={hint} onClick={() => change({ summaryHours: on ? s.summaryHours.filter((h) => h !== hour) : [...s.summaryHours, hour] })} />
          })}
        </div>
        <p className="mt-3 text-xs text-muted">{s.summaryHours.length ? 'Pode chegar até 1 hora depois do horário marcado. Com o painel fechado, depende do push ativado.' : 'Nenhum horário marcado: você só recebe os avisos de venda.'}</p>
      </Section>
    </div>
  )
}

type PushState = 'loading' | 'unsupported' | 'ios' | 'blocked' | 'off' | 'on'

function Push({ publicKey }: { publicKey: string }) {
  const [state, setState] = useState<PushState>('loading')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null)

  const subscription = async () => (await navigator.serviceWorker.getRegistration('/'))?.pushManager.getSubscription() ?? null
  const send = async (url: string, method: string, body: object) => {
    const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(j.error || 'Não foi possível concluir. Tente novamente.')
    return j as { count?: number }
  }

  useEffect(() => {
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
      setState(/iPhone|iPad/.test(navigator.userAgent) ? 'ios' : 'unsupported')
      return
    }
    if (Notification.permission === 'denied') return setState('blocked')
    subscription().then((s) => setState(s ? 'on' : 'off')).catch(() => setState('off'))
  }, [])

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setMsg(null)
    try { await action() } catch (e) { setMsg({ text: errMessage(e) || 'Não foi possível concluir.', bad: true }) } finally { setBusy(false) }
  }
  const enable = () => run(async () => {
    const permission = await Notification.requestPermission()
    if (permission !== 'granted') { setState(permission === 'denied' ? 'blocked' : 'off'); return }
    await navigator.serviceWorker.register('/sw.js')
    const reg = await navigator.serviceWorker.ready
    const raw = atob(publicKey.replace(/-/g, '+').replace(/_/g, '/'))
    const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(raw, (c) => c.charCodeAt(0)) }))
    await send('/api/notifications/push', 'POST', { subscription: sub.toJSON() })
    setState('on')
  })
  const disable = () => run(async () => {
    const sub = await subscription()
    if (sub) { await send('/api/notifications/push', 'DELETE', { endpoint: sub.endpoint }); await sub.unsubscribe() }
    setState('off')
  })
  const test = () => run(async () => {
    await send('/api/notifications/test', 'POST', { endpoint: (await subscription())?.endpoint })
    setMsg({ text: 'Aviso enviado. Ele deve aparecer em alguns segundos.' })
  })
  const replay = () => run(async () => {
    const r = await send('/api/notifications/replay', 'POST', { endpoint: (await subscription())?.endpoint })
    setMsg({ text: r.count ? `Reenviando ${r.count} ${r.count === 1 ? 'venda' : 'vendas'} de hoje para este aparelho.` : 'Nenhuma venda notificada hoje.' })
  })

  const text: Record<PushState, string> = {
    loading: 'Verificando este aparelho...',
    unsupported: 'Este navegador não aceita notificações. Use o Chrome, o Edge ou o Firefox.',
    ios: 'No iPhone, toque em Compartilhar, depois Adicionar à Tela de Início, e abra o painel por lá.',
    blocked: 'As notificações estão bloqueadas. Clique no cadeado ao lado do endereço, libere Notificações e recarregue a página.',
    off: 'Ative em cada computador ou celular onde quer receber.',
    on: 'Este aparelho recebe vendas e resumos mesmo com o painel fechado.',
  }
  return (
    <Section icon="phone" title="Push no celular e no computador" hint="Receba mesmo com o painel fechado"
      aside={state === 'on' ? <span className="tag bg-good/15 text-good">Ativo</span> : <span className="tag bg-panel-2 text-muted">Inativo</span>}>
      <div className="flex flex-wrap items-center gap-3">
        <p className={`min-w-[12rem] flex-1 text-sm ${state === 'blocked' ? 'text-warn' : 'text-muted'}`}>{text[state]} {state === 'on' && 'O toque é o do próprio aparelho.'}</p>
        {state === 'off' && <button onClick={enable} disabled={busy || !publicKey} className="btn btn-primary">{busy ? 'Ativando...' : 'Ativar'}</button>}
        {state === 'on' && <><button onClick={replay} disabled={busy} className="btn" title="Manda de novo para este aparelho os avisos de venda de hoje">Reenviar vendas de hoje</button><button onClick={test} disabled={busy} className="btn">Enviar teste</button><button onClick={disable} disabled={busy} className="btn">Desativar</button></>}
      </div>
      {msg && <p role="status" className={`mt-3 text-sm ${msg.bad ? 'text-bad' : 'text-good'}`}>{msg.text}</p>}
    </Section>
  )
}

function Operations() {
  const { dashboards } = usePanel()
  const [creating, setCreating] = useState(false)
  return (
    <div className="space-y-5">
    <Section icon="dashboard" title="Operações" hint="Painéis separados, cada um com suas vendas, webhooks, pixel e contas de anúncio"
      aside={<button onClick={() => setCreating(true)} className="btn btn-primary"><Icon name="plus" /> Nova</button>}>
      <ul className="divide-y divide-line/60 border-t border-line">{dashboards.map((d) => <Operation key={d.id} operation={d} />)}</ul>
      <p className="mt-3 text-xs text-muted">A operação padrão é a que abre em um aparelho novo. Ligue cada conta de anúncio em uma operação só, para o gasto não contar duas vezes.</p>
      {creating && <NewOperation onClose={() => setCreating(false)} />}
    </Section>
    <ConfigPack />
    </div>
  )
}

function Operation({ operation: d }: { operation: any }) {
  const { dashboards, dashboardId, setDashboardId, reloadDashboards } = usePanel()
  const [editing, setEditing] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [name, setName] = useState('')
  const [color, setColor] = useState('')
  const [error, setError] = useState('')

  async function send(method: string, body?: object) {
    setError('')
    const res = await fetch(`/api/dashboards${method === 'DELETE' ? `?id=${d.id}` : ''}`, {
      method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify({ id: d.id, ...body }),
    }).catch(() => null)
    const j = await res?.json().catch(() => ({}))
    if (!res?.ok) { setError(j?.error || 'Não foi possível salvar. Tente novamente.'); return false }
    await reloadDashboards()
    return true
  }

  return (
    <li className="flex flex-wrap items-center gap-3 py-3 text-sm">
      <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: colorOf(d) }} />
      <span className="min-w-[8rem] flex-1 truncate font-medium" title={d.name}>{d.name}</span>
      {d.id === dashboardId && <span className="tag bg-brand/15 text-brand">Aberta</span>}
      {Number(d.is_default) === 1 ? <span className="tag bg-panel-2 text-muted">Padrão</span> : <button onClick={() => send('PATCH', { isDefault: true })} className="btn">Tornar padrão</button>}
      {d.id !== dashboardId && <button onClick={() => setDashboardId(d.id)} className="btn">Abrir</button>}
      <button onClick={() => { setName(d.name); setColor(colorOf(d)); setError(''); setEditing(true) }} className="btn px-2.5" aria-label={`Editar ${d.name}`}><Icon name="edit" /></button>
      {error && !editing && !removing && <p role="alert" className="w-full text-bad">{error}</p>}

      {editing && (
        <Modal title="Editar operação" onClose={() => setEditing(false)}>
          <form onSubmit={async (e) => { e.preventDefault(); if (await send('PATCH', { name, color })) setEditing(false) }} className="space-y-4">
            <label className="block space-y-2"><span className="block text-xs text-muted">Nome</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} className="field w-full" /></label>
            <ColorPicker value={color} onChange={setColor} />
            {error && <p role="alert" className="text-sm text-bad">{error}</p>}
            <div className="flex gap-2">
              {dashboards.length > 1 && <button type="button" onClick={() => { setError(''); setEditing(false); setRemoving(true) }} className="btn btn-danger mr-auto">Excluir</button>}
              <button type="button" onClick={() => setEditing(false)} className="btn ml-auto">Cancelar</button>
              <button className="btn btn-primary">Salvar</button>
            </div>
          </form>
        </Modal>
      )}
      {removing && (
        <Modal title={`Excluir ${d.name}?`} onClose={() => setRemoving(false)}>
          <p className="text-sm text-muted">Os webhooks, o pixel e as contas desta operação serão apagados e não podem ser recuperados. Operações com vendas não podem ser excluídas.</p>
          {error && <p role="alert" className="text-sm text-bad">{error}</p>}
          <div className="flex justify-end gap-2">
            <button onClick={() => setRemoving(false)} className="btn">Cancelar</button>
            <button onClick={async () => { if (await send('DELETE')) setRemoving(false) }} className="btn btn-danger">Excluir operação</button>
          </div>
        </Modal>
      )}
    </li>
  )
}
