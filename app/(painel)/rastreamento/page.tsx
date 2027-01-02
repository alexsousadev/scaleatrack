'use client'

import { useEffect, useState } from 'react'
import { cachedJson, clearCachedJson } from '../../components/ui/cached-json'
import Icon from '../../components/ui/icons'
import ManualOrderModal from '../../components/features/manual-order-modal'
import { Card, CardGroup, Field, Loading, Modal, Table, money, num, pct, usePanel, useQuery } from '../../components/ui/ui'

const EVENT_LABELS: Record<string, string> = {
  PageView: 'Visita',
  ViewContent: 'Visualização de conteúdo',
  InitiateCheckout: 'Checkout iniciado',
  AddPaymentInfo: 'Pagamento iniciado (PIX/boleto)',
  Purchase: 'Compra',
  Lead: 'Lead',
  AddToCart: 'Carrinho',
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="text-sm font-semibold">{title}</h2>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
      <div className="mt-3">{children}</div>
    </section>
  )
}

function Copyable({ label, text }: { label: string; text: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div>
      <div className="mb-1 text-xs text-muted">{label}</div>
      <div className="flex items-start gap-3 rounded-md border border-line bg-ink p-3">
        <code className="min-w-0 flex-1 break-all text-xs">{text}</code>
        <button
          onClick={() => navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) })}
          className="btn">
          {copied ? 'Copiado' : 'Copiar'}
        </button>
      </div>
    </div>
  )
}

