'use client'

import { toCsv } from '@/lib/csv'
import { parseCheckoutUrl, parsePastedSaleText } from '@/lib/manual-order-parse'
import { useEffect, useMemo, useState } from 'react'
import { cachedJson } from '../../components/cached-json'
import Icon from '../../components/icons'
import LinkSale, { undoSaleLink, type Sale } from '../../components/link-sale'
import LinkOffer from '../../components/link-offer'
import { Empty, Field, Loading, Modal, money, num, usePanel, useQuery } from '../../components/ui'
import { RecoveryBadge, RecoveryPanel } from './recovery'

const STATUS_LABEL: Record<string, { label: string; color: string }> = {
  paid: { label: 'Pago', color: 'text-good' },
  waiting_payment: { label: 'Pendente', color: 'text-warn' },
  refused: { label: 'Recusado', color: 'text-muted' },
  refunded: { label: 'Reembolso', color: 'text-bad' },
  chargedback: { label: 'Chargeback', color: 'text-bad' },
}

const SOURCE_LABEL: Record<string, string> = {
  meta: 'Facebook',
  facebook: 'Facebook',
  google: 'Google',
  tiktok: 'TikTok',
  kwai: 'Kwai',
  organic: 'Orgânico',
}

function maskEmail(email?: string | null) {
  if (!email) return '-'
  const [name, domain] = email.split('@')
  if (!domain) return email
  return `${name.slice(0, 2)}***@${domain}`
}

function fmtDate(iso?: string | null) {
  if (!iso) return '-'
  return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
}

function short(v?: string | null, n = 26) {
  if (!v) return '-'
  return v.length > n ? `${v.slice(0, n)}...` : v
}

