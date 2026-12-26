'use client'

import Link from 'next/link'
import { errMessage } from '@/lib/errors'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import Icon from '../../components/ui/icons'
import { Card, CardGroup, CopyBox, Field, Loading, Modal, Table, money, num, pct, ratio, usePanel, useQuery } from '../../components/ui/ui'
import LinkCampaigns from '../anuncios/links'
import AnalyzeOffer from './analyze'
import OfferNotes from './notes'
import Breakeven from './breakeven'
import Refs from './refs'
import ShareModal from '../../components/features/share-modal'
import AudiencePanel from '../../components/features/audience-panel'
import PageLink from '../../components/ui/page-link'
import { hostingerWebsite } from '@/lib/hostinger'
import { OrganicReport, OrganicStep } from './organic'
import { OfferForm, TRAFFIC_LABEL, doneCount, optionalStep, sendOffer, stepDone, stepsComplete, stepsFor, type OfferRow, type OffersData, type StepId } from './shared'

const URL_TEMPLATE =
  'utm_source=FB&utm_campaign={{campaign.name}}|{{campaign.id}}&utm_medium={{adset.name}}|{{adset.id}}&utm_content={{ad.name}}|{{ad.id}}&utm_term={{placement}}&src={{site_source_name}}'
const PLATFORMS = [['kiwify', 'Kiwify'], ['hotmart', 'Hotmart'], ['wiapy', 'Wiapy'], ['lowify', 'Lowify'], ['kirvano', 'Kirvano'], ['cakto', 'Cakto'], ['xpag', 'XPag'], ['generic', 'Outra']]
const EVENT_LABELS: Record<string, string> = {
  PageView: 'Visita',
  ViewContent: 'Visualização de conteúdo',
  InitiateCheckout: 'Checkout iniciado',
  AddPaymentInfo: 'Pagamento iniciado',
  Purchase: 'Compra',
  Lead: 'Lead',
  AddToCart: 'Carrinho',
}

type StepProps = { offer: OfferRow; save: (patch: Record<string, unknown>) => Promise<void> }

