import { errHelp, errMessage } from '@/lib/errors'
import { money, usePanel } from '../../../components/ui/ui'
import type { LaunchData, Opened } from '../page'
import { useState, useEffect, useRef } from 'react'
import { call, uid } from './api'
import type { Options, Notice } from './types'
import { PRESETS, STEPS, adHeadline, adMessage, dailyTotal, duplicateCampaignInConfig, removeAdInConfig, removeCampaignInConfig, startChoices, launchIssues, launchPlan, withPreset, type LaunchAd, type LaunchCard, type LaunchConfig, type LaunchPageOption, type StepId } from '@/lib/launch/launch'
import { list } from './parts'
import { useUploads } from './use-uploads'

export function useEditor({ opened, data, reload, onClose }: { opened: Opened; data: LaunchData; reload: () => Promise<void>; onClose: () => void }) {
  const { dashboardId } = usePanel()
  const [c, setC] = useState(opened.config)
  const [id, setId] = useState(opened.id)
  const [status, setStatus] = useState(opened.launch?.status ?? 'draft')
  const [result, setResult] = useState(opened.launch?.result)
  const [options, setOptions] = useState<Options | null>(null)
  const [refreshingOptions, setRefreshingOptions] = useState(false)
  const [busy, setBusy] = useState('')
  const [notice, setNotice] = useState<Notice | null>(opened.launch?.result.error ? { tone: 'bad', text: opened.launch.result.error } : null)
  const [dialog, setDialog] = useState<'publish' | 'template' | 'pixel' | 'duplicate' | null>(null)
  const [openMenu, setOpenMenu] = useState<string | null>(null)
  const [base, setBase] = useState('')
  const [step, setStep] = useState<StepId>(opened.launch && opened.launch.status !== 'draft' ? 'revisao' : 'campanha')
  /** Etapas ja visitadas: so elas mostram o que falta. */
  const [seen, setSeen] = useState<Set<StepId>>(new Set())
  const [shown, setShown] = useState('')
  const [copiedAll, setCopiedAll] = useState(false)
  const [quick, setQuick] = useState(0)
  const [dirty, setDirty] = useState(false)
  const skipFill = useRef(opened.filled)
  const account = useRef(c.accountId)
  const { uploads, setUploads, addFiles, addCarousel } = useUploads({ c, setC, setDirty, setShown, setNotice, dashboardId, account })
  const top = useRef<HTMLDivElement>(null)
  const noticeRef = useRef<HTMLDivElement>(null)

  const locked = status !== 'draft'
  const set = (patch: Partial<LaunchConfig>) => { setDirty(true); setC((old) => ({ ...old, ...patch })) }
  const toggle = (list: string[], key: string, on: boolean) => (on ? [...list, key] : list.filter((x) => x !== key))
  const currency = options?.currency ?? data.accounts.find((a) => a.id === c.accountId)?.currency ?? 'BRL'

  async function fetchOptions(accountId: string, applyDefaults: boolean, isAlive: () => boolean = () => account.current === accountId) {
    const r = await fetch(`/api/launch/options?${new URLSearchParams({ dashboardId, accountId })}`)
    const j = await r.json()
    if (!r.ok) throw new Error(j.error)
    const o = j as Options
    if (!isAlive()) return
    setOptions(o)
    if (applyDefaults) {
      const preset = PRESETS.find((p) => p.id === opened.preset)
      setC((old) => { const next = { ...old, ...o.recent[0]?.config }; return preset ? withPreset(next, preset, o.currency) : next })
      setBase(preset ? `preset:${preset.id}` : o.recent[0] ? `recent:${o.recent[0].id}` : '')
    }
  }

  async function refreshOptions() {
    if (!c.accountId || refreshingOptions) return
    setRefreshingOptions(true)
    try {
      await fetchOptions(c.accountId, false)
    } catch (e) {
      setNotice({ tone: 'bad', text: `Não foi possível atualizar as páginas. ${errMessage(e) || ''}`.trim() })
    } finally {
      setRefreshingOptions(false)
    }
  }

  async function savePersonalPage(input: { id: string; name: string }) {
    const res = await fetch('/api/launch/pages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dashboardId, ...input }),
    }).catch(() => null)
    const j = await res?.json().catch(() => null)
    if (!res?.ok || !j?.page) throw new Error(j?.error || 'Não foi possível salvar a página.')
    const saved = j.page as { id: string; name: string }
    setOptions((old) => {
      if (!old) return old
      const prev = old.pages.find((p) => p.id === saved.id)
      const nextPage: LaunchPageOption = {
        id: saved.id,
        name: saved.name,
        instagramId: prev?.instagramId ?? '',
        used: prev?.used ?? false,
        personal: prev?.personal ?? false,
        saved: true,
      }
      return { ...old, pages: [nextPage, ...old.pages.filter((p) => p.id !== saved.id)] }
    })
    set({ pageId: saved.id, instagramId: '' })
    if (c.accountId) void fetchOptions(c.accountId, false).catch(() => {})
  }

  async function removePersonalPage(pageId: string) {
    const res = await fetch(`/api/launch/pages?${new URLSearchParams({ dashboardId, id: pageId })}`, { method: 'DELETE' }).catch(() => null)
    if (!res?.ok) return
    setOptions((old) => (old ? { ...old, pages: old.pages.map((p) => (p.id === pageId ? { ...p, saved: false } : p)) } : old))
    if (c.accountId) void fetchOptions(c.accountId, false).catch(() => {})
  }

  useEffect(() => {
    if (!c.accountId) return
    let live = true
    account.current = c.accountId
    setOptions(null)
    const applyDefaults = !skipFill.current
    skipFill.current = false
    fetchOptions(c.accountId, applyDefaults, () => live)
      .catch((e) => { if (live) setNotice({ tone: 'bad', text: `Não foi possível ler esta conta na Meta. ${e.message}` }) })
    return () => { live = false }
  }, [c.accountId, dashboardId, opened.preset])

  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  useEffect(() => { if (notice && notice.tone !== 'info') noticeRef.current?.scrollIntoView({ block: 'nearest' }) }, [notice])
  useEffect(() => {
    if (!openMenu) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpenMenu(null) }
    const onDown = (e: MouseEvent) => { if (!(e.target as HTMLElement | null)?.closest('[data-campaign-menu]')) setOpenMenu(null) }
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onDown)
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onDown) }
  }, [openMenu])

  function changeAccount(accountId: string) {
    if (c.ads.length && !confirm('Os arquivos ficam na conta em que foram enviados. Trocar de conta remove os anúncios desta campanha. Continuar?')) return
    setUploads([])
    setBase('')
    set({ accountId, ads: [], pageId: '', instagramId: '', pixelId: '', regional: null })
  }
  function changeOffer(offerId: string) {
    const o = data.offers.find((x) => x.id === offerId)
    set({ offerId, ...(o?.pageUrl ? { link: o.pageUrl } : {}), ...(o?.pixelId ? { pixelId: o.pixelId } : {}) })
  }
  const editAd = (adId: string, patch: Partial<LaunchAd>) => { setDirty(true); setC((old) => ({ ...old, ads: old.ads.map((a) => (a.id === adId ? { ...a, ...patch } : a)) })) }
  function applyCopyToAll() {
    if (!current) return
    const message = adMessage(c, current)
    const headline = adHeadline(c, current)
    set({
      message,
      headline,
      ads: c.ads.map((a) => ({ ...a, message, headline })),
    })
    setCopiedAll(true)
    setTimeout(() => setCopiedAll(false), 1800)
  }

  const duplicateCampaign = (campaignKey: string) => {
    const { config: nextConfig, leadId } = duplicateCampaignInConfig(c, campaignKey, uid)
    if (!leadId) return
    setDirty(true)
    setC(nextConfig)
    setShown(leadId)
  }
  const removeCampaign = (campaignKey: string) => {
    const nextConfig = removeCampaignInConfig(c, campaignKey)
    setDirty(true)
    setC(nextConfig)
    if (!nextConfig.ads.some((a) => a.id === shown)) setShown(nextConfig.ads[0]?.id ?? '')
  }
  const removeAd = (adId: string) => {
    const nextConfig = removeAdInConfig(c, adId)
    setDirty(true)
    setC(nextConfig)
    if (shown === adId) setShown(nextConfig.ads[0]?.id ?? '')
  }
  const editCard = (adId: string, cardId: string, patch: Partial<LaunchCard>) =>
    editAd(adId, { cards: c.ads.find((a) => a.id === adId)?.cards?.map((x) => (x.id === cardId ? { ...x, ...patch } : x)) })

  async function save() {
    const j = await call('/api/launch', { dashboardId, id, config: c })
    setId(j.id)
    setDirty(false)
    return j.id as string
  }
  async function run(label: string, work: () => Promise<void>) {
    setBusy(label)
    setNotice(null)
    try { await work() } catch (e) { setNotice({ tone: 'bad', text: errMessage(e), help: errHelp(e) }) }
    setBusy('')
  }
  const saveDraft = () => run('save', async () => { await save(); await reload(); setNotice({ tone: 'good', text: 'Rascunho salvo no painel. Nada foi criado na Meta.' }) })

  /** O servidor para antes do limite de tempo; aqui chamamos de novo ate acabar. */
  async function send(activate: boolean, checkOnly: boolean) {
    const launchId = locked ? id! : await save()
    try {
      for (let i = 0; i < 90; i++) {
        const j = await call('/api/launch/publish', { dashboardId, id: launchId, activate, checkOnly })
        setResult(j.result)
        if (j.done) {
          if (checkOnly) setNotice({ tone: 'good', text: 'A Meta aceitou tudo. Nada foi criado ainda.', help: j.result.warnings.join(' ') })
          else {
            setStatus('done')
            setNotice({ tone: 'good', text: activate ? 'Campanha criada e ativada na Meta.' : 'Campanha criada na Meta, pausada. Para rodar, ative só a campanha no Gerenciador de Anúncios.' })
          }
          return
        }
        if (j.waiting) { setNotice({ tone: 'info', text: `${j.waiting} Continuo assim que terminar.` }); await new Promise((ok) => setTimeout(ok, 6000)) }
      }
      throw new Error('O vídeo está demorando para ser processado. Tente de novo em alguns minutos.')
    } finally {
      // Um envio interrompido no meio trava a edicao: o que ja foi criado nao muda.
      const mine = await fetch(`/api/launch?dashboardId=${dashboardId}&id=${encodeURIComponent(launchId)}`).then((r) => (r.ok ? r.json() : null)).catch(() => null)
      if (mine?.id === launchId) { setStatus(mine.status); setResult(mine.result) }
    }
  }

  const starts = startChoices()
  const issues = launchIssues(c, options?.minBudget ?? 0)
  const problems = issues.map((i) => i.text)
  const at = STEPS.findIndex((s) => s.id === step)
  function go(next: StepId) {
    setSeen((old) => new Set([...old, step]))
    setStep(next)
    if (notice?.tone === 'good' && !busy) setNotice(null)
    top.current?.scrollIntoView({ block: 'start' })
  }
  function fillFrom(value: string) {
    setBase(value)
    const [kind, key] = value.split(':')
    if (kind === 'recent') { const r = options?.recent.find((x) => x.id === key); if (r) set(r.config) }
    if (kind === 'preset') { const p = PRESETS.find((x) => x.id === key); if (p) { setDirty(true); setC((old) => withPreset(old, p, currency)) } }
    if (kind === 'mine') {
      const t = data.launches.find((x) => x.id === key)
      // Modelo de outra conta nao traz pagina nem pixel: eles podem nao existir nesta.
      if (t) { const { name, accountId, ads, startAt, pageId, instagramId, pixelId, regional, ...rest } = t.config; set(accountId === c.accountId ? { ...rest, pageId, instagramId, pixelId, regional } : rest) }
    }
  }
  const uploading = uploads.some((u) => !u.error)
  const plan = launchPlan(c)
  const adsets = plan.reduce((n, p) => n + p.adsets.length, 0)
  const budgetCount = c.budgetLevel === 'campaign' ? plan.length : adsets
  const total = money(dailyTotal(c), currency)
  const created = Object.keys(result?.ids ?? {}).length
  const canSend = !problems.length && !uploading && !busy && !!options
  const current = c.ads.find((a) => a.id === shown) ?? c.ads[0]
  const activeGroup = c.structure !== 'single' && current ? (current.group || current.id) : undefined
  const activeLead = activeGroup ? c.ads.find((a) => (a.group || a.id) === activeGroup) : undefined
  const visibleAds = activeGroup ? c.ads.filter((a) => (a.group || a.id) === activeGroup) : c.ads
  const extrasOn = c.extras.length + (c.multiAdvertiser ? 1 : 0)
  const page = options?.pages.find((p) => p.id === c.pageId)
  const distinctHeadlines = [...new Set(c.ads.map((a) => adHeadline(c, a).trim()).filter(Boolean))]
  const distinctMessages = [...new Set(c.ads.map((a) => adMessage(c, a).trim()).filter(Boolean))]
  const headlineSummary = distinctHeadlines.length > 1 ? `${distinctHeadlines.length} títulos` : (distinctHeadlines[0] || c.headline.trim() || 'Sem título')
  const messageSummary = distinctMessages.length > 1 ? `${distinctMessages.length} textos principais` : undefined

  const templates = data.launches.filter((l) => l.status === 'template')
  const missing = issues.filter((i) => i.step === step)
  const groups: [string, string][] = [['facebook', 'Facebook'], ['instagram', 'Instagram'], ['audience_network', 'Fora da Meta']]
  const short = (label: string) => label.replace(/ do (Facebook|Instagram)$/, '')

  return { dashboardId, c, setC, id, setId, status, setStatus, result, setResult, options, setOptions, refreshingOptions, setRefreshingOptions, uploads, setUploads, busy, setBusy, notice, setNotice, dialog, setDialog, openMenu, setOpenMenu, base, setBase, step, setStep, seen, setSeen, shown, setShown, copiedAll, setCopiedAll, quick, setQuick, dirty, setDirty, skipFill, account, top, noticeRef, locked, set, toggle, currency, fetchOptions, refreshOptions, savePersonalPage, removePersonalPage, changeAccount, changeOffer, editAd, applyCopyToAll, addFiles, addCarousel, duplicateCampaign, removeCampaign, removeAd, editCard, save, run, saveDraft, send, starts, issues, problems, at, go, fillFrom, uploading, plan, adsets, budgetCount, total, created, canSend, current, activeGroup, activeLead, visibleAds, extrasOn, page, distinctHeadlines, distinctMessages, headlineSummary, messageSummary, templates, missing, groups, short, data, opened, reload, onClose }
}
export type EditorCtx = ReturnType<typeof useEditor>