function elapsed(hours: number | null) {
  if (hours == null) return '—'
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))} min`
  return hours < 48 ? `${Math.round(hours)} h` : `${Math.round(hours / 24)} dias`
}

const secs = (ms: number | null) => (ms == null ? '—' : `${(ms / 1000).toFixed(1).replace('.', ',')} s`)

function Quality() {
  const query = useQuery()
  const { dashboardId } = usePanel()
  const [q, setQ] = useState<any>(null)
  const [days, setDays] = useState<'7' | '30'>('7')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')

  const load = () => fetch(`/api/metrics/quality?${query}`).then((r) => r.json()).then(setQ).catch(() => {})
  useEffect(() => { if (query) load() }, [query])

  async function requeue() {
    setBusy(true); setNote('')
    try {
      const r = await fetch('/api/capi/requeue', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dashboardId }) })
      const j = await r.json()
      setNote(r.ok ? `${num(j.requeued)} eventos voltaram para a fila.` : j.error || 'Não foi possível reenfileirar.')
      load()
    } catch { setNote('Não foi possível reenfileirar.') } finally { setBusy(false) }
  }

  if (!q || q.error) return null
  const rows: any[] = q.quality[days]
  const page = q.page
  const mobile = page.devices.find((d: any) => d.device === 'mobile')
  const tips = q.fields.filter((f: any) => rows.some((r) => r.rates[f.key] < 0.7)).slice(0, 4)

  return (
    <>
      <Section title="Qualidade do pixel (EMQ estimado)" hint="% das compras enviadas à Meta com cada dado de identificação. A nota é uma estimativa de 0 a 10 com pesos aproximados; a nota oficial está no Gerenciador de Eventos.">
        <div className="mb-3 flex gap-2">
          {(['7', '30'] as const).map((d) => <button key={d} onClick={() => setDays(d)} className={`btn ${days === d ? 'border-fg' : ''}`}>{d} dias</button>)}
        </div>
        <Table rows={rows} empty="Nenhuma compra enviada nesse período." columns={[
          { key: 'pixel', label: 'Pixel', render: (r) => <span>{r.pixel}{r.offer ? <span className="text-muted"> · {r.offer}</span> : null}</span> },
          { key: 'total', label: 'Compras', align: 'right', render: (r) => num(r.total) },
          ...q.fields.map((f: any) => ({ key: f.key, label: f.label, align: 'right' as const, render: (r: any) => pct(r.rates[f.key], 0) })),
          { key: 'emq', label: 'EMQ est.', align: 'right', render: (r) => <span className={`font-semibold ${r.emq >= 6 ? 'text-good' : r.emq >= 4 ? 'text-warn' : 'text-bad'}`}>{r.emq.toFixed(1).replace('.', ',')}</span> },
        ]} />
        {tips.length > 0 && (
          <ul className="mt-3 space-y-1 text-xs text-muted">
            {tips.map((f: any) => <li key={f.key}><span className="text-fg">{f.label}:</span> {f.tip}</li>)}
          </ul>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button onClick={requeue} disabled={busy || !q.failed} className="btn">{busy ? 'Reenfileirando…' : `Reenfileirar falhas (< 7 dias): ${num(q.failed)}`}</button>
          <span className="text-xs text-muted">A Meta recusa eventos com mais de 7 dias, por isso só as falhas recentes voltam.</span>
          {note && <span role="status" className="text-xs">{note}</span>}
        </div>
      </Section>

      <Section title="Desempenho da página" hint="Medido pelo t.js nos visitantes reais: LCP (carregamento do conteúdo principal), scroll e tempo.">
        {page.total ? (
          <div className="space-y-4">
            <CardGroup className="grid-cols-2 xl:grid-cols-4">
              <Card label="LCP celular (p50 / p75)" value={`${secs(mobile?.p50)} / ${secs(mobile?.p75)}`} hint={`${num(mobile?.lcpSamples)} medições`} />
              <Card label="Celular com LCP > 4 s" value={pct(mobile?.slow, 0)} tone={mobile?.slow > 0.25 ? 'bad' : 'neutral'} hint="Acima de 4 s a pessoa tende a desistir" />
              <Card label="Tempo mediano na página" value={secs(page.medianTimeMs)} hint={`${num(page.total)} visitas medidas`} />
              <Card label="Rolou até o fim" value={pct(page.scroll[3].share, 0)} hint={page.scroll.map((s: any) => `${s.at}%: ${pct(s.share, 0)}`).join(' · ')} />
            </CardGroup>
            <Table rows={page.devices} columns={[
              { key: 'device', label: 'Aparelho', render: (r) => (r.device === 'mobile' ? 'Celular' : 'Computador') },
              { key: 'views', label: 'Visitas', align: 'right', render: (r) => num(r.views) },
              { key: 'p50', label: 'LCP p50', align: 'right', render: (r) => secs(r.p50) },
              { key: 'p75', label: 'LCP p75', align: 'right', render: (r) => secs(r.p75) },
              { key: 'slow', label: '> 4 s', align: 'right', render: (r) => pct(r.slow, 0) },
            ]} />
            <Table rows={page.ads} empty="Poucas visitas por anúncio (mínimo de 10)." columns={[
              { key: 'name', label: 'Anúncio: saiu em menos de 3 s sem rolar', render: (r) => <span className="block max-w-[320px] truncate" title={r.name}>{r.name}</span> },
              { key: 'views', label: 'Visitas', align: 'right', render: (r) => num(r.views) },
              { key: 'quickExit', label: 'Saída rápida', align: 'right', render: (r) => <span className={r.quickExit > 0.5 ? 'text-bad' : ''}>{pct(r.quickExit, 0)}</span> },
            ]} />
          </div>
        ) : <p className="text-sm text-muted">Sem medições ainda. Elas aparecem quando o t.js atualizado estiver nas páginas.</p>}
      </Section>
    </>
  )
}

const share = (part: number, total: number) => (total ? part / total : null)

function Clones({ dashboardId }: { dashboardId: string }) {
  const [rows, setRows] = useState<any[] | null>(null)
  const load = () => fetch(`/api/clones?dashboardId=${encodeURIComponent(dashboardId)}`).then((r) => (r.ok ? r.json() : null)).then((j) => setRows(j?.clones ?? [])).catch(() => setRows([]))
  useEffect(() => { if (dashboardId) void load() }, [dashboardId]) // eslint-disable-line react-hooks/exhaustive-deps
  const dismiss = async (domain: string) => {
    if (!confirm(`Tirar ${domain} da lista? Se ele voltar a aparecer, volta para cá.`)) return
    await fetch(`/api/clones?${new URLSearchParams({ dashboardId, domain })}`, { method: 'DELETE' }).catch(() => null)
    void load()
  }
  return (
    <Section title="Possíveis clones" hint="Páginas fora dos domínios liberados no pixel que carregaram o seu script. Se for um domínio seu, libere no pixel da oferta.">
      <Table rows={rows ?? []} empty={rows ? 'Nenhum clone detectado.' : 'Carregando...'} columns={[
        { key: 'domain', label: 'Domínio', render: (r) => <span className="font-medium">{r.domain}</span> },
        { key: 'url', label: 'Página', render: (r) => <span className="block max-w-[320px] truncate text-xs text-muted" title={r.url}>{r.url}</span> },
        { key: 'offer', label: 'Oferta', render: (r) => r.offer || '—' },
        { key: 'hits', label: 'Acessos', align: 'right', render: (r) => num(r.hits) },
        { key: 'lastAt', label: 'Último acesso', render: (r) => new Date(r.lastAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) },
        { key: 'x', label: '', align: 'right', render: (r) => <button onClick={() => void dismiss(r.domain)} className="btn">Limpar</button> },
      ]} />
    </Section>
  )
}

export default function TrackingPage() {
  const query = useQuery()
  const { currency, dashboardId } = usePanel()
  const [data, setData] = useState<any>(null)
  const [error, setError] = useState('')
  const [origin, setOrigin] = useState('')
  const [domainInput, setDomainInput] = useState('')
  const [savedDomain, setSavedDomain] = useState('')
  const [domainBusy, setDomainBusy] = useState(false)
  const [domainMsg, setDomainMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [creatingSale, setCreatingSale] = useState(false)

  useEffect(() => setOrigin(window.location.origin), [])
  useEffect(() => {
    if (!query) return
    let active = true
    setError('')
    cachedJson(`/api/metrics/tracking?${query}`, (j) => {
      if (!active) return
      setData(j)
      const d = String(j?.trackingDomain || '')
      setSavedDomain(d)
      setDomainInput((prev) => prev || d)
    })
      .catch((e) => active && setError(e?.message || 'Não foi possível carregar o rastreamento.'))
    return () => { active = false }
  }, [query])

  async function saveDomain(e: React.FormEvent) {
    e.preventDefault()
    setDomainBusy(true)
    setDomainMsg(null)
    try {
      const r = await fetch('/api/metrics/tracking', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dashboardId, trackingDomain: domainInput }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok || j.error) {
        setDomainMsg({ ok: false, text: j.error || 'Não foi possível salvar o domínio.' })
      } else {
        setSavedDomain(j.trackingDomain || '')
        setDomainInput(j.trackingDomain || '')
        setDomainMsg({
          ok: true,
          text: j.trackingDomain ? `Salvo: https://${j.trackingDomain}/t.js` : 'Domínio próprio removido. Usando o domínio padrão do painel.',
        })
      }
    } catch {
      setDomainMsg({ ok: false, text: 'Não foi possível conectar ao servidor.' })
    } finally {
      setDomainBusy(false)
    }
  }

  if (error) return <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 px-4 py-3 text-sm text-bad">{error}</p>
  if (!data) return <Loading rows={5} />

  const scriptOrigin = savedDomain ? `https://${savedDomain}` : origin
  const total = data.coverage.reduce((s: any, c: any) => ({ total: s.total + c.total, campaign: s.campaign + c.campaign, ad: s.ad + c.ad, visitor: s.visitor + c.visitor }), { total: 0, campaign: 0, ad: 0, visitor: 0 })

  return (
    <div className="space-y-8">
      <CardGroup className="grid-cols-2 xl:grid-cols-4">
        <Card label="Vendas com campanha" value={pct(share(total.campaign, total.total), 0)} hint={`${num(total.campaign)} de ${num(total.total)} pagas`} />
        <Card label="Vendas com anúncio" value={pct(share(total.ad, total.total), 0)} hint={`${num(total.ad)} de ${num(total.total)} pagas`} />
        <Card label="Vendas com jornada" value={pct(share(total.visitor, total.total), 0)} hint="Ligadas a uma visita na página" />
        <Card label="Visitantes" value={num(data.visits.visitors)} hint={`${num(data.visits.total)} visitas, ${num(data.visits.clicks)} com clique da Meta`} />
      </CardGroup>

      <Section title="Diagnóstico">
        {data.issues.length ? (
          <ul className="card divide-y divide-line/60">
            {data.issues.map((i: any) => (
              <li key={i.text} className="flex items-start gap-3 px-4 py-3 text-sm">
                <span className={`w-16 shrink-0 font-medium ${i.level === 'bad' ? 'text-bad' : 'text-warn'}`}>{i.level === 'bad' ? 'Corrigir' : 'Atenção'}</span><span>{i.text}</span>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-good">Nenhum problema encontrado no período.</p>}
      </Section>

      <Section
        title="Instalação"
        hint="O script vai no <head> de todas as páginas de venda. Quando usar o t.js com o pixel no navegador ativo, não mantenha outro código base do Meta Pixel no <head> — o t.js já carrega o pixel com deduplicação (event_id), Advanced Matching, ViewContent automático e captura de formulários/popups."
      >
        <div className="space-y-4">
          <form onSubmit={saveDomain} className="rounded-md border border-line bg-ink/40 p-3 space-y-2">
            <div className="text-xs font-medium">Domínio próprio de rastreamento (First-Party, opcional)</div>
            <p className="text-xs text-muted">
              Aponte um subdomínio do seu site (ex.: <code>t.seudominio.com</code>) via CNAME para o domínio deste painel na Vercel e adicione-o nas configurações de domínio do projeto. Com isso, <code>_rt_vid</code>, <code>_fbp</code> e <code>_fbc</code> são gravados como cookies HTTP first-party.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={domainInput}
                onChange={(e) => setDomainInput(e.target.value)}
                placeholder="t.seudominio.com"
                className="field min-w-0 flex-1"
              />
              <button type="submit" disabled={domainBusy} className="btn btn-primary">{domainBusy ? 'Salvando…' : 'Salvar domínio'}</button>
            </div>
            {domainMsg && <p role="status" className={`text-xs ${domainMsg.ok ? 'text-good' : 'text-bad'}`}>{domainMsg.text}</p>}
          </form>
          <Copyable label="Script" text={`<script src="${scriptOrigin}/t.js" data-id="${dashboardId}" defer></script>`} />
          <Copyable label="Script com consentimento (só rastreia depois que o aviso de cookies chamar Tracker.grantConsent())" text={`<script src="${scriptOrigin}/t.js" data-id="${dashboardId}" data-consent="required" defer></script>`} />
          <Copyable label="Parâmetros de URL" text={data.urlTemplate} />
        </div>
      </Section>

      <Section title="Vendas identificadas por integração">
        <Table rows={data.coverage} empty="Nenhuma venda paga nesse período." columns={[
          { key: 'source', label: 'Integração' },
          { key: 'total', label: 'Pagas', align: 'right', render: (r) => num(r.total) },
          { key: 'campaign', label: 'Com campanha', align: 'right', render: (r) => pct(share(r.campaign, r.total), 0) },
          { key: 'ad', label: 'Com anúncio', align: 'right', render: (r) => pct(share(r.ad, r.total), 0) },
          { key: 'visitor', label: 'Com jornada', align: 'right', render: (r) => pct(share(r.visitor, r.total), 0) },
        ]} />
      </Section>

      <Section title="Funil por anúncio" hint="Visitantes e checkouts medidos pelo script; vendas confirmadas pelo gateway.">
        <Table rows={data.funnel} empty="Nenhum dado por anúncio nesse período." columns={[
          { key: 'name', label: 'Anúncio', render: (r) => <span className="block max-w-[320px] truncate" title={`${r.name} (${r.id})`}>{r.name}</span> },
          { key: 'visitors', label: 'Visitantes', align: 'right', render: (r) => num(r.visitors) },
          { key: 'checkouts', label: 'Checkouts', align: 'right', render: (r) => num(r.checkouts) },
          { key: 'sales', label: 'Vendas', align: 'right', render: (r) => num(r.sales) },
          { key: 'rate', label: 'Visita → venda', align: 'right', render: (r) => pct(share(r.sales, r.visitors)) },
          { key: 'revenue', label: 'Receita', align: 'right', render: (r) => money(r.revenue, currency) },
        ]} />
      </Section>

      <Section title="Jornada das últimas vendas" hint="Até 50 vendas ligadas a uma visita.">
        <Table rows={data.journeys} empty="As jornadas aparecem quando o script estiver instalado nas páginas." columns={[
          { key: 'product', label: 'Produto', render: (r) => <span className="block max-w-[220px] truncate" title={r.product}>{r.product || '—'}</span> },
          { key: 'createdAt', label: 'Venda', render: (r) => new Date(r.createdAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) },
          { key: 'first', label: 'Primeiro clique', render: (r) => r.first || '—' },
          { key: 'last', label: 'Último clique', render: (r) => r.last || '—' },
          { key: 'path', label: 'Caminho', render: (r) => <span className="text-xs text-muted">{r.path.join(' → ') || '—'}</span> },
          { key: 'hours', label: 'Tempo até comprar', align: 'right', render: (r) => elapsed(r.hours) },
          { key: 'revenue', label: 'Receita', align: 'right', render: (r) => money(r.revenue, currency) },
        ]} />
      </Section>

      <Quality />

      <Section title="Envios para a Meta" hint="Eventos enviados pelo servidor (API de Conversões).">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setCreatingSale(true)} className="btn btn-primary">
            <Icon name="plus" /> Cadastrar venda perdida
          </button>
          <RecoverEventButton
            dashboardId={dashboardId}
            pixels={data.pixels || []}
            onSent={() => void cachedJson(`/api/metrics/tracking?${query}`, (j) => setData(j), { force: true }).catch(() => {})}
            onSwitchToSale={() => setCreatingSale(true)}
          />
          <span className="text-xs text-muted">Para entrar em Vendas + campanha + Meta, use “Cadastrar venda perdida”.</span>
        </div>
        {creatingSale && (
          <ManualOrderModal
            onClose={() => setCreatingSale(false)}
            onSaved={() => {
              clearCachedJson()
              void cachedJson(`/api/metrics/tracking?${query}`, (j) => setData(j), { force: true }).catch(() => {})
            }}
          />
        )}
        <Table rows={data.queue} empty="Nenhum evento enviado nesse período." columns={[
          { key: 'event_name', label: 'Evento', render: (r) => EVENT_LABELS[r.event_name] || r.event_name },
          { key: 'sent', label: 'Enviados', align: 'right', render: (r) => num(r.sent) },
          { key: 'pending', label: 'Na fila', align: 'right', render: (r) => num(r.pending) },
          { key: 'failed', label: 'Falharam', align: 'right', render: (r) => <span className={r.failed ? 'text-bad' : ''}>{num(r.failed)}</span> },
        ]} />
        {data.errors.map((e: any) => <p key={e.error} className="mt-2 break-words text-xs text-bad">{num(e.total)}x {e.error}</p>)}
      </Section>

      <Clones dashboardId={dashboardId} />

      <Section title="Anúncios ativos com parâmetros incorretos" hint={`${num(data.adsChecked)} de ${num(data.adsTotal)} anúncios ativos verificados na última sincronização.`}>
        <Table rows={data.adIssues} empty={data.adsChecked ? 'Todos os anúncios verificados estão corretos.' : 'Sincronize as contas para verificar os anúncios.'} columns={[
          { key: 'name', label: 'Anúncio' }, { key: 'account', label: 'Conta' }, { key: 'problem', label: 'Problema' },
        ]} />
      </Section>
    </div>
  )
}

function defaultYesterdayLocal() {
  const d = new Date(Date.now() - 864e5)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function RecoverEventButton({
  dashboardId,
  pixels,
  onSent,
  onSwitchToSale,
}: {
  dashboardId: string
  pixels: { id: string; name: string; offer: string | null; hasToken: boolean }[]
  onSent: () => void
  onSwitchToSale: () => void
}) {
  const [open, setOpen] = useState(false)
  const [eventName, setEventName] = useState<'InitiateCheckout' | 'Purchase'>('InitiateCheckout')
  const [pixelId, setPixelId] = useState('')
  const [eventTime, setEventTime] = useState(defaultYesterdayLocal)
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [name, setName] = useState('')
  const [value, setValue] = useState('')
  const [productName, setProductName] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ bad?: boolean; text: string } | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setMsg(null)
    const iso = eventTime ? new Date(eventTime).toISOString() : new Date().toISOString()
    const res = await fetch('/api/capi/recover', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        manual: true,
        dashboardId,
        eventName,
        pixelId: pixelId || null,
        eventTimeIso: iso,
        email,
        phone,
        name,
        value,
        productName,
      }),
    }).catch(() => null)
    const j = await res?.json().catch(() => null)
    setBusy(false)
    if (!res?.ok || j?.error) {
      setMsg({ bad: true, text: j?.error || 'Não foi possível enviar o evento.' })
      return
    }
    if (j.failed > 0) {
      setMsg({ bad: true, text: `Falhou: ${(j.errors || []).join(' · ') || 'erro da Meta'}` })
      return
    }
    setMsg({ text: `Evento enviado para a Meta (${j.sent} pixel(s)).` })
    setEmail('')
    setPhone('')
    setName('')
    setValue('')
    setProductName('')
    onSent()
  }

  return (
    <>
      <button type="button" onClick={() => { setMsg(null); setOpen(true) }} className="btn">
        Só reenviar evento Meta (&lt; 7 dias)
      </button>
      {open && (
        <Modal title="Só reenviar evento Meta (< 7 dias)" description="Envia apenas o evento para a API de Conversões da Meta com a data original (sem cadastrar em Vendas nem conectar à campanha)." onClose={() => setOpen(false)}>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warn/40 bg-warn/10 p-3 text-xs">
            <span className="min-w-0 flex-1">Este formulário <strong>não salva</strong> o pedido em Vendas nem vincula à campanha.</span>
            <button type="button" onClick={() => { setOpen(false); onSwitchToSale() }} className="btn shrink-0">
              Cadastrar venda perdida
            </button>
          </div>
          <form onSubmit={submit} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Evento">
                <select value={eventName} onChange={(e) => setEventName(e.target.value as 'InitiateCheckout' | 'Purchase')} className="field w-full">
                  <option value="InitiateCheckout">Checkout iniciado (IC)</option>
                  <option value="Purchase">Compra (Purchase)</option>
                </select>
              </Field>
              <Field label="Pixel">
                <select value={pixelId} onChange={(e) => setPixelId(e.target.value)} className="field w-full">
                  <option value="">Todos os pixels ativos com token</option>
                  {pixels.map((p) => (
                    <option key={p.id} value={p.id} disabled={!p.hasToken}>
                      {p.name}{p.offer ? ` · ${p.offer}` : ''}{!p.hasToken ? ' (sem token)' : ''}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label="Data e hora do evento (máx. 7 dias atrás)">
              <input type="datetime-local" value={eventTime} onChange={(e) => setEventTime(e.target.value)} className="field w-full" required />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="E-mail do cliente">
                <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="cliente@exemplo.com" className="field w-full" />
              </Field>
              <Field label="Telefone / WhatsApp">
                <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="11 99999-9999" className="field w-full" />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Nome (opcional)">
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Maria Silva" className="field w-full" />
              </Field>
              <Field label="Valor em reais (opcional)">
                <input inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} placeholder="97,00" className="field w-full" />
              </Field>
            </div>
            <Field label="Produto (opcional)">
              <input value={productName} onChange={(e) => setProductName(e.target.value)} placeholder="Nome do produto" className="field w-full" />
            </Field>
            {msg && <p role="status" className={`text-xs ${msg.bad ? 'text-bad' : 'text-good'}`}>{msg.text}</p>}
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setOpen(false)} className="btn">Fechar</button>
              <button type="submit" disabled={busy} className="btn btn-primary">{busy ? 'Enviando...' : 'Enviar para a Meta'}</button>
            </div>
          </form>
        </Modal>
      )}
    </>
  )
}
