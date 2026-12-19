'use client'

import { useEffect, useState } from 'react'
import { cachedJson } from '../../components/cached-json'
import { Card, CardGroup, Loading, Table, money, num, pct, usePanel, useQuery } from '../../components/ui'

const EVENT_LABELS: Record<string, string> = {
  PageView: 'Visita', InitiateCheckout: 'Checkout iniciado', Purchase: 'Compra', Lead: 'Lead', AddToCart: 'Carrinho',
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

  useEffect(() => setOrigin(window.location.origin), [])
  useEffect(() => {
    if (!query) return
    let active = true
    setError('')
    cachedJson(`/api/metrics/tracking?${query}`, (j) => { if (active) setData(j) })
      .catch((e) => active && setError(e?.message || 'Não foi possível carregar o rastreamento.'))
    return () => { active = false }
  }, [query])

  if (error) return <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 px-4 py-3 text-sm text-bad">{error}</p>
  if (!data) return <Loading rows={5} />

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

      <Section title="Instalação" hint="O script vai no <head> de todas as páginas de venda. Os parâmetros vão no campo “Parâmetros de URL” de cada anúncio.">
        <div className="space-y-3">
          <Copyable label="Script" text={`<script src="${origin}/t.js" data-id="${dashboardId}" defer></script>`} />
          <Copyable label="Script com consentimento (só rastreia depois que o aviso de cookies chamar Tracker.grantConsent())" text={`<script src="${origin}/t.js" data-id="${dashboardId}" data-consent="required" defer></script>`} />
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

      <Section title="Envios para a Meta" hint="Eventos enviados pelo servidor (API de Conversões).">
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
