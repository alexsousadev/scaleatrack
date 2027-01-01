'use client'

import { useCallback, useEffect, useState } from 'react'
import { errMessage } from '@/lib/errors'
import { CHANNELS, CHANNEL_LABEL, PLACEMENTS_BY_CHANNEL, shortUrl, type Channel } from '@/lib/organic/organic-links'
import Icon, { type IconName } from '../../components/ui/icons'
import { Field, Loading, Table, money, num, pct, usePanel, useQuery } from '../../components/ui/ui'
import type { OfferRow } from './shared'

type Link = {
  id: string; channel: Channel; placement: string; campaign: string; slug: string; targetUrl: string; archived: boolean
  clicks: number; visits: number; checkouts: number; sales: number; revenue: number; conversion: number | null
}
type ChannelRow = { channel: Channel; links: number; clicks: number; visits: number; checkouts: number; sales: number; revenue: number; conversion: number | null }
type Data = { currency: string; links: Link[]; channels: ChannelRow[] }

const CHANNEL_ICON: Partial<Record<Channel, IconName>> = { instagram: 'instagram', whatsapp: 'whatsapp', tiktok: 'tiktok' }
const ChannelTag = ({ channel }: { channel: Channel }) => (
  <span className="inline-flex items-center gap-2"><Icon name={CHANNEL_ICON[channel] ?? 'link'} className="h-4 w-4 text-muted" />{CHANNEL_LABEL[channel] ?? channel}</span>
)

