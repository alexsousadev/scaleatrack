'use client'

import { extractAdTargetsFromDraft, parseCheckoutUrl, parsePastedSaleText } from '@/lib/orders/manual-order-parse'
import type { Utms } from '@/lib/tracking/utm'
import { useEffect, useMemo, useState } from 'react'
import { clearCachedJson } from '../ui/cached-json'
import { Field, Modal, usePanel } from '../ui/ui'

type CampaignOption = {
  id: string
  name: string
  accountId: string
  status: string | null
  offer: string | null
}

type AdsetOption = {
  id: string
  name: string
  status: string | null
  ads: { id: string; name: string; status: string | null }[]
}

export type ManualOrderSaved = {
  orderId: string
  status: 'paid' | 'waiting_payment'
  createdAtLocal: string
  campaignName: string | null
  adName: string | null
}

function defaultNowLocal() {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

const statusTag = (s: string | null) => (s === 'ACTIVE' ? 'ativa' : s === 'ARCHIVED' || s === 'DELETED' ? 'arquivada' : 'pausada')

export default function ManualOrderModal({
  onClose,
  onSaved,
}: {
  onClose: () => void
  onSaved?: (saved: ManualOrderSaved) => void
}) {
  const { dashboardId, from, to, setRange } = usePanel()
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
  const [pastedUtms, setPastedUtms] = useState<Utms | null>(null)
  const [sendToMeta, setSendToMeta] = useState(true)

  const [campaigns, setCampaigns] = useState<CampaignOption[]>([])
  const [accounts, setAccounts] = useState<Record<string, string>>({})
  const [campaignSearch, setCampaignSearch] = useState('')
  const [campaignId, setCampaignId] = useState('')
  const [adsets, setAdsets] = useState<AdsetOption[]>([])
  const [adsetId, setAdsetId] = useState('')
  const [adId, setAdId] = useState('')
  const [manualOverride, setManualOverride] = useState(false)
  const [loadingCampaigns, setLoadingCampaigns] = useState(true)
  const [loadingAdsets, setLoadingAdsets] = useState(false)

  const [busy, setBusy] = useState(false)
  const [savedOk, setSavedOk] = useState(false)
  const [msg, setMsg] = useState<{ bad?: boolean; text: string } | null>(null)

  useEffect(() => {
    if (!dashboardId) return
    let active = true
    setLoadingCampaigns(true)
    fetch(`/api/offers/links?dashboardId=${encodeURIComponent(dashboardId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!active || !j) return
        setCampaigns((j.campaigns || []) as CampaignOption[])
        setAccounts(Object.fromEntries(((j.accounts || []) as { id: string; name?: string }[]).map((a) => [String(a.id), String(a.name || a.id)])))
      })
      .catch(() => {})
      .finally(() => { if (active) setLoadingCampaigns(false) })
    return () => { active = false }
  }, [dashboardId])

  useEffect(() => {
    if (!dashboardId || !campaignId) {
      setAdsets([])
      setLoadingAdsets(false)
      return
    }
    let active = true
    setLoadingAdsets(true)
    fetch(`/api/offers/links?${new URLSearchParams({ dashboardId, campaignId })}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!active) return
        setAdsets((j?.adsets || []) as AdsetOption[])
      })
      .catch(() => { if (active) setAdsets([]) })
      .finally(() => { if (active) setLoadingAdsets(false) })
    return () => { active = false }
  }, [dashboardId, campaignId])

  const targets = useMemo(() => extractAdTargetsFromDraft({ checkoutUrl, utms: pastedUtms }), [checkoutUrl, pastedUtms])
  const parsedUrl = useMemo(() => parseCheckoutUrl(checkoutUrl), [checkoutUrl])
  const hasTracking = Boolean(targets.utms.utm_campaign || targets.clickIds.fbclid || targets.visitorId || targets.campaignName)

  // Auto-seleciona campanha a partir das UTMs ou texto colado enquanto usuario nao sobrescrever.
  useEffect(() => {
    if (manualOverride || !campaigns.length) return
    const byId = targets.campaignId ? campaigns.find((c) => c.id === targets.campaignId) : undefined
    const byName = !byId && targets.campaignName
      ? campaigns.find((c) => c.name.trim().toLowerCase() === targets.campaignName!.trim().toLowerCase())
      : undefined
    const match = byId ?? byName
    if (match && match.id !== campaignId) {
      setCampaignId(match.id)
      setAdsetId('')
      setAdId('')
    }
  }, [manualOverride, campaigns, targets.campaignId, targets.campaignName, campaignId])

  // Auto-seleciona conjunto e anuncio quando os conjuntos da campanha carregam.
  useEffect(() => {
    if (manualOverride || !campaignId || !adsets.length) return
    const allAds = adsets.flatMap((s) => s.ads.map((a) => ({ ...a, adsetId: s.id })))
    const adById = targets.adId ? allAds.find((a) => a.id === targets.adId) : undefined
    const adByName = !adById && targets.adName
      ? allAds.find((a) => a.name.trim().toLowerCase() === targets.adName!.trim().toLowerCase())
      : undefined
    const matchedAd = adById ?? adByName
    if (matchedAd) {
      setAdsetId(matchedAd.adsetId)
      setAdId(matchedAd.id)
      return
    }
    const setById = targets.adsetId ? adsets.find((s) => s.id === targets.adsetId) : undefined
    const setByName = !setById && targets.adsetName
      ? adsets.find((s) => s.name.trim().toLowerCase() === targets.adsetName!.trim().toLowerCase())
      : undefined
    if (setById ?? setByName) setAdsetId((setById ?? setByName)!.id)
  }, [manualOverride, campaignId, adsets, targets.adId, targets.adName, targets.adsetId, targets.adsetName])

  const filteredCampaigns = useMemo(() => {
    const q = campaignSearch.trim().toLowerCase()
    const base = !q
      ? campaigns
      : campaigns.filter((c) => [c.name, c.id, c.offer, accounts[c.accountId]].some((v) => String(v || '').toLowerCase().includes(q)))
    if (campaignId && !base.some((c) => c.id === campaignId)) {
      const selected = campaigns.find((c) => c.id === campaignId)
      if (selected) return [selected, ...base]
    }
    return base
  }, [campaigns, accounts, campaignSearch, campaignId])

  const flatAds = useMemo(() => {
    const list = adsets.flatMap((s) => s.ads.map((a) => ({ ...a, adsetId: s.id, adsetName: s.name })))
    return adsetId ? list.filter((a) => a.adsetId === adsetId) : list
  }, [adsets, adsetId])

  const selectedCampaign = campaigns.find((c) => c.id === campaignId) ?? null
  const selectedAdset = adsets.find((s) => s.id === adsetId) ?? null
  const selectedAd = adsets.flatMap((s) => s.ads).find((a) => a.id === adId) ?? null

  function resetFields() {
    setRawText('')
    setPlatform('cakto')
    setExternalId('')
    setStatus('paid')
    setProductName('')
    setGross('')
    setNet('')
    setFee('')
    setPaymentMethod('pix')
    setInstallments('1')
    setCreatedAtLocal(defaultNowLocal())
    setCustomerName('')
    setCustomerEmail('')
    setCustomerPhone('')
    setCustomerDoc('')
    setCheckoutUrl('')
    setPastedUtms(null)
    setCampaignSearch('')
    setCampaignId('')
    setAdsetId('')
    setAdId('')
    setManualOverride(false)
    setSavedOk(false)
    setMsg(null)
  }

  function applyParsed(text: string) {
    const p = parsePastedSaleText(text)
    setPlatform(p.platform || 'cakto')
    setExternalId(p.externalId || '')
    setStatus(p.status || 'paid')
    setProductName(p.productName || '')
    setGross(p.gross || '')
    setNet(p.net || '')
    setFee(p.fee || '')
    setPaymentMethod(p.paymentMethod || 'pix')
    setInstallments(p.installments || '1')
    setCreatedAtLocal(p.createdAtLocal || defaultNowLocal())
    setCustomerName(p.customerName || '')
    setCustomerEmail(p.customerEmail || '')
    setCustomerPhone(p.customerPhone || '')
    setCustomerDoc(p.customerDoc || '')
    setCheckoutUrl(p.checkoutUrl || '')
    setPastedUtms(p.utms || null)
    setCampaignId('')
    setAdsetId('')
    setAdId('')
    setManualOverride(false)
    setSavedOk(false)
    setMsg(null)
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
        utms: pastedUtms,
        campaignId: campaignId || null,
        adsetId: adsetId || null,
        adId: adId || null,
        sendToMeta,
      }),
    }).catch(() => null)
    const j = await res?.json().catch(() => null)
    setBusy(false)
    if (!res?.ok || j?.error) {
      setMsg({ bad: true, text: j?.error || 'Não foi possível cadastrar a venda.' })
      return
    }

    clearCachedJson()
    const saleDay = createdAtLocal.slice(0, 10)
    if (/^\d{4}-\d{2}-\d{2}$/.test(saleDay) && (saleDay < from || saleDay > to)) {
      setRange(saleDay < from ? saleDay : from, saleDay > to ? saleDay : to)
    }
    window.dispatchEvent(new Event('scaletrack:meta-sync'))
    onSaved?.({
      orderId: String(j.orderId),
      status,
      createdAtLocal,
      campaignName: j.campaignName ?? null,
      adName: j.adName ?? null,
    })

    const parts = ['Venda cadastrada em Vendas.']
    if (j.campaignName || j.campaignId) {
      parts.push(`Campanha: ${j.campaignName || j.campaignId}${j.adName ? ` · Anúncio: ${j.adName}` : ''}.`)
    } else {
      parts.push('Atenção: venda salva sem campanha conectada.')
    }
    const capi = j.capi
    if (sendToMeta && capi) {
      if (capi.error) parts.push(`Meta: ${capi.error}`)
      else if (capi.failed > 0) parts.push(`Meta falhou: ${(capi.errors || []).join(' · ')}`)
      else parts.push(`Meta: ${capi.sent || 0} evento(s) enviado(s)${capi.alreadySent ? `, ${capi.alreadySent} já enviado(s)` : ''}.`)
    }
    setSavedOk(true)
    setMsg({ bad: Boolean(capi?.error || capi?.failed > 0), text: parts.join(' ') })
  }

  return (
    <Modal
      wide
      title="Cadastrar venda manual"
      description="Cole o resumo da venda da Cakto para preencher tudo, conectar à campanha/anúncio e enviar IC + Compra para a Meta."
      onClose={onClose}
    >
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
              if (pasted) window.setTimeout(() => applyParsed(pasted), 0)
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
              <option value="xpag">XPag</option>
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
              Rastreamento detectado: {[
                (targets.utms.utm_campaign || targets.campaignName) && 'UTM campanha',
                parsedUrl.clickIds.fbclid && 'fbclid',
                parsedUrl.visitorId && 'rt_vid',
              ].filter(Boolean).join(' · ')}
            </span>
          )}
        </Field>

        <div className="space-y-3 rounded-lg border border-line bg-ink/40 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium">Campanha e anúncio (Meta)</span>
            {loadingCampaigns && <span className="text-xs text-muted">Carregando campanhas...</span>}
          </div>

          <input
            type="search"
            value={campaignSearch}
            onChange={(e) => setCampaignSearch(e.target.value)}
            placeholder="Buscar campanha, oferta ou conta"
            aria-label="Buscar campanha"
            className="field w-full text-xs"
          />

          <Field label="Campanha">
            <select
              value={campaignId}
              onChange={(e) => {
                setManualOverride(true)
                setCampaignId(e.target.value)
                setAdsetId('')
                setAdId('')
              }}
              className="field w-full"
            >
              <option value="">Automático pelas UTMs / Sem campanha</option>
              {filteredCampaigns.map((c) => {
                const detail = [c.offer || accounts[c.accountId], statusTag(c.status)].filter(Boolean).join(' · ')
                return (
                  <option key={c.id} value={c.id}>
                    {c.name}{detail ? ` (${detail})` : ''}
                  </option>
                )
              })}
            </select>
          </Field>

          {campaignId && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Conjunto (opcional)">
                <select
                  value={adsetId}
                  disabled={loadingAdsets}
                  onChange={(e) => {
                    const nextSet = e.target.value
                    setManualOverride(true)
                    setAdsetId(nextSet)
                    if (nextSet && adId) {
                      const belongs = adsets.find((s) => s.id === nextSet)?.ads.some((a) => a.id === adId)
                      if (!belongs) setAdId('')
                    }
                  }}
                  className="field w-full"
                >
                  <option value="">{loadingAdsets ? 'Carregando conjuntos...' : 'Sem conjunto específico'}</option>
                  {adsets.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({statusTag(s.status)})
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Anúncio (opcional)">
                <select
                  value={adId}
                  disabled={loadingAdsets}
                  onChange={(e) => {
                    const nextAd = e.target.value
                    setManualOverride(true)
                    setAdId(nextAd)
                    if (nextAd) {
                      const parent = adsets.find((s) => s.ads.some((a) => a.id === nextAd))
                      if (parent) setAdsetId(parent.id)
                    }
                  }}
                  className="field w-full"
                >
                  <option value="">{loadingAdsets ? 'Carregando anúncios...' : 'Sem anúncio específico'}</option>
                  {flatAds.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({statusTag(a.status)})
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          )}

          {selectedCampaign ? (
            <p className="text-xs text-good">
              Conectada: {[selectedCampaign.name, selectedAdset?.name, selectedAd?.name].filter(Boolean).join(' → ')}
              {selectedCampaign.offer ? ` · Oferta: ${selectedCampaign.offer}` : ''}
              {accounts[selectedCampaign.accountId] ? ` · Conta: ${accounts[selectedCampaign.accountId]}` : ''}
            </p>
          ) : (targets.campaignId || targets.campaignName) && !loadingCampaigns ? (
            <p className="text-xs text-warn">
              Campanha das UTMs ({targets.campaignName || targets.campaignId}) não encontrada nas campanhas sincronizadas — selecione manualmente ou sincronize a conta.
            </p>
          ) : (
            <p className="text-xs text-muted">
              Cole o texto da Cakto ou escolha a campanha acima para que a venda conte no ROAS da campanha e ache o pixel certo.
            </p>
          )}
        </div>

        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={sendToMeta} onChange={(e) => setSendToMeta(e.target.checked)} />
          Enviar IC + Compra para a Meta (se dentro de 7 dias)
        </label>

        {msg && <p role="status" className={`text-xs ${msg.bad ? 'text-bad' : 'text-good'}`}>{msg.text}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          {savedOk && (
            <button type="button" onClick={resetFields} className="btn mr-auto">
              Limpar e cadastrar outra
            </button>
          )}
          <button type="button" onClick={onClose} className="btn">Fechar</button>
          <button type="submit" disabled={busy} className="btn btn-primary">{busy ? 'Salvando...' : 'Cadastrar venda'}</button>
        </div>
      </form>
    </Modal>
  )
}