export default function OfferDetail({ offer, data, reload }: { offer: OfferRow; data: OffersData; reload: () => Promise<void> }) {
  const { dashboardId } = usePanel()
  const router = useRouter()
  const done = doneCount(offer)
  const complete = stepsComplete(offer)
  const paid = offer.trafficMode !== 'organic' || !!offer.pixel
  const [tab, setTab] = useState(complete ? 'resumo' : 'config')
  const [editing, setEditing] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [error, setError] = useState('')
  const save = async (patch: Record<string, unknown>) => { await sendOffer('PATCH', { dashboardId, id: offer.id, ...patch }); await reload() }
  const editPage = hostingerWebsite(offer.pageUrl, offer.adLanding)

  return (
    <div className="space-y-5">
      <section className="card flex flex-wrap items-center gap-3 p-4 md:px-5">
        <div className="mr-auto min-w-0 basis-64">
          <h2 className="truncate text-lg font-semibold" title={offer.name}>{offer.name}</h2>
          <p className="truncate text-sm text-muted">{offer.products.length ? 'Recebendo vendas' : 'Ainda sem vendas com este nome'} · Tráfego {TRAFFIC_LABEL[offer.trafficMode].toLowerCase()}</p>
          <PageLink url={offer.pageUrl} fallback={offer.adLanding} />
        </div>
        <AnalyzeOffer offer={offer} />
        <button onClick={() => setSharing(true)} className="btn"><Icon name="external" /> Compartilhar</button>
        <Link href="/ofertas" className="btn">Trocar oferta</Link>
        {editPage && (
          <a href={editPage.url} target="_blank" rel="noopener noreferrer" title={`Abrir ${editPage.site} na Hostinger`} className="btn">
            <Icon name="edit" /> Editar página <Icon name="external" className="h-3.5 w-3.5 text-muted" />
          </a>
        )}
        <button onClick={() => setEditing(true)} className="btn"><Icon name="edit" /> Editar oferta</button>
      </section>

      <div className="segmented" role="tablist" aria-label="Oferta">
        {[['config', 'Configuração'], ...(paid ? [['campanhas', 'Campanhas'], ['meta', 'Dados enviados à Meta']] : []), ['resumo', 'Resumo'], ...(offer.trafficMode !== 'paid' ? [['organico', 'Orgânico']] : []), ['refs', 'Referências']].map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} disabled={id === 'resumo' && !complete} title={id === 'resumo' && !complete ? 'Conclua as etapas para liberar' : undefined}
                  onClick={() => setTab(id)} className="segment disabled:cursor-not-allowed disabled:opacity-50">{label}</button>
        ))}
      </div>

      {tab === 'config' ? (
        <Configuration offer={offer} data={data} save={save} reload={reload} done={done} onFinish={setTab} />
      ) : tab === 'organico' ? <OrganicReport offer={offer} /> : tab === 'campanhas' && paid ? (
        <LinkCampaigns offer={offer} fixed />
      ) : tab === 'refs' ? <Refs offer={offer} /> : <Results offer={offer} view={tab} />}
      {tab === 'resumo' && <Breakeven offerId={offer.id} />}
      {tab === 'resumo' && <OfferNotes offerId={offer.id} />}

      {sharing && <ShareModal kind="offer" offerId={offer.id} month={new Date().toISOString().slice(0, 7)} onClose={() => setSharing(false)} />}
      {editing && <OfferForm offer={offer} onClose={() => setEditing(false)} onSaved={reload} onDelete={() => { setEditing(false); setRemoving(true) }} />}
      {removing && (
        <Modal title="Excluir esta oferta?" onClose={() => setRemoving(false)}>
          <p className="text-sm text-muted">O cadastro e o pixel de “{offer.name}” serão apagados e não podem ser recuperados. As vendas continuam no painel.</p>
          {error && <p role="alert" className="text-sm text-bad">{error}</p>}
          <div className="flex justify-end gap-2">
            <button onClick={() => setRemoving(false)} className="btn">Cancelar</button>
            <button onClick={() => sendOffer('DELETE', { dashboardId, id: offer.id }).then(reload).then(() => router.replace('/ofertas')).catch((e) => setError(e.message))} className="btn btn-danger">Excluir oferta</button>
          </div>
        </Modal>
      )}
    </div>
  )
}