export default function PedidosPage() {
  const query = useQuery()
  const { currency } = usePanel()
  const [status, setStatus] = useState('')
  const [origin, setOrigin] = useState('')
  const [product, setProduct] = useState('')
  const [platform, setPlatform] = useState('')
  const [campaign, setCampaign] = useState('')
  const [search, setSearch] = useState('')
  const [term, setTerm] = useState('')
  useEffect(() => { const t = window.setTimeout(() => setTerm(search.trim()), 350); return () => window.clearTimeout(t) }, [search])
  const [expanded, setExpanded] = useState<string | null>(null)
  const [rows, setRows] = useState<any[]>([])
  const [options, setOptions] = useState<any>({ products: [], platforms: [], campaigns: [], origins: [] })
  const [loading, setLoading] = useState(true)
  // Vindo de "Ultimas vendas": abre os detalhes daquela venda assim que a lista chega.
  const [target, setTarget] = useState<string | null>(null)
  useEffect(() => { setTarget(new URLSearchParams(window.location.search).get('pedido')) }, [])
  useEffect(() => {
    if (!target || loading || !rows.some((r) => r.id === target)) return
    setExpanded(target)
    setTarget(null)
    requestAnimationFrame(() => document.getElementById(`pedido-${target}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }, [target, loading, rows])

  useEffect(() => {
    if (!query) return
    const params = new URLSearchParams(query)
    if (status) params.set('status', status)
    if (origin) params.set('origin', origin)
    if (product) params.set('product', product)
    if (platform) params.set('platform', platform)
    if (campaign) params.set('campaign', campaign)
    if (term) params.set('q', term)
    params.set('limit', '300')

    let active = true
    const load = () => cachedJson(`/api/orders?${params.toString()}`, (j) => {
        if (!active) return
        setLoading(false)
        setRows(j.orders || [])
        setOptions(j.options || { products: [], platforms: [], campaigns: [], origins: [] })
      })
      .catch(() => {})
      .finally(() => { if (active) setLoading(false) })
    setLoading(true)
    void load()
    const refresh = () => { if (document.visibilityState === 'visible') void load() }
    const timer = window.setInterval(refresh, 30000)
    window.addEventListener('scaletrack:meta-sync', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      active = false
      window.clearInterval(timer)
      window.removeEventListener('scaletrack:meta-sync', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [query, status, origin, product, platform, campaign, term])

  const title = useMemo(() => {
    if (status === 'paid') return `${num(rows.length)} vendas no período`
    return `${num(rows.length)} pedidos no período`
  }, [rows.length, status])

  const [linking, setLinking] = useState('')
  const [sale, setSale] = useState<Sale | null>(null)
  const [creating, setCreating] = useState(false)
  const loose = useMemo(() => {
    const total = new Map<string, number>()
    for (const r of rows) if (!r.offer && r.main_product) total.set(r.main_product, (total.get(r.main_product) ?? 0) + 1)
    return [...total].sort((a, b) => b[1] - a[1])
  }, [rows])

  function exportCsv() {
    const headers = ['data', 'cliente', 'email', 'produto', 'valor', 'plataforma', 'origem', 'campanha', 'status']
    const body = rows.map((r) => [
      r.created_at,
      r.customer_name || '',
      r.customer_email || '',
      r.products || '',
      String((Number(r.net_cents ?? r.gross_cents ?? 0) / 100).toFixed(2)).replace('.', ','),
      r.platform || '',
      r.traffic_source || r.utm_source || '',
      r.utm_campaign || '',
      r.status || '',
    ])
    const csv = toCsv([headers, ...body])
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'vendas.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="space-y-4">
      <div className="tabs" role="tablist" aria-label="Situação">
        {[
          ['paid', 'Pagas'],
          ['', 'Todas'],
          ['waiting_payment', 'Pendentes'],
          ['refused', 'Recusados'],
          ['refunded', 'Reembolsos'],
          ['chargedback', 'Chargebacks'],
        ].map(([id, label]) => (
          <button key={label} role="tab" aria-selected={status === id} onClick={() => setStatus(id)} className="tab">{label}</button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar nome, e-mail, telefone ou código" aria-label="Buscar pedidos" className="field w-full sm:w-72" />
        <Filter value={origin} onChange={setOrigin} label="Origem" values={options.origins} />
        <Filter value={product} onChange={setProduct} label="Produto" values={options.products} />
        <Filter value={platform} onChange={setPlatform} label="Plataforma" values={options.platforms} />
        <Filter value={campaign} onChange={setCampaign} label="Campanha" values={options.campaigns} />
        <button onClick={() => setCreating(true)} className="btn btn-primary"><Icon name="plus" /> Cadastrar venda</button>
        <button onClick={exportCsv} className="btn"><Icon name="download" /> Exportar</button>
        <p role="status" className="text-sm text-muted sm:ml-auto">{title}</p>
      </div>

      {!loading && loose.length > 0 && (
        <details className="card group">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm [&::-webkit-details-marker]:hidden">
            <Icon name="alert" className="h-4 w-4 shrink-0 text-warn" /> {num(loose.length)} {loose.length === 1 ? 'produto vendido' : 'produtos vendidos'} sem oferta cadastrada<Icon name="chevron" className="ml-auto h-4 w-4 text-muted transition-transform group-open:rotate-180" />
          </summary>
          <ul className="max-h-72 divide-y divide-line/60 overflow-y-auto border-t border-line px-4 text-sm">
            {loose.map(([name, total]) => (
              <li key={name} className="flex items-center gap-3 py-2">
                <span className="min-w-0 flex-1"><span className="block truncate" title={name}>{name}</span><span className="block text-xs text-muted">{num(total)} {total === 1 ? 'pedido' : 'pedidos'}</span></span>
                <button type="button" onClick={() => setLinking(name)} className="btn">Vincular</button>
              </li>
            ))}
          </ul>
        </details>
      )}
      {sale && <LinkSale sale={sale} onClose={() => setSale(null)} />}
      {linking && <LinkOffer product={linking} onClose={() => setLinking('')} />}
      {creating && <ManualOrderModal onClose={() => setCreating(false)} />}

      {loading ? (
        <Loading rows={6} />
      ) : rows.length === 0 ? (
        <Empty>Nenhuma venda nesse período.</Empty>
      ) : (
        <div className="card overflow-hidden">
          <div className="hidden gap-4 border-b border-line px-4 py-2.5 text-xs font-medium text-muted lg:grid lg:grid-cols-[1.3fr_1.6fr_.8fr_.8fr_1.6fr_.6fr_.7fr]">
            <span>Cliente</span><span>Produto</span><span className="text-right">Valor</span><span>Plataforma</span>
            <span>Origem e campanha</span><span>Meta</span><span className="text-right">Data</span>
          </div>
          {rows.map((r) => {
            const isOpen = expanded === r.id
            return (
              <div key={r.id} id={`pedido-${r.id}`} className="scroll-mt-20 row-lazy border-b border-line/60 last:border-0">
                <button
                  onClick={() => setExpanded(isOpen ? null : r.id)}
                  aria-expanded={isOpen}
                  className="grid w-full grid-cols-2 items-start gap-x-4 gap-y-3 px-4 py-3 text-left text-sm transition-colors hover:bg-panel-2/60 lg:grid-cols-[1.3fr_1.6fr_.8fr_.8fr_1.6fr_.6fr_.7fr]"
                >
                  <Cell>
                    <div className="truncate font-medium">{r.customer_name || maskEmail(r.customer_email)}</div>
                    <div className="truncate text-xs text-muted">{maskEmail(r.customer_email)}{r.customer_country ? ` · ${r.customer_country}` : ''}</div>
                  </Cell>
                  <Cell className="order-3 lg:order-none">
                    <div className="truncate" title={r.products}>{r.products || '-'}</div>
                    {Number(r.bump_only) === 1 && <div className="text-xs text-brand">Order bump</div>}
                    {r.offer ? r.offer !== r.products && <div className="truncate text-xs text-muted" title={r.offer}>{r.offer}</div> : r.main_product && <div className="text-xs text-warn">Sem oferta cadastrada</div>}
                    <div className="truncate text-xs text-muted">{short(r.external_id)}</div>
                  </Cell>
                  <Cell className="text-right">
                    <div className="font-semibold tabular-nums">{money(r.net_cents ?? r.gross_cents, currency)}</div>
                    {r.original_currency && <div className="text-xs tabular-nums text-muted">{money(r.original_net_cents, r.original_currency)}</div>}
                    <div className={`text-xs ${STATUS_LABEL[r.status]?.color || 'text-muted'}`}>{STATUS_LABEL[r.status]?.label || r.status}</div>
                    <RecoveryBadge sent={r.recovery_sent} />
                  </Cell>
                  <Cell className="hidden lg:block">{r.platform}</Cell>
                  <Cell className="order-5 lg:order-none">
                    <div>{SOURCE_LABEL[r.traffic_source || r.utm_source] || r.traffic_source || r.utm_source || '-'}</div>
                    <div className="truncate text-xs text-muted" title={r.utm_campaign}>{r.utm_campaign?.replace(/\|\d+$/, '') || r.campaign_name || 'Sem campanha'}</div>
                  </Cell>
                  <Cell className="hidden lg:block">
                    <div>{r.capi_status === 'sent' ? <span className="text-good">Enviado</span> : r.capi_status === 'failed' ? <span className="text-bad">Falhou</span> : <span className="text-muted">-</span>}</div>
                    {!r.ic_capi_status && !Number(r.has_ic_event) && (
                      <div className="text-[11px] text-warn">sem IC</div>
                    )}
                    {r.ic_capi_status === 'failed' && (
                      <div className="text-[11px] text-bad">IC falhou</div>
                    )}
                  </Cell>
                  <Cell className="order-4 text-right tabular-nums text-muted lg:order-none">{fmtDate(r.created_at)}</Cell>
                </button>
                {r.status === 'waiting_payment' && String(r.customer_phone || '').replace(/\D/g, '').length >= 8 && <WhatsAppButton orderId={r.id} />}
                {isOpen && !r.offer && r.main_product && (
                  <div className="flex flex-wrap items-center gap-3 border-t border-line/60 bg-warn/5 px-4 py-3 text-sm">
                    <p className="mr-auto min-w-0">Este produto não está em nenhuma oferta cadastrada.</p>
                    <button type="button" onClick={() => setLinking(r.main_product)} className="btn">Vincular a uma oferta</button>
                  </div>
                )}
                {isOpen && <RecoveryPanel row={r} onSent={(sent) => setRows((all) => all.map((x) => (x.id === r.id ? { ...x, recovery_sent: sent } : x)))} />}
                {isOpen && <SaleDetails row={r} currency={currency} onLink={() => setSale({ id: r.id, product: r.main_product || r.products || 'Venda', value: r.net_cents ?? r.gross_cents })} />}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

/** Abre o WhatsApp com a mensagem pronta e o link de pagamento. O envio e manual. */
function WhatsAppButton({ orderId }: { orderId: string }) {
  const { dashboardId } = usePanel()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function open() {
    // A janela abre agora, no clique, para o navegador nao bloquear; o endereco entra quando a resposta chega.
    const win = window.open('about:blank', '_blank')
    setBusy(true); setError('')
    const res = await fetch(`/api/recovery/whatsapp?${new URLSearchParams({ dashboardId, orderId })}`).catch(() => null)
    const j = await res?.json().catch(() => null)
    setBusy(false)
    if (res?.ok && j?.url) { if (win) { win.opener = null; win.location.href = j.url } else window.location.href = j.url; return }
    win?.close()
    setError(j?.error || 'Não foi possível montar a mensagem.')
  }
  return (
    <div className="flex flex-wrap items-center justify-end gap-3 px-4 pb-3 text-sm">
      {error && <span role="alert" className="text-bad">{error}</span>}
      <button type="button" onClick={() => void open()} disabled={busy} className="btn">{busy ? 'Abrindo...' : 'WhatsApp'}</button>
    </div>
  )
}

function Filter({ value, onChange, label, values }: { value: string; onChange: (v: string) => void; label: string; values: string[] }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}
            aria-label={label} className="field w-[calc(50%-0.25rem)] sm:w-48">
      <option value="">{label}</option>
      {values.map((v) => (
        <option key={v} value={v}>{v}</option>
      ))}
    </select>
  )
}

function Cell({ className = '', children }: { className?: string; children: React.ReactNode }) {
  return <div className={`min-w-0 ${className}`}>{children}</div>
}

function SaleDetails({ row, currency, onLink }: { row: any; currency: string; onLink: () => void }) {
  const { dashboardId } = usePanel()
  const [error, setError] = useState('')
  return (
    <div className="grid md:grid-cols-3 gap-6 break-words border-t border-line/60 bg-ink/40 p-4 text-sm">
      <div className="space-y-2">
        <div className="font-medium">Cliente</div>
        <div>{row.customer_name || '-'}</div>
        {Number(row.prior_refunds) > 0 && <div><span className="tag bg-bad/15 text-bad">{Number(row.prior_refunds)} {Number(row.prior_refunds) === 1 ? 'reembolso/chargeback anterior' : 'reembolsos/chargebacks anteriores'}</span></div>}
        <div className="text-muted">{row.customer_email || '-'}</div>
        <div className="text-muted">{row.customer_phone || '-'}</div>
        <div className="text-muted">{row.customer_country || '-'}</div>
      </div>
      <div className="space-y-2">
        <div className="font-medium">Rastreamento</div>
        <Detail label="Origem" value={row.traffic_source || row.utm_source || '-'} />
        <Detail label="Campanha" value={row.campaign_name || row.utm_campaign || '-'} />
        <Detail label="Conjunto" value={row.adset_name || row.utm_medium || '-'} />
        <Detail label="Anúncio" value={row.ad_name || row.utm_content || '-'} />
        <Detail label="SCK" value={row.sck || row.visitor_id || '-'} />
        {(!row.ad_id || Number(row.manual) === 1) && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button type="button" onClick={onLink} className="btn">{Number(row.manual) ? 'Trocar anúncio' : 'Vincular a um anúncio'}</button>
            {Number(row.manual) === 1 && <button type="button" onClick={() => undoSaleLink(dashboardId, row.id).catch((e) => setError(e.message))} className="btn">Desfazer vínculo</button>}
          </div>
        )}
        {error && <p role="alert" className="text-bad">{error}</p>}
      </div>
      <div className="space-y-2">
        <div className="font-medium">Detalhes técnicos</div>
        <Detail label="IP" value={row.customer_ip || '-'} />
        <Detail label="Método" value={row.payment_method || '-'} />
        <Detail label="Bruto" value={money(row.gross_cents, currency)} />
        <Detail label="Taxa" value={money(row.gateway_fee_cents, currency)} />
        <Detail label="FBP" value={short(row.fbp, 34)} />
        <Detail label="FBC" value={short(row.fbc, 34)} />
        <CapiStatusBlock row={row} />
        <OrderInspector id={row.id} />
      </div>
    </div>
  )
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="text-muted">
      {label}: <span className="text-fg">{value}</span>
    </div>
  )
}

function CapiStatusBlock({ row }: { row: any }) {
  const { dashboardId } = usePanel()
  const [busy, setBusy] = useState('')
  const [note, setNote] = useState<{ bad?: boolean; text: string } | null>(null)
  const createdMs = Date.parse(String(row.created_at || ''))
  const within7d = Number.isFinite(createdMs) && Date.now() - createdMs <= 7 * 864e5

  const labelFor = (status?: string | null, err?: string | null, fallback = 'Não enviado') => {
    if (status === 'sent') return <span className="text-good">Enviado</span>
    if (status === 'pending' || status === 'sending') return <span className="text-warn">Na fila</span>
    if (status === 'failed') return <span className="text-bad">Falhou{err ? `: ${err}` : ''}</span>
    return <span className="text-muted">{fallback}</span>
  }

  async function recover(event: 'InitiateCheckout' | 'Purchase') {
    setBusy(event)
    setNote(null)
    const res = await fetch('/api/capi/recover', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dashboardId, orderId: row.id, events: [event] }),
    }).catch(() => null)
    const j = await res?.json().catch(() => null)
    setBusy('')
    if (!res?.ok || j?.error) {
      setNote({ bad: true, text: j?.error || 'Não foi possível enviar para a Meta.' })
      return
    }
    if (j.failed > 0) {
      setNote({ bad: true, text: `Falhou: ${(j.errors || []).join(' · ') || 'erro da Meta'}` })
    } else if (j.alreadySent > 0 && !j.sent) {
      setNote({ text: 'Já havia sido enviado para a Meta.' })
    } else {
      setNote({ text: `${event === 'InitiateCheckout' ? 'IC' : 'Compra'} enviado para a Meta!` })
    }
    window.dispatchEvent(new Event('scaletrack:meta-sync'))
  }

  return (
    <div className="space-y-1.5 border-t border-line/60 pt-2">
      <div className="text-muted">CAPI Compra: {labelFor(row.capi_status, row.capi_error)}</div>
      <div className="text-muted">
        CAPI Checkout (IC): {row.ic_capi_status ? labelFor(row.ic_capi_status, row.ic_capi_error) : Number(row.has_ic_event) ? <span className="text-warn">Só no painel (sem envio CAPI)</span> : <span className="text-muted">Não marcado</span>}
      </div>
      {within7d && (row.ic_capi_status !== 'sent' || (row.status === 'paid' && row.capi_status !== 'sent')) && (
        <div className="flex flex-wrap gap-2 pt-1">
          {row.ic_capi_status !== 'sent' && (
            <button type="button" disabled={!!busy} onClick={() => void recover('InitiateCheckout')} className="btn">
              {busy === 'InitiateCheckout' ? 'Enviando IC...' : 'Enviar IC para a Meta'}
            </button>
          )}
          {row.status === 'paid' && row.capi_status !== 'sent' && (
            <button type="button" disabled={!!busy} onClick={() => void recover('Purchase')} className="btn">
              {busy === 'Purchase' ? 'Enviando compra...' : 'Enviar Compra para a Meta'}
            </button>
          )}
        </div>
      )}
      {note && <p role="status" className={`text-xs ${note.bad ? 'text-bad' : 'text-good'}`}>{note.text}</p>}
    </div>
  )
}

function OrderInspector({ id }: { id: string }) {
  const { dashboardId } = usePanel()
  const [raw, setRaw] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const [copied, setCopied] = useState(false)

  async function show() {
    if (raw !== null) return setRaw(null)
    const res = await fetch(`/api/orders/inspect?dashboardId=${dashboardId}&id=${id}`).catch(() => null)
    const j = await res?.json().catch(() => null)
    if (!res?.ok) return setNote(j?.error || 'Não foi possível carregar.')
    setRaw(j.raw || '(vazio)')
  }
  async function reprocess() {
    setBusy(true)
    setNote('')
    const res = await fetch('/api/orders/inspect', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dashboardId, id }) }).catch(() => null)
    const j = await res?.json().catch(() => null)
    setBusy(false)
    setNote(res?.ok ? 'Reprocessado. Atualize a lista para ver a atribuição.' : j?.error || 'Não foi possível reprocessar.')
    if (res?.ok) window.dispatchEvent(new Event('scaletrack:meta-sync'))
  }
  return (
    <div className="space-y-2 pt-2">
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={show} className="btn">{raw === null ? 'Ver JSON original' : 'Ocultar JSON'}</button>
        <button type="button" disabled={busy} onClick={reprocess} className="btn">{busy ? 'Reprocessando...' : 'Reprocessar'}</button>
      </div>
      {note && <p role="status" className="text-xs text-muted">{note}</p>}
      {raw !== null && (
        <div className="space-y-1">
          <button type="button" onClick={() => { void navigator.clipboard.writeText(raw).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1500) }) }} className="btn">{copied ? 'Copiado' : 'Copiar'}</button>
          <pre className="max-h-72 overflow-auto rounded-md bg-ink p-2 text-xs">{raw}</pre>
        </div>
      )}
    </div>
  )
}

function defaultNowLocal() {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function ManualOrderModal({ onClose }: { onClose: () => void }) {
  const { dashboardId } = usePanel()
  const [rawText, setRawText] = useState('')
  const [platform, setPlatform] = useState('cakto')
  const [externalId, setExternalId] = useState('')
  const [status, setStatus] = useState<'paid' | 'waiting_payment'>('paid')
  const [productName, setProductName] = useState('')
  const [gross, setGross] = useState('')
  const [net, setNet] = useState('')
  const [fee, setFee] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('pix')
  const [installments, setInstallments] = useState('1')
  const [createdAtLocal, setCreatedAtLocal] = useState(defaultNowLocal)
  const [customerName, setCustomerName] = useState('')
  const [customerEmail, setCustomerEmail] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [customerDoc, setCustomerDoc] = useState('')
  const [checkoutUrl, setCheckoutUrl] = useState('')
  const [sendToMeta, setSendToMeta] = useState(true)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ bad?: boolean; text: string } | null>(null)

  const parsedUrl = useMemo(() => parseCheckoutUrl(checkoutUrl), [checkoutUrl])
  const hasTracking = Boolean(parsedUrl.utms.utm_campaign || parsedUrl.clickIds.fbclid || parsedUrl.visitorId)

  function applyParsed(text: string) {
    const p = parsePastedSaleText(text)
    if (p.platform) setPlatform(p.platform)
    if (p.externalId) setExternalId(p.externalId)
    if (p.status) setStatus(p.status)
    if (p.productName) setProductName(p.productName)
    if (p.gross) setGross(p.gross)
    if (p.net) setNet(p.net)
    if (p.fee) setFee(p.fee)
    if (p.paymentMethod) setPaymentMethod(p.paymentMethod)
    if (p.installments) setInstallments(p.installments)
    if (p.createdAtLocal) setCreatedAtLocal(p.createdAtLocal)
    if (p.customerName) setCustomerName(p.customerName)
    if (p.customerEmail) setCustomerEmail(p.customerEmail)
    if (p.customerPhone) setCustomerPhone(p.customerPhone)
    if (p.customerDoc) setCustomerDoc(p.customerDoc)
    if (p.checkoutUrl) setCheckoutUrl(p.checkoutUrl)
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setMsg(null)
    const res = await fetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        dashboardId,
        platform,
        externalId,
        status,
        productName,
        gross,
        net,
        fee,
        paymentMethod,
        installments,
        createdAtLocal,
        customerName,
        customerEmail,
        customerPhone,
        customerDoc,
        checkoutUrl,
        sendToMeta,
      }),
    }).catch(() => null)
    const j = await res?.json().catch(() => null)
    setBusy(false)
    if (!res?.ok || j?.error) {
      setMsg({ bad: true, text: j?.error || 'Não foi possível cadastrar a venda.' })
      return
    }
    const capi = j.capi
    let detail = 'Venda cadastrada no painel.'
    if (sendToMeta && capi) {
      if (capi.error) detail += ` Meta: ${capi.error}`
      else if (capi.failed > 0) detail += ` Meta falhou: ${(capi.errors || []).join(' · ')}`
      else detail += ` Meta: ${capi.sent || 0} evento(s) enviado(s)${capi.alreadySent ? `, ${capi.alreadySent} já enviado(s)` : ''}.`
    }
    setMsg({ bad: Boolean(capi?.error || capi?.failed > 0), text: `${detail} Ajuste o filtro de período (ex.: 3 dias) para vê-la na lista.` })
    window.dispatchEvent(new Event('scaletrack:meta-sync'))
  }

  return (
    <Modal wide title="Cadastrar venda manual" description="Cole o resumo da venda da Cakto para preencher tudo em 1 clique, gravar no faturamento e enviar IC + Compra para a Meta." onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div className="space-y-2 rounded-lg border border-line bg-ink/40 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium">Colar texto da venda (Cakto)</span>
            <button type="button" onClick={() => applyParsed(rawText)} disabled={!rawText.trim()} className="btn py-1 text-xs">
              Preencher campos
            </button>
          </div>
          <textarea
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            onPaste={(e) => {
              const pasted = e.clipboardData.getData('text')
              if (pasted && !externalId) window.setTimeout(() => applyParsed(pasted), 0)
            }}
            rows={4}
            placeholder="Cole aqui o texto copiado da tela de detalhes da venda na Cakto..."
            className="field h-auto min-h-20 w-full py-2 text-xs"
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Plataforma">
            <select value={platform} onChange={(e) => setPlatform(e.target.value)} className="field w-full">
              <option value="cakto">Cakto</option>
              <option value="hotmart">Hotmart</option>
              <option value="kiwify">Kiwify</option>
              <option value="wiapy">Wiapy</option>
              <option value="lowify">Lowify</option>
              <option value="kirvano">Kirvano</option>
              <option value="generic">Outra</option>
            </select>
          </Field>
          <Field label="ID da venda">
            <input value={externalId} onChange={(e) => setExternalId(e.target.value)} placeholder="Ex: 5r37WZg" className="field w-full" required />
          </Field>
          <Field label="Status">
            <select value={status} onChange={(e) => setStatus(e.target.value as 'paid' | 'waiting_payment')} className="field w-full">
              <option value="paid">Pago</option>
              <option value="waiting_payment">Pendente</option>
            </select>
          </Field>
        </div>

        <Field label="Produto">
          <input value={productName} onChange={(e) => setProductName(e.target.value)} placeholder="Nome do produto" className="field w-full" required />
        </Field>

        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Valor pago / bruto (R$)">
            <input inputMode="decimal" value={gross} onChange={(e) => setGross(e.target.value)} placeholder="19,90" className="field w-full" />
          </Field>
          <Field label="Valor líquido (R$)">
            <input inputMode="decimal" value={net} onChange={(e) => setNet(e.target.value)} placeholder="15,48" className="field w-full" />
          </Field>
          <Field label="Taxa (R$)">
            <input inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} placeholder="3,43" className="field w-full" />
          </Field>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Método">
            <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} className="field w-full">
              <option value="pix">PIX</option>
              <option value="credit_card">Cartão de crédito</option>
              <option value="boleto">Boleto</option>
            </select>
          </Field>
          <Field label="Parcelas">
            <input inputMode="numeric" value={installments} onChange={(e) => setInstallments(e.target.value.replace(/\D/g, ''))} className="field w-full" />
          </Field>
          <Field label="Data e hora da venda">
            <input type="datetime-local" value={createdAtLocal} onChange={(e) => setCreatedAtLocal(e.target.value)} className="field w-full" required />
          </Field>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Nome">
            <input value={customerName} onChange={(e) => setCustomerName(e.target.value)} className="field w-full" />
          </Field>
          <Field label="E-mail">
            <input type="email" value={customerEmail} onChange={(e) => setCustomerEmail(e.target.value)} className="field w-full" />
          </Field>
          <Field label="Telefone">
            <input value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} className="field w-full" />
          </Field>
          <Field label="CPF / CNPJ">
            <input value={customerDoc} onChange={(e) => setCustomerDoc(e.target.value)} className="field w-full" />
          </Field>
        </div>

        <Field label="URL do Checkout (opcional, traz UTMs, fbclid e rt_vid)">
          <input type="url" value={checkoutUrl} onChange={(e) => setCheckoutUrl(e.target.value)} placeholder="https://pay.cakto.com.br/..." className="field w-full" />
          {hasTracking && (
            <span className="block text-xs text-good">
              Rastreamento detectado: {[parsedUrl.utms.utm_campaign && 'UTM campanha', parsedUrl.clickIds.fbclid && 'fbclid', parsedUrl.visitorId && 'rt_vid'].filter(Boolean).join(' · ')}
            </span>
          )}
        </Field>

        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={sendToMeta} onChange={(e) => setSendToMeta(e.target.checked)} />
          Enviar IC + Compra para a Meta (se dentro de 7 dias)
        </label>

        {msg && <p role="status" className={`text-xs ${msg.bad ? 'text-bad' : 'text-good'}`}>{msg.text}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn">Fechar</button>
          <button type="submit" disabled={busy} className="btn btn-primary">{busy ? 'Salvando...' : 'Cadastrar venda'}</button>
        </div>
      </form>
    </Modal>
  )
}