function useOrganic(offerId: string) {
  const query = useQuery()
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/organic?${query}&offerId=${offerId}`)
      const j = await res.json()
      if (!res.ok) throw new Error(j.error)
      setData(j)
      setError('')
    } catch (e) { setError(errMessage(e)) }
  }, [query, offerId])
  useEffect(() => { void load() }, [load])
  return { data, error, load }
}

/** Resumo orgânico: por canal e por link. Sem investimento, então sem ROAS nem CPA. */
export function OrganicReport({ offer }: { offer: OfferRow }) {
  const { data, error } = useOrganic(offer.id)
  if (error) return <p role="alert" className="text-sm text-bad">{error}</p>
  if (!data) return <Loading rows={3} />
  const cols = (first: { key: string; label: string; render: (r: any) => React.ReactNode }) => [
    first,
    { key: 'clicks', label: 'Cliques', align: 'right' as const, render: (r: any) => num(r.clicks) },
    { key: 'visits', label: 'Visitas', align: 'right' as const, render: (r: any) => num(r.visits) },
    { key: 'checkouts', label: 'Checkouts iniciados', align: 'right' as const, render: (r: any) => num(r.checkouts) },
    { key: 'sales', label: 'Vendas', align: 'right' as const, render: (r: any) => num(r.sales) },
    { key: 'revenue', label: 'Faturamento', align: 'right' as const, render: (r: any) => money(r.revenue, data.currency) },
    { key: 'conversion', label: 'Conversão', align: 'right' as const, render: (r: any) => pct(r.conversion) },
  ]
  return (
    <div className="space-y-5">
      <section className="space-y-3">
        <div><h3 className="font-semibold">Por canal</h3><p className="text-sm text-muted">Visitas e vendas que chegaram pelos links rastreados. Conversão é vendas sobre visitas.</p></div>
        <Table rows={data.channels.map((c) => ({ ...c, id: c.channel }))} empty="Nenhum link rastreado ainda. Crie na aba Configuração." columns={cols({ key: 'channel', label: 'Canal', render: (r) => <ChannelTag channel={r.channel} /> })} />
      </section>
      <section className="space-y-3">
        <h3 className="font-semibold">Por link</h3>
        <Table rows={data.links} empty="Nenhum link rastreado ainda." columns={cols({
          key: 'link', label: 'Link',
          render: (r) => <span className="block max-w-xs truncate" title={`${r.campaign} · ${r.placement}`}><ChannelTag channel={r.channel} /> <span className="text-muted">· {r.placement} · {r.campaign}</span></span>,
        })} />
      </section>
    </div>
  )
}

async function qrDownload(url: string, name: string) {
  const QRCode = (await import('qrcode')).default
  const href = await QRCode.toDataURL(url, { width: 640, margin: 2 })
  const a = document.createElement('a')
  a.href = href
  a.download = `qr-${name}.png`
  a.click()
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  return <button type="button" aria-label="Copiar link" className="btn px-2.5" onClick={() => navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) })}>{copied ? 'Copiado' : <Icon name="copy" />}</button>
}

/** Etapa "Links rastreados": cria links curtos por canal e lista os que existem. */
export function OrganicStep({ offer, trackingDomain, onChange }: { offer: OfferRow; trackingDomain?: string; onChange: () => Promise<void> }) {
  const { dashboardId } = usePanel()
  const { data, error: loadError, load } = useOrganic(offer.id)
  const origin = trackingDomain ? `https://${trackingDomain}` : window.location.origin
  const pages = [...new Set([offer.pageUrl, offer.adLanding, ...offer.checkoutLinks].filter(Boolean))]
  const [channel, setChannel] = useState<Channel>('instagram')
  const [placement, setPlacement] = useState(PLACEMENTS_BY_CHANNEL.instagram[0])
  const [campaign, setCampaign] = useState('')
  const [target, setTarget] = useState(pages[0] ?? '')
  const [custom, setCustom] = useState(pages.length === 0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function send(method: 'POST' | 'PATCH', body: Record<string, unknown>) {
    const res = await fetch('/api/organic', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dashboardId, ...body }) }).catch(() => null)
    const j = await res?.json().catch(() => ({}))
    if (!res?.ok) throw new Error(j?.error || 'Não foi possível salvar. Tente novamente.')
  }
  async function run(fn: () => Promise<void>) {
    setBusy(true)
    setError('')
    try { await fn(); await load(); await onChange() } catch (e) { setError(errMessage(e)) } finally { setBusy(false) }
  }

  return (
    <div className="space-y-5">
      <form onSubmit={(e) => { e.preventDefault(); void run(async () => { await send('POST', { offerId: offer.id, channel, placement, campaign, targetUrl: target }); setCampaign('') }) }} className="space-y-4">
        <p className="text-sm text-muted">Crie um link curto para cada lugar onde você divulga. Ele leva à página com as UTMs certas e conta os cliques.</p>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Canal">
            <select value={channel} onChange={(e) => { const c = e.target.value as Channel; setChannel(c); setPlacement(PLACEMENTS_BY_CHANNEL[c][0]) }} className="field w-full">
              {CHANNELS.map((c) => <option key={c} value={c}>{CHANNEL_LABEL[c]}</option>)}
            </select>
          </Field>
          <Field label="Onde o link fica">
            {channel === 'outro'
              ? <input value={placement} onChange={(e) => setPlacement(e.target.value)} maxLength={30} className="field w-full" />
              : <select value={placement} onChange={(e) => setPlacement(e.target.value)} className="field w-full">{PLACEMENTS_BY_CHANNEL[channel].map((p) => <option key={p} value={p}>{p}</option>)}</select>}
          </Field>
          <Field label="Campanha" hint="Nome livre, ex: lançamento-março">
            <input value={campaign} onChange={(e) => setCampaign(e.target.value)} maxLength={60} placeholder="lancamento-marco" className="field w-full" />
          </Field>
        </div>
        <Field label="Página de destino">
          {pages.length > 0 && (
            <select value={custom ? '' : target} onChange={(e) => { setCustom(!e.target.value); setTarget(e.target.value) }} className="field mb-2 w-full">
              {pages.map((p) => <option key={p} value={p}>{p}</option>)}
              <option value="">Outro endereço</option>
            </select>
          )}
          {custom && <input type="url" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="https://seusite.com/oferta" className="field w-full" />}
        </Field>
        {(error || loadError) && <p role="alert" className="text-sm text-bad">{error || loadError}</p>}
        <button disabled={busy} className="btn btn-primary"><Icon name="plus" /> {busy ? 'Criando...' : 'Criar link'}</button>
      </form>

      {!data ? !loadError && <Loading rows={2} /> : data.links.length === 0 ? (
        <p className="text-sm text-muted">Nenhum link criado ainda. O primeiro conclui esta etapa.</p>
      ) : (
        <ul className="divide-y divide-line/60 rounded-lg border border-line text-sm">
          {data.links.map((l) => {
            const short = shortUrl(origin, l.slug)
            return (
              <li key={l.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 p-3">
                <span className="min-w-0 basis-56 flex-1">
                  <span className="block font-medium"><ChannelTag channel={l.channel} /></span>
                  <span className="block truncate text-xs text-muted" title={l.targetUrl}>{l.placement} · {l.campaign}</span>
                </span>
                <code className="min-w-0 max-w-full break-all text-xs">{short}</code>
                <CopyButton text={short} />
                <span className="text-xs text-muted tabular-nums">{num(l.clicks)} {l.clicks === 1 ? 'clique' : 'cliques'} · {num(l.visits)} visitas · {num(l.sales)} vendas · {money(l.revenue, data.currency)}</span>
                <button type="button" onClick={() => qrDownload(short, l.slug).catch((e) => setError(errMessage(e)))} className="btn">QR code</button>
                <button type="button" disabled={busy} onClick={() => run(() => send('PATCH', { id: l.id, archived: true }))} className="btn">Arquivar</button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