function Configuration({ offer, data, save, reload, done, onFinish }: StepProps & { data: OffersData; reload: () => Promise<void>; done: number; onFinish: (tab: string) => void }) {
  const steps = stepsFor(offer)
  const next = steps.find((s) => !optionalStep(offer, s.id) && !stepDone(offer, s.id))?.id
  const [open, setOpen] = useState<StepId | undefined>(next)
  // Concluir uma etapa abre a seguinte.
  useEffect(() => setOpen(next), [next])
  const reachable = (i: number) => steps.slice(0, i).every((s) => optionalStep(offer, s.id) || stepDone(offer, s.id))

  return (
    <div className="space-y-5">
      <div className="card flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm md:px-5">
        <span className="font-medium">{done} de {steps.length} etapas concluídas</span>
        <span className="h-1.5 min-w-32 max-w-sm flex-1 overflow-hidden rounded-full bg-ink" aria-hidden="true"><span className="block h-full rounded-full bg-brand transition-[width]" style={{ width: `${(done / steps.length) * 100}%` }} /></span>
        <span className={`ml-auto ${next ? 'text-muted' : 'text-good'}`}>{next ? 'Conclua uma etapa para liberar a próxima' : 'Resumo liberado'}</span>
      </div>

      <ol className="space-y-3">
        {steps.map((s, i) => {
          const ok = stepDone(offer, s.id)
          const locked = !ok && !reachable(i)
          const expanded = open === s.id && !locked
          return (
            <li key={s.id} className="flex gap-4">
              <div className="hidden w-44 shrink-0 md:block" aria-hidden="true">
                <div className={`flex items-center gap-3 pt-4 text-sm ${ok ? 'text-good' : locked ? 'text-muted' : 'text-fg'}`}>
                  <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full border font-semibold ${ok ? 'border-good/60 bg-good/15' : locked ? 'border-line' : 'border-brand bg-brand/15 text-brand'}`}>{ok ? <Icon name="check" /> : i + 1}</span>
                  {s.short}
                </div>
              </div>
              <section className={`card min-w-0 flex-1 ${expanded ? '!border-brand/60' : ''} ${locked ? 'opacity-60' : ''}`}>
                <h3>
                  <button disabled={locked} aria-expanded={expanded} onClick={() => setOpen(expanded ? undefined : s.id)} className="flex w-full items-center gap-3 rounded-xl p-4 text-left disabled:cursor-not-allowed md:p-5">
                    <span className="min-w-0 flex-1"><span className="block font-semibold">{i + 1}. {TITLES[s.id][0]}{optionalStep(offer, s.id) && <span className="ml-2 text-sm font-normal text-muted">(opcional)</span>}</span><span className="block text-sm font-normal text-muted">{TITLES[s.id][1]}</span></span>
                    <span className={`tag ${ok ? 'bg-good/15 text-good' : 'bg-panel-2 text-muted'}`}>{ok ? 'Concluída' : locked ? 'Bloqueada' : optionalStep(offer, s.id) ? 'Opcional' : 'Pendente'}</span>
                    {!locked && <Icon name="chevron" className={`h-5 w-5 text-muted transition-transform ${expanded ? 'rotate-180' : ''}`} />}
                  </button>
                </h3>
                {expanded && (
                  <div className="border-t border-line p-4 md:p-5">
                    {s.id === 'pixel' && <PixelStep offer={offer} save={save} />}
                    {s.id === 'script' && <ScriptStep offer={offer} save={save} trackingDomain={data.trackingDomain} />}
                    {s.id === 'links' && <LinksStep offer={offer} save={save} />}
                    {s.id === 'utms' && <UtmsStep offer={offer} save={save} connected={data.connected} />}
                    {s.id === 'organic' && <OrganicStep offer={offer} trackingDomain={data.trackingDomain} onChange={reload} />}
                  </div>
                )}
              </section>
            </li>
          )
        })}
      </ol>

      {!next && (
        <div className="flex flex-wrap items-center gap-4 rounded-xl border border-good/40 bg-good/10 p-4 text-sm md:px-5">
          <p className="mr-auto min-w-0 basis-64">{offer.trafficMode === 'organic' ? 'Tudo concluído. Divulgue os links rastreados e acompanhe os resultados na aba Orgânico.' : 'Tudo concluído. Vincule as campanhas para o gasto delas entrar no resumo desta oferta.'}</p>
          {offer.trafficMode !== 'organic' && <button onClick={() => onFinish('campanhas')} className="btn btn-primary"><Icon name="campaigns" /> Vincular campanhas</button>}
          {offer.trafficMode !== 'paid' && <button onClick={() => onFinish('organico')} className="btn"><Icon name="link" /> Ver orgânico</button>}
          <button onClick={() => onFinish('resumo')} className="btn">Ir para o resumo</button>
        </div>
      )}
    </div>
  )
}

const TITLES: Record<StepId, [string, string]> = {
  pixel: ['Pixel e API de Conversões', 'O ID do pixel e o token desta oferta'],
  script: ['Script da página', 'Um código só: já leva o pixel da Meta desta oferta'],
  links: ['Links de checkout', 'O clique neles vai para a Meta como checkout iniciado'],
  utms: ['UTMs dos anúncios', 'Os parâmetros de URL em todos os anúncios da oferta'],
  organic: ['Links rastreados', 'Um link curto por canal: Instagram, WhatsApp e TikTok'],
}

/** Erro e espera iguais nas quatro etapas. */
function useSave(save: StepProps['save']) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run = async (patch: Record<string, unknown>) => {
    setBusy(true)
    setError('')
    try { await save(patch); return true } catch (e) { setError(errMessage(e)); return false } finally { setBusy(false) }
  }
  return { busy, run, setError, message: error && <p role="alert" className="text-sm text-bad">{error}</p> }
}

function PixelStep({ offer, save }: StepProps) {
  const { busy, run, message } = useSave(save)
  const [editing, setEditing] = useState(!offer.pixel)
  const [confirming, setConfirming] = useState(false)
  const [id, setId] = useState(offer.pixel?.id ?? '')
  const [token, setToken] = useState('')
  const [testCode, setTestCode] = useState(offer.pixel?.testCode ?? '')

  if (offer.pixel && !editing) {
    return (
      <div className="space-y-4">
        <dl className="grid gap-4 text-sm sm:grid-cols-2">
          <div><dt className="text-xs text-muted">ID do pixel</dt><dd className="mt-1 tabular-nums">{offer.pixel.id}</dd></div>
          <div><dt className="text-xs text-muted">Token da API de Conversões</dt><dd className="mt-1">{offer.pixel.tokenSuffix ? `••••••${offer.pixel.tokenSuffix}` : 'Sem token'}</dd></div>
        </dl>
        {offer.pixel.testCode && <p className="text-sm text-warn">Código de teste ligado: os eventos vão para a aba de testes da Meta. Remova quando terminar.</p>}
        {confirming && <p className="text-sm text-warn">Sem o pixel próprio, a oferta volta a usar o pixel geral da operação. O token precisará ser colado de novo.</p>}
        {message}
        <div className="flex gap-2">
          <button onClick={() => setEditing(true)} className="btn"><Icon name="edit" /> Editar</button>
          {confirming
            ? <><button disabled={busy} onClick={async () => { if (await run({ pixel: null })) { setConfirming(false); setEditing(true); setId(''); setTestCode('') } }} className="btn btn-danger">Remover mesmo assim</button><button onClick={() => setConfirming(false)} className="btn">Cancelar</button></>
            : <button onClick={() => setConfirming(true)} className="btn btn-danger">Remover</button>}
        </div>
      </div>
    )
  }
  return (
    <form onSubmit={async (e) => { e.preventDefault(); if (await run({ pixel: { id, token, testCode } })) { setToken(''); setEditing(false) } }} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="ID do pixel desta oferta" hint="Gerenciador de Eventos, Fontes de dados"><input inputMode="numeric" value={id} onChange={(e) => setId(e.target.value)} placeholder="123456789012345" className="field w-full" /></Field>
        <Field label="Token da API de Conversões" hint="Gerenciador de Eventos, Configurações, Gerar token de acesso">
          <input type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} placeholder={offer.pixel ? 'Vazio mantém o atual' : ''} className="field w-full" />
        </Field>
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer text-muted">Código de teste (opcional)</summary>
        <div className="mt-3 max-w-xs"><Field label="Código da aba Testar eventos" hint="Remova depois de testar."><input value={testCode} onChange={(e) => setTestCode(e.target.value)} placeholder="TEST12345" className="field w-full" /></Field></div>
      </details>
      {message}
      <div className="flex gap-2">
        <button disabled={busy} className="btn btn-primary">{busy ? 'Salvando...' : 'Salvar pixel'}</button>
        {offer.pixel && <button type="button" onClick={() => setEditing(false)} className="btn">Cancelar</button>}
        {optionalStep(offer, 'pixel') && !offer.pixel && (
          <button type="button" disabled={busy} onClick={() => run({ step: 'pixel', done: !offer.doneSteps.includes('pixel') })} className="btn">{offer.doneSteps.includes('pixel') ? 'Desfazer: pular' : 'Pular por enquanto'}</button>
        )}
      </div>
    </form>
  )
}

function ManualDone({ offer, step, run, busy, label }: { offer: OfferRow; step: 'script' | 'utms'; run: (p: Record<string, unknown>) => Promise<boolean>; busy: boolean; label: string }) {
  const marked = offer.doneSteps.includes(step)
  if (step === 'script' && offer.visits > 0) return null
  return <button disabled={busy} onClick={() => run({ step, done: !marked })} className={`btn ${marked ? '' : 'btn-primary'}`}>{marked ? 'Desmarcar conclusão' : label}</button>
}

function ScriptStep({ offer, save, trackingDomain }: StepProps & { trackingDomain?: string }) {
  const { dashboardId } = usePanel()
  const { busy, run, message } = useSave(save)
  const [consent, setConsent] = useState(false)
  const origin = trackingDomain ? `https://${trackingDomain}` : window.location.origin
  const local = /\/\/(localhost|127\.)/.test(origin)
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">Cole dentro da tag &lt;head&gt; da página de vendas, sem alterar nada. Não mantenha outro código base do Meta Pixel no &lt;head&gt;: o t.js já carrega o pixel com deduplicação (event_id), Advanced Matching e pré-população de checkout a partir de formulários/popups.</p>
      <CopyBox text={`<script src="${origin}/t.js" data-id="${dashboardId}" data-offer="${offer.id}"${consent ? ' data-consent="required"' : ''} defer></script>`} />
      {local && <p className="text-sm text-warn">Este código aponta para o seu computador. Copie pelo painel publicado.</p>}
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={consent} onChange={(e) => setConsent(e.target.checked)} /><span>Esperar o aviso de cookies<span className="block text-xs text-muted">Só rastreia depois que o aviso chamar Tracker.grantConsent().</span></span></label>
      <p className={`text-sm ${offer.visits ? 'text-good' : 'text-muted'}`}>{offer.visits ? `${num(offer.visits)} ${offer.visits === 1 ? 'visita registrada' : 'visitas registradas'}. O script está funcionando.` : 'Nenhuma visita registrada ainda. Abra a página uma vez e volte aqui.'}</p>
      {message}
      <ManualDone offer={offer} step="script" run={run} busy={busy} label="Já colei na página" />
    </div>
  )
}

function LinksStep({ offer, save }: StepProps) {
  const { busy, run, message } = useSave(save)
  const [links, setLinks] = useState(offer.checkoutLinks.length ? offer.checkoutLinks : [''])
  const [saved, setSaved] = useState(false)
  const set = (next: string[]) => { setLinks(next); setSaved(false) }
  return (
    <form onSubmit={async (e) => { e.preventDefault(); if (await run({ checkoutLinks: links })) setSaved(true) }} className="space-y-4">
      <p className="text-sm text-muted">Cole o link do botão de compra que está na página. Se houver mais de um plano, adicione todos.</p>
      {links.map((link, i) => (
        <div key={i} className="flex gap-2">
          <input type="url" aria-label={`Link de checkout ${i + 1}`} value={link} onChange={(e) => set(links.map((l, j) => (j === i ? e.target.value : l)))} placeholder="https://pay.hotmart.com/..." className="field min-w-0 flex-1" />
          <button type="button" aria-label={`Remover link ${i + 1}`} onClick={() => set(links.length > 1 ? links.filter((_, j) => j !== i) : [''])} className="btn px-2.5"><Icon name="close" /></button>
        </div>
      ))}
      <p className="text-xs text-muted">O que vem depois do “?” é ignorado. Mudanças podem levar 5 minutos para valer na página.</p>
      {message}
      <div className="flex flex-wrap items-center gap-2">
        <button disabled={busy} className="btn btn-primary">{busy ? 'Salvando...' : 'Salvar links'}</button>
        <button type="button" onClick={() => set([...links, ''])} className="btn"><Icon name="plus" /> Adicionar link</button>
        {saved && <span role="status" className="text-sm text-good">Links salvos</span>}
      </div>
    </form>
  )
}

function UtmsStep({ offer, save, connected }: StepProps & { connected: string[] }) {
  const { busy, run, message } = useSave(save)
  const platform = PLATFORMS.find(([id]) => id === offer.checkoutPlatform)
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">No Gerenciador de Anúncios, abra o anúncio, vá em Rastreamento e cole no campo “Parâmetros de URL”. Não mude o que está entre chaves.</p>
      <CopyBox text={URL_TEMPLATE} />
      <label className="flex flex-wrap items-center gap-3 text-sm">Meu checkout é
        <select value={offer.checkoutPlatform} disabled={busy} onChange={(e) => run({ checkoutPlatform: e.target.value })} className="field">
          <option value="">Escolha a plataforma</option>{PLATFORMS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>
      {platform && (connected.includes(platform[0])
        ? <p className="text-sm text-good">{platform[0] === 'generic' ? 'Webhook genérico conectado' : `${platform[1]} conectada`} nesta operação.</p>
        : <p className="rounded-lg border border-warn/40 bg-warn/10 px-4 py-3 text-sm">{platform[0] === 'generic' ? 'O webhook genérico' : `A ${platform[1]}`} ainda não está conectado a esta operação, então as vendas não vão chegar. <Link href="/integracoes" className="text-brand hover:underline">Conectar em Integrações</Link></p>)}
      {message}
      <ManualDone offer={offer} step="utms" run={run} busy={busy} label="Já colei nos anúncios" />
    </div>
  )
}

function Results({ offer, view }: { offer: OfferRow; view: string }) {
  const query = useQuery()
  const [data, setData] = useState<any>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    setError('')
    fetch(`/api/offers/detail?${query}&id=${offer.id}`).then(async (r) => {
      const j = await r.json()
      if (!r.ok) throw new Error(j.error)
      if (active) setData(j)
    }).catch((e) => active && setError(e?.message || 'Não foi possível carregar os dados.'))
    return () => { active = false }
  }, [query, offer.id])

  if (error) return <p role="alert" className="text-sm text-bad">{error}</p>
  if (!data) return <Loading rows={3} />
  if (view === 'meta') {
    return (
      <div className="space-y-3">
        {!offer.pixel && <p className="text-sm text-muted">Esta oferta ainda não tem pixel próprio. Cadastre na aba Configuração.</p>}
        <Table rows={data.events} empty="Nenhum evento enviado nesse período." columns={[
          { key: 'event_name', label: 'Evento', render: (r: any) => EVENT_LABELS[r.event_name] || r.event_name },
          { key: 'sent', label: 'Enviados', align: 'right', render: (r: any) => num(r.sent) },
          { key: 'pending', label: 'Na fila', align: 'right', render: (r: any) => num(r.pending) },
          { key: 'failed', label: 'Falharam', align: 'right', render: (r: any) => <span className={Number(r.failed) ? 'text-bad' : ''}>{num(r.failed)}</span> },
        ]} />
        {data.errors.map((e: any) => <p key={e.error} className="break-words text-sm text-bad">{num(e.total)}x {e.error}</p>)}
      </div>
    )
  }
  const r = data.result
  return (
    <div className="space-y-5">
      <CardGroup className={offer.trafficMode === 'organic' ? 'grid-cols-2' : 'grid-cols-2 xl:grid-cols-4'}>
        {offer.trafficMode !== 'organic' && <Card label="Lucro" value={money(r.profit, data.currency)} tone={r.profit >= 0 ? 'good' : 'bad'} />}
        <Card label="Faturamento líquido" value={money(r.revenue, data.currency)} hint={`${num(r.sales)} ${r.sales === 1 ? 'venda' : 'vendas'}`} />
        {offer.trafficMode !== 'organic' && <Card label="Investimento" value={money(r.spend, data.currency)} hint={`${num(r.campaigns)} ${r.campaigns === 1 ? 'campanha' : 'campanhas'} com gasto`} />}
        {offer.trafficMode !== 'organic' && <Card label="ROAS" value={r.roas == null ? '—' : `${ratio(r.roas)}x`} />}
        {offer.trafficMode === 'organic' && <Card label="Visitantes" value={num(data.visitors)} />}
      </CardGroup>
      <CardGroup className="grid-cols-2 sm:grid-cols-4">
        {offer.trafficMode !== 'organic' && <Card label="Visitantes" value={num(data.visitors)} />}<Card label="Checkouts" value={num(data.checkouts)} /><Card label="Vendas" value={num(r.sales)} />
        <Card label="Recusadas" value={num(r.refused)} hint={Number(r.refused || 0) > 0 ? `${money(r.refusedRevenue, data.currency)} · interesse` : 'Nenhuma no período'} tone={Number(r.refused || 0) > 0 ? 'warn' : 'neutral'} />
      </CardGroup>
      <section className="space-y-3">
        <div><h3 className="font-semibold">Teste de páginas de vendas</h3><p className="text-sm text-muted">Visitantes únicos por página (sem os parâmetros de rastreio na URL), ligados às compras pelo visitante.</p></div>
        <Table rows={data.pages || []} empty="Nenhuma visita com página de destino no período." columns={[
          { key: 'page', label: 'Página', render: (p: any) => <span className="block max-w-xs truncate sm:max-w-md" title={p.page}>{p.page}</span> },
          { key: 'visitors', label: 'Visitantes', align: 'right', render: (p: any) => num(p.visitors) },
          { key: 'icRate', label: 'Visita → checkout', align: 'right', render: (p: any) => pct(p.icRate) },
          { key: 'conversion', label: 'Conversão', align: 'right', render: (p: any) => `${pct(p.conversion)} (${num(p.buyers)})` },
          { key: 'rpv', label: 'Receita/visitante', align: 'right', render: (p: any) => money(p.rpv, data.currency) },
        ]} />
        {(data.pages || []).length === 1 && <p className="text-xs text-muted">Só uma página recebeu visitas. Mande tráfego para outra versão para comparar.</p>}
      </section>
      <AudiencePanel offer={offer.id} />
      <section className="space-y-3">
        <div><h3 className="font-semibold">Order bumps</h3><p className="text-sm text-muted">Dos {num(data.bumps?.mainOrders)} pedidos principais aprovados, quantos levaram cada bump.</p></div>
        <CardGroup className="grid-cols-3">
          <Card label="Receita de bumps" value={money(data.bumps?.bumpRevenue, data.currency)} hint={`${pct(data.bumps?.bumpShare, 0)} da receita da oferta`} />
          <Card label="Lucro de bumps" value={money(data.bumps?.bumpProfit, data.currency)} tone={(data.bumps?.bumpProfit || 0) >= 0 ? 'good' : 'bad'} />
          <Card label="Pedidos principais" value={num(data.bumps?.mainOrders)} />
        </CardGroup>
        <Table rows={(data.bumps?.bumps || []).map((b: any) => ({ ...b, id: b.name }))} empty="Nenhum order bump vendido nesse período." columns={[
          { key: 'name', label: 'Bump' },
          { key: 'orders', label: 'Pedidos', align: 'right', render: (b: any) => num(b.orders) },
          { key: 'takeRate', label: 'Taxa de adesão', align: 'right', render: (b: any) => pct(b.takeRate) },
          { key: 'revenue', label: 'Receita', align: 'right', render: (b: any) => money(b.revenue, data.currency) },
          { key: 'profit', label: 'Lucro', align: 'right', render: (b: any) => <span className={b.profit >= 0 ? 'text-good' : 'text-bad'}>{money(b.profit, data.currency)}</span> },
        ]} />
      </section>
      {!offer.products.length && !offer.pageUrl && <p className="text-sm text-warn">Nenhuma venda chegou com este nome. Confira se ele é igual ao do produto na plataforma de venda ou informe a página de vendas em Editar oferta.</p>}
    </div>
  )
}
