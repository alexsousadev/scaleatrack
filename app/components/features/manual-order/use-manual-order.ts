import { extractAdTargetsFromDraft, parseCheckoutUrl, parsePastedSaleText } from '@/lib/orders/manual-order-parse'
import type { Utms } from '@/lib/tracking/utm'
import { useEffect, useMemo, useState } from 'react'
import { clearCachedJson } from '../../ui/cached-json'
import { usePanel } from '../../ui/ui'
import type { CampaignOption, AdsetOption, ManualOrderSaved } from './types'

export function defaultNowLocal() {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export const statusTag = (s: string | null) => (s === 'ACTIVE' ? 'ativa' : s === 'ARCHIVED' || s === 'DELETED' ? 'arquivada' : 'pausada')

export function useManualOrder({ onClose, onSaved }: { onClose: () => void; onSaved?: (saved: ManualOrderSaved) => void }) {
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

  return { rawText, setRawText, platform, setPlatform, externalId, setExternalId, status, setStatus, productName, setProductName, gross, setGross, net, setNet, fee, setFee, paymentMethod, setPaymentMethod, installments, setInstallments, createdAtLocal, setCreatedAtLocal, customerName, setCustomerName, customerEmail, setCustomerEmail, customerPhone, setCustomerPhone, customerDoc, setCustomerDoc, checkoutUrl, setCheckoutUrl, pastedUtms, setPastedUtms, sendToMeta, setSendToMeta, campaigns, setCampaigns, accounts, setAccounts, campaignSearch, setCampaignSearch, campaignId, setCampaignId, adsets, setAdsets, adsetId, setAdsetId, adId, setAdId, manualOverride, setManualOverride, loadingCampaigns, setLoadingCampaigns, loadingAdsets, setLoadingAdsets, busy, setBusy, savedOk, setSavedOk, msg, setMsg, targets, parsedUrl, hasTracking, filteredCampaigns, flatAds, selectedCampaign, selectedAdset, selectedAd, resetFields, applyParsed, submit, onClose }
}
export type ManualOrderCtx = ReturnType<typeof useManualOrder>
