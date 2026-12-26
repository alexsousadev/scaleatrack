'use client'

import { useEffect, useRef, useState } from 'react'
import { errHelp, errMessage } from '@/lib/errors'
import { CTAS, EVENTS, EXTRAS, PLACEMENTS, PRESETS, STEPS, adHeadline, adMessage, dailyTotal, duplicateCampaignInConfig, removeAdInConfig, removeCampaignInConfig, startChoices, launchIssues, launchPlan, withPreset, type LaunchAd, type LaunchCard, type LaunchConfig, type LaunchPageOption, type StepId } from '@/lib/launch/launch'
import Icon from '../../components/ui/icons'
import { Field, Modal, Switch, money, usePanel } from '../../components/ui/ui'
import { COUNTRIES, Choice, Group, LATAM, LOCALES, TagPicker, Toggle, Tree } from './fields'
import { uploadMedia } from './media'
import AdPreview from './preview'
import DuplicateDraftModal from './duplicate-modal'
import PagePicker from './page-picker'
import type { LaunchData, Opened } from './page'

type PageDiagnostics = {
  isSystemUser: boolean
  missingPermissions: string[]
  personalCount: number
  promoteCount: number
  errors: string[]
}
type Options = {
  currency: string; minBudget: number; warnings: string[]; business: { id: string; name: string } | null
  pages: LaunchPageOption[]; pixels: { id: string; name: string }[]; pageDiagnostics?: PageDiagnostics
  recent: { id: string; name: string; config: Partial<LaunchConfig> }[]
}
type Upload = { id: string; name: string; progress: number; error?: string }
type Notice = { tone: 'good' | 'bad' | 'info'; text: string; help?: string }

const call = async (url: string, body: unknown) => {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
  const j = await res?.json().catch(() => null)
  if (!res?.ok) throw Object.assign(new Error(j?.error || 'Não foi possível concluir. Tente de novo.'), { help: j?.help as string | undefined })
  return j
}
const uid = () => Math.random().toString(36).slice(2, 10)

export default function Editor({ opened, data, reload, onClose }: { opened: Opened; data: LaunchData; reload: () => Promise<void>; onClose: () => void }) {
  const { dashboardId } = usePanel()
  const [c, setC] = useState(opened.config)
  const [id, setId] = useState(opened.id)
  const [status, setStatus] = useState(opened.launch?.status ?? 'draft')
  const [result, setResult] = useState(opened.launch?.result)
  const [options, setOptions] = useState<Options | null>(null)
  const [refreshingOptions, setRefreshingOptions] = useState(false)
  const [uploads, setUploads] = useState<Upload[]>([])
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

  const nextCtName = (list: LaunchAd[]) => {
    const maxCt = list.reduce((m, a) => {
      const match = /^CT(\d+)$/i.exec(a.name.trim())
      return match ? Math.max(m, Number(match[1])) : m
    }, 0)
    let n = maxCt + 1
    while (list.some((a) => a.name.toLowerCase() === `ct${n}`)) n++
    return `CT${n}`
  }

  /** `group`: id do conjunto onde os arquivos entram. `sameGroup`: agrupa um arraste com varios arquivos no mesmo conjunto (1-1-X). */
  async function addFiles(files: File[], opts?: { group?: string; sameGroup?: boolean }) {
    const accountId = c.accountId
    let targetGroup = opts?.group
    const queue = files.map((file) => ({ file, up: { id: uid(), name: file.name, progress: 0 } as Upload }))
    setUploads((u) => [...u, ...queue.map((q) => q.up)])
    for (const { file, up } of queue) {
      const patch = (p: Partial<Upload>) => setUploads((u) => u.map((x) => (x.id === up.id ? { ...x, ...p } : x)))
      try {
        const media = await uploadMedia(file, { dashboardId, accountId }, (progress) => patch({ progress }))
        if (account.current !== accountId) return
        const groupForFile = targetGroup
        if (!targetGroup && opts?.sameGroup) targetGroup = up.id
        setUploads((u) => u.filter((x) => x.id !== up.id))
        setDirty(true)
        setC((old) => {
          const lead = groupForFile ? old.ads.find((a) => (a.group || a.id) === groupForFile) : undefined
          if (lead) {
            // Igual a Meta: o segundo criativo do conjunto CT3 se chama CT3-1.
            const leadGroup = lead.group || lead.id
            let k = 1
            while (old.ads.some((a) => a.name === `${lead.name}-${k}`)) k++
            const at = old.ads.reduce((last, a, i) => ((a.group || a.id) === leadGroup ? i : last), -1) + 1
            return { ...old, ads: [...old.ads.slice(0, at), { id: up.id, name: `${lead.name}-${k}`, group: leadGroup, ...media }, ...old.ads.slice(at)] }
          }
          return { ...old, ads: [...old.ads, { id: up.id, name: nextCtName(old.ads), ...media }] }
        })
        setShown(up.id)
      } catch (e) {
        patch({ error: errMessage(e) })
      }
    }
  }

  /** Varios arquivos viram um anuncio so, em carrossel. Quando `group` e informado, entra no mesmo conjunto. */
  async function addCarousel(files: File[], group?: string) {
    if (files.length < 2 || files.length > 10) { setNotice({ tone: 'bad', text: 'O carrossel precisa de 2 a 10 arquivos, escolhidos de uma vez.' }); return }
    const accountId = c.accountId
    const up: Upload = { id: uid(), name: `Carrossel com ${files.length} arquivos`, progress: 0 }
    setUploads((u) => [...u, up])
    const patch = (p: Partial<Upload>) => setUploads((u) => u.map((x) => (x.id === up.id ? { ...x, ...p } : x)))
    try {
      const cards: LaunchCard[] = []
      for (const [i, file] of files.entries()) {
        const media = await uploadMedia(file, { dashboardId, accountId }, (r) => patch({ progress: (i + r) / files.length }))
        cards.push({ id: uid(), ...media, kind: media.kind as LaunchCard['kind'] })
        patch({ progress: (i + 1) / files.length })
      }
      if (account.current !== accountId) return
      setUploads((u) => u.filter((x) => x.id !== up.id))
      setDirty(true)
      setC((old) => {
        const lead = group ? old.ads.find((a) => (a.group || a.id) === group) : undefined
        if (lead) {
          const leadGroup = lead.group || lead.id
          let k = 1
          while (old.ads.some((a) => a.name === `${lead.name}-${k}`)) k++
          const at = old.ads.reduce((last, a, i) => ((a.group || a.id) === leadGroup ? i : last), -1) + 1
          return { ...old, ads: [...old.ads.slice(0, at), { id: up.id, name: `${lead.name}-${k}`, group: leadGroup, kind: 'carousel', thumb: cards[0].thumb, cards }, ...old.ads.slice(at)] }
        }
        return { ...old, ads: [...old.ads, { id: up.id, name: nextCtName(old.ads), kind: 'carousel', thumb: cards[0].thumb, cards }] }
      })
      setShown(up.id)
    } catch (e) {
      patch({ error: errMessage(e) })
    }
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

  return (
    <div ref={top} className="scroll-mt-4 space-y-5">
      <div className="card p-3 md:px-5 md:py-4">
        <div className="flex flex-wrap items-center gap-3">
          <button onClick={() => { if (!dirty || confirm('Sair sem salvar as mudanças?')) onClose() }} className="btn">Voltar</button>
          <p className="mr-auto min-w-0 truncate font-medium">{c.name || 'Nova campanha'}</p>
          {!locked && (
            <>
              <select aria-label="Preencher com" value={base} disabled={!options || !!busy} onChange={(e) => fillFrom(e.target.value)} className="field w-full min-w-0 sm:w-60">
                <option value="">Preencher com...</option>
                <optgroup label="Modelos prontos">{PRESETS.map((p) => <option key={p.id} value={`preset:${p.id}`}>{p.name}</option>)}</optgroup>
                {templates.length > 0 && <optgroup label="Seus modelos">{templates.map((t) => <option key={t.id} value={`mine:${t.id}`}>{t.name}</option>)}</optgroup>}
                {!!options?.recent.length && <optgroup label="Campanhas recentes">{options.recent.map((r) => <option key={r.id} value={`recent:${r.id}`}>{r.name}</option>)}</optgroup>}
              </select>
              <button onClick={saveDraft} disabled={!!busy || uploading} className="btn">{busy === 'save' ? 'Salvando...' : 'Salvar rascunho'}</button>
              {id && <button type="button" onClick={() => setDialog('duplicate')} disabled={!!busy || uploading} className="btn"><Icon name="copy" /> Duplicar</button>}
            </>
          )}
        </div>
      </div>

      <div ref={noticeRef} aria-live="polite">
        {notice && (
          <div className={`rounded-lg border px-4 py-3 text-sm ${notice.tone === 'bad' ? 'border-bad/40 bg-bad/10' : notice.tone === 'good' ? 'border-good/40 bg-good/10' : 'border-line bg-panel'}`}>
            <p className="font-medium">{notice.text}</p>
            {notice.help && <p className="mt-1 text-muted">{notice.help}</p>}
          </div>
        )}
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[18rem_minmax(0,1fr)] 2xl:grid-cols-[18rem_minmax(0,1fr)_21rem]">
        <nav aria-label="Estrutura da campanha" className="card min-w-0 space-y-4 p-3 lg:sticky lg:top-6">
          <fieldset disabled={!!busy} className="min-w-0 space-y-4">
                <Group title={c.structure === 'single' ? '1-1-X · Anúncios do conjunto' : c.structure === 'adsets' ? 'Conjuntos (um por criativo)' : 'Campanhas (uma por criativo)'}
                       hint={c.structure === 'single' ? 'Todos os anúncios ficam no mesmo conjunto desta campanha.' : 'Cada arquivo novo abre um conjunto. Para pôr mais de um criativo no mesmo conjunto, use "+ Criativo" na linha dele. Público e posicionamentos valem para todos.'}>
                  {c.ads.length === 0 && (
                    <div className="overflow-hidden rounded-lg border border-line text-sm">
                      <TreeRow depth={0} icon="campaigns" name={c.name || 'Nova campanha'} active={step === 'campanha'} onClick={() => go('campanha')} strong />
                      <TreeRow depth={1} icon="grid" name="Conjunto de anúncios" active={step === 'conjunto'} onClick={() => go('conjunto')} />
                      <TreeRow depth={2} icon="creatives" name="Anúncio" active={step === 'anuncio'} onClick={() => go('anuncio')} />
                    </div>
                  )}
                  {c.ads.length > 0 && (
                    <div className="rounded-lg border border-line text-sm">
                      {plan.map((p) => (
                        <div key={p.key}>
                          <TreeRow
                            depth={0}
                            icon="campaigns"
                            name={p.name}
                            active={step === 'campanha'}
                            onClick={() => { if (p.adsets[0]?.ads[0]) setShown(p.adsets[0].ads[0].ad.id); go('campanha') }}
                            meta={c.budgetLevel === 'campaign' ? `${money(c.budgetCents, currency)}/dia` : undefined}
                            strong
                            action={!locked ? (
                              <div data-campaign-menu className="relative shrink-0">
                                <button
                                  type="button"
                                  aria-label={`Ações da campanha ${p.name}`}
                                  aria-haspopup="menu"
                                  aria-expanded={openMenu === p.key}
                                  onClick={() => setOpenMenu(openMenu === p.key ? null : p.key)}
                                  className="grid h-7 w-7 place-items-center rounded-md text-muted hover:bg-panel-2 hover:text-fg"
                                >
                                  <Icon name="more" className="h-4 w-4" />
                                </button>
                                {openMenu === p.key && (
                                  <div role="menu" className="absolute right-0 top-full z-30 mt-1 w-48 rounded-lg border border-line bg-panel p-1 shadow-xl">
                                    {c.structure !== 'adsets' && (
                                      <button
                                        type="button"
                                        role="menuitem"
                                        onClick={() => { setOpenMenu(null); duplicateCampaign(p.key) }}
                                        className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm text-fg hover:bg-panel-2"
                                      >
                                        <Icon name="copy" className="h-4 w-4 text-muted" /> Duplicar campanha
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={() => { setOpenMenu(null); removeCampaign(p.key) }}
                                      className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm text-bad hover:bg-bad/10"
                                    >
                                      <Icon name="close" className="h-4 w-4" /> Apagar campanha
                                    </button>
                                  </div>
                                )}
                              </div>
                            ) : undefined}
                          />
                          {p.adsets.map((s) => {
                            const group = s.key.slice(2)
                            return (
                              <div key={s.key}>
                                <TreeRow depth={1} icon="grid" name={s.name} active={step === 'conjunto'} onClick={() => { if (s.ads[0]) setShown(s.ads[0].ad.id); go('conjunto') }} meta={c.budgetLevel === 'adset' ? `${money(c.budgetCents, currency)}/dia` : undefined}
                                         action={c.structure !== 'single' && !locked && options ? <AddInto onFiles={(f) => addFiles(f, { group })} /> : undefined} />
                                {s.ads.map(({ key, name, ad }) => (
                                  <TreeRow key={key} depth={2} active={step === 'anuncio' && current?.id === ad.id} onClick={() => { setShown(ad.id); go('anuncio') }} thumb={ad.thumb} icon={ad.kind === 'video' ? 'play' : 'creatives'} name={name}
                                           meta={ad.kind === 'video' ? 'Vídeo' : ad.kind === 'carousel' ? `Carrossel · ${ad.cards?.length}` : 'Imagem'}
                                           action={!locked ? <button type="button" onClick={() => removeAd(ad.id)} aria-label={`Remover ${name}`} className="grid h-7 w-7 place-items-center rounded-md text-muted hover:bg-panel-2 hover:text-bad"><Icon name="close" className="h-3.5 w-3.5" /></button> : undefined} />
                                ))}
                              </div>
                            )
                          })}
                        </div>
                      ))}
                    </div>
                  )}
                  {uploads.length > 0 && <p className="text-sm text-muted">Enviando {uploads.filter((u) => !u.error).length} arquivo(s)...</p>}
                  <div className="grid gap-2">
                    <Drop disabled={!options || locked} onFiles={(f) => addFiles(f)} title={c.ads.length ? (c.structure === 'single' ? 'Adicionar mais criativos' : c.structure === 'adsets' ? 'Novo conjunto (um por arquivo)' : 'Nova campanha (uma por arquivo)') : 'Adicione os criativos'} text="Pode escolher vários de uma vez. JPG, PNG, MP4 ou MOV" />
                    <Drop disabled={!options || locked} onFiles={(f) => addCarousel(f)} title="Novo carrossel" text="2 a 10 arquivos viram um criativo só" />
                  </div>
                  {!options && <p className="text-xs text-muted">Escolha a conta de anúncio no nível da campanha para poder subir arquivos.</p>}
                </Group>
          </fieldset>
          <button type="button" onClick={() => go('revisao')} aria-current={step === 'revisao' ? 'step' : undefined} className={`btn w-full justify-center ${step === 'revisao' ? 'btn-primary' : ''}`}>
            {issues.length ? <><Icon name="alert" className="h-4 w-4 text-warn" /> Revisar ({issues.length} pendente{issues.length > 1 ? 's' : ''})</> : <><Icon name="check" className="h-4 w-4" /> Revisar e publicar</>}
          </button>
        </nav>
        <div className="card min-w-0">
          <fieldset key={step} disabled={(locked || !!busy) && step !== 'revisao'} className="step-in min-w-0 space-y-8 p-4 md:p-6">
            {step === 'campanha' && (
              <>
                <LevelTitle icon="campaigns" kind="Campanha" text={c.name || 'Nova campanha'} />
                <Field label="Nome da campanha" hint={`Os anúncios saem como ${c.name || '16-DEZ-CM'}-CT1, ${c.name || '16-DEZ-CM'}-CT2.`}>
                  <input value={c.name} onChange={(e) => set({ name: e.target.value })} maxLength={120} placeholder="Ex: 16-DEZ-CM" className="field w-full" />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Conta de anúncio">
                    <select value={c.accountId} onChange={(e) => changeAccount(e.target.value)} className="field w-full">
                      {!data.accounts.some((a) => a.id === c.accountId) && <option value={c.accountId}>Escolha a conta</option>}
                      {data.accounts.map((a) => <option key={a.id} value={a.id} disabled={!a.usable}>{a.name} ({a.currency}){a.usable ? '' : ', bloqueada'}</option>)}
                    </select>
                  </Field>
                  <Field label="Oferta (opcional)" hint="O gasto da campanha entra nesta oferta.">
                    <select value={c.offerId} onChange={(e) => changeOffer(e.target.value)} className="field w-full">
                      <option value="">Sem oferta</option>
                      {data.offers.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                    </select>
                  </Field>
                </div>
                <Group title="Estrutura">
                <div role="radiogroup" aria-label="Como dividir os criativos" className="grid gap-3 sm:grid-cols-3">
                  {([['campaigns', '1-1-1 por criativo', 'Uma campanha por criativo, cada um com orçamento próprio'], ['adsets', '1-X-1 · Um conjunto por criativo', 'Vários conjuntos na mesma campanha'], ['single', '1-1-X · Vários anúncios juntos', '1 campanha, 1 conjunto e vários anúncios']] as const).map(([v, title, text]) => {
                    const on = c.structure === v
                    return (
                      <label key={v} className={`flex cursor-pointer items-center gap-3 rounded-lg border p-4 transition-colors focus-within:border-brand sm:flex-col sm:text-center ${on ? 'border-brand bg-brand/10' : 'border-line hover:border-muted'}`}>
                        <input type="radio" name="structure" className="sr-only" checked={on} onChange={() => set({ structure: v })} />
                        <Tree shape={v} active={on} />
                        <span><span className="block text-sm font-medium">{title}</span><span className="mt-0.5 block text-xs text-muted">{text}</span></span>
                      </label>
                    )
                  })}
                </div>
                </Group>
                <Group title="Orçamento">
                  <Choice label="Onde fica" value={c.budgetLevel} onChange={(budgetLevel) => set({ budgetLevel })} options={[['campaign', 'Na campanha (CBO)'], ['adset', 'No conjunto (ABO)']]} />
                  {c.budgetLevel === 'adset' && <p className="text-xs text-muted">{c.structure === 'single' ? 'ABO em 1-1-X: o orçamento fica no único conjunto, dividido entre todos os anúncios dele.' : 'ABO: cada criativo vai para o próprio conjunto, com o orçamento abaixo em cada um.'}</p>}
                  <div className="flex flex-wrap items-end gap-3">
                    <Money key={`b${c.accountId}${base}${quick}`} label={`Por dia, em cada ${c.budgetLevel === 'campaign' ? 'campanha' : 'conjunto'} (${currency})`} cents={c.budgetCents} onChange={(budgetCents) => set({ budgetCents })} />
                    <div className="flex flex-wrap gap-1.5">
                      {(currency === 'BRL' ? [1500, 2000, 3000, 5000] : [280, 400, 560, 1000]).map((v) => <button key={v} type="button" aria-pressed={c.budgetCents === v} onClick={() => { set({ budgetCents: v }); setQuick(quick + 1) }} className={`btn tabular-nums ${c.budgetCents === v ? 'border-brand bg-brand/15' : ''}`}>{money(v, currency)}</button>)}
                    </div>
                  </div>
                  {!!options?.minBudget && <p className="text-xs text-muted">Mínimo da conta: {money(options.minBudget, currency)}</p>}
                  <Choice label="Estratégia de lance" value={c.bid} onChange={(bid) => set({ bid })} options={[['volume', 'Maior volume'], ['cap', 'Custo máximo']]} />
                  {c.bid === 'cap' && <Money key={`c${c.accountId}${base}`} label={`Custo máximo por resultado (${currency})`} hint="A Meta tenta manter a média abaixo deste valor. Baixo demais, a campanha não entrega." cents={c.costCapCents} onChange={(costCapCents) => set({ costCapCents })} />}
                </Group>
                {options?.warnings.map((w) => <p key={w} className="text-sm text-warn">{w}</p>)}
              </>
            )}

            {step === 'conjunto' && (
              <>
                <LevelTitle icon="grid" kind="Conjunto de anúncios" text={adsets > 1 ? `${adsets} conjuntos, mesma configuração` : (plan[0]?.adsets[0]?.name || 'Conjunto')} />
                {adsets > 1 && <p className="-mt-5 text-sm text-muted">O que você muda aqui vale para todos os conjuntos desta campanha.</p>}
                <Group title="O que a Meta mede">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                      <label htmlFor="launch-pixel" className="block text-xs text-muted">Pixel</label>
                      <div className="flex gap-2">
                        <select id="launch-pixel" value={c.pixelId} disabled={!options} onChange={(e) => set({ pixelId: e.target.value })} className="field w-full min-w-0">
                          <option value="">{options ? 'Escolha o pixel' : 'Carregando...'}</option>
                          {c.pixelId && !options?.pixels.some((p) => p.id === c.pixelId) && <option value={c.pixelId}>Pixel {c.pixelId}</option>}
                          {options?.pixels.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.id.slice(-4)})</option>)}
                        </select>
                        <button type="button" disabled={!options} onClick={() => setDialog('pixel')} className="btn"><Icon name="plus" /> Criar</button>
                      </div>
                      {/^\d+$/.test(c.pixelId) && <PixelKit id={c.pixelId} />}
                    </div>
                    <Field label="Otimizar para">
                      <select value={c.event} onChange={(e) => set({ event: e.target.value })} className="field w-full">
                        {!EVENTS.some(([k]) => k === c.event) && <option value={c.event}>{c.event}</option>}
                        {EVENTS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
                      </select>
                    </Field>
                  </div>
                </Group>
                <Field label="Início da veiculação" hint="Horário da operação. Sem horário, começa quando a campanha for ativada.">
                  <select value={c.startAt} onChange={(e) => set({ startAt: e.target.value })} className="field w-full sm:w-64">
                    <option value="">Assim que ativar</option>
                    {c.startAt && !starts.some(([v]) => v === c.startAt) && <option value={c.startAt}>{new Date(c.startAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</option>}
                    {starts.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
                  </select>
                </Field>
                <Group title="Onde">
                  <Choice label="Entregar em" value={c.worldwide} onChange={(worldwide) => set({ worldwide })} options={[[true, 'Mundo inteiro'], [false, 'Escolher países']]} />
                  {!c.worldwide && (
                    <>
                      <TagPicker label="Países" placeholder="Digite o nome do país" value={c.countries} options={COUNTRIES} onChange={(countries) => set({ countries })} />
                      <div className="flex flex-wrap gap-2">
                        <button type="button" onClick={() => set({ countries: ['BR'], locales: [] })} className="btn">Só Brasil</button>
                        <button type="button" onClick={() => set({ countries: LATAM, locales: [7, 23] })} className="btn">América Latina em espanhol</button>
                      </div>
                    </>
                  )}
                  <div className="grid gap-4 sm:grid-cols-2">
                    <TagPicker label="Excluir países" placeholder="Digite o nome do país" value={c.excluded} options={COUNTRIES} onChange={(excluded) => set({ excluded })} />
                    <TagPicker label="Idiomas" placeholder="Digite o idioma" hint="Vazio alcança todos os idiomas." value={c.locales} options={LOCALES} onChange={(locales) => set({ locales })} />
                  </div>
                </Group>
                <Group title="Quem">
                  <div className="flex flex-wrap gap-4">
                    <Field label="Idade mínima"><select value={c.ageMin} onChange={(e) => set({ ageMin: Number(e.target.value) })} className="field">{ages(18).map((n) => <option key={n}>{n}</option>)}</select></Field>
                    <Field label="Idade máxima"><select value={c.ageMax} onChange={(e) => set({ ageMax: Number(e.target.value) })} className="field">{ages(18).map((n) => <option key={n} value={n}>{n === 65 ? '65+' : n}</option>)}</select></Field>
                    <Choice label="Gênero" value={c.gender} onChange={(gender) => set({ gender })} options={[[0, 'Todos'], [2, 'Mulheres'], [1, 'Homens']]} />
                  </div>
                  <div className="flex items-start gap-4">
                    <div className="min-w-0 flex-1"><p className="text-sm font-medium">Público Advantage+</p><p className="text-sm text-muted">{c.advantage ? 'A Meta usa idade e gênero como sugestão e pode entregar para outras pessoas.' : 'Idade e gênero viram limite: ninguém fora deles vê o anúncio.'}</p></div>
                    <Switch checked={c.advantage} onChange={(advantage) => { if (!locked) set({ advantage }) }} label="Público Advantage+" />
                  </div>
                </Group>
                <Group title="Posicionamentos">
                  {groups.map(([key, label]) => (
                    <div key={key} className="flex flex-col gap-2 sm:flex-row sm:items-start">
                      <span className="w-28 shrink-0 text-sm text-muted sm:pt-2">{label}</span>
                      <div className="flex flex-wrap gap-2">{PLACEMENTS.filter(([k]) => k.startsWith(`${key}:`)).map(([k, text]) => <Toggle key={k} on={c.placements.includes(k)} onChange={(on) => set({ placements: toggle(c.placements, k, on) })}>{short(text)}</Toggle>)}</div>
                    </div>
                  ))}
                  <Choice label="Aparelhos" value={c.mobileOnly} onChange={(mobileOnly) => set({ mobileOnly })} options={[[true, 'Só celular'], [false, 'Celular e computador']]} />
                </Group>
              </>
            )}

            {step === 'anuncio' && (
              <>
                <LevelTitle icon="creatives" kind="Anúncio" text={current ? `${c.name.trim() || 'Campanha'}-${current.name}` : 'Anúncios'} />
                <Group title="Quem anuncia">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <span className="block text-xs text-muted">Página do Facebook</span>
                      <div className="flex items-center gap-2">
                        <div className="min-w-0 flex-1">
                          <PagePicker
                            value={c.pageId}
                            pages={options?.pages ?? []}
                            disabled={!options || locked}
                            loading={!options && !!c.accountId}
                            onChange={(pageId, instagramId) => set({ pageId, instagramId })}
                            onSavePage={savePersonalPage}
                            onRemoveSavedPage={removePersonalPage}
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => void refreshOptions()}
                          disabled={!c.accountId || refreshingOptions || locked}
                          title="Recarregar páginas e pixels da Meta"
                          aria-label="Atualizar lista de páginas"
                          className="btn shrink-0 px-2.5"
                        >
                          <Icon name="refresh" className={`h-4 w-4 ${refreshingOptions ? 'animate-spin' : ''}`} />
                        </button>
                      </div>
                      {/^\d+$/.test(c.pageId) && (
                        <div className="flex items-center gap-2 text-xs text-muted">
                          <a href={`https://www.facebook.com/${c.pageId}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-brand hover:underline">
                            <Icon name="external" className="h-3.5 w-3.5" /> Abrir no Facebook
                          </a>
                          <span className="font-mono tabular-nums">ID {c.pageId}</span>
                        </div>
                      )}
                      {options?.pageDiagnostics &&
                        options.pageDiagnostics.personalCount === 0 &&
                        (options.pageDiagnostics.isSystemUser ||
                          options.pageDiagnostics.missingPermissions.includes('pages_show_list') ||
                          options.pageDiagnostics.errors.length > 0) && (
                          <p className="rounded-md border border-line bg-ink/40 px-3 py-2 text-xs text-muted">
                            {options.pageDiagnostics.isSystemUser
                              ? 'Páginas pessoais não vêm automaticamente porque este token é de Usuário do Sistema (BM). Você pode salvar qualquer página pessoal pelo ID no seletor acima ou conectar um token de usuário com pages_show_list em Integrações.'
                              : options.pageDiagnostics.missingPermissions.includes('pages_show_list')
                                ? 'Páginas pessoais não apareceram porque o token da Meta está sem a permissão pages_show_list. Gere um novo token marcando pages_show_list e pages_read_engagement em Integrações, ou salve a página pessoal pelo ID no seletor acima.'
                                : 'A Meta não retornou páginas pessoais para este token. Você pode salvar qualquer página pessoal pelo ID no seletor acima.'}
                          </p>
                        )}
                    </div>
                    <Field label="ID do Instagram" hint={c.instagramId ? undefined : 'Sem ele, o anúncio aparece no Instagram com o nome da página.'}>
                      <input inputMode="numeric" value={c.instagramId} onChange={(e) => set({ instagramId: e.target.value.replace(/\D/g, '') })} placeholder="Opcional" className="field w-full" />
                    </Field>
                  </div>
                </Group>
                <Group title="Arquivos" hint={activeLead ? `Os arquivos enviados aqui entram no mesmo conjunto (${c.name.trim() ? `${c.name.trim()}-${activeLead.name}` : activeLead.name}), montando 1-1-X. Para criar outra campanha, use ⋮ ou "Nova campanha" na barra lateral.` : 'Os arquivos enviados aqui ficam juntos no mesmo conjunto (1-1-X). Tudo sobe na hora para a biblioteca de mídia da conta, sem criar anúncio.'}>
                  <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
                    <Drop disabled={!options || locked} onFiles={(f) => addFiles(f, { group: activeGroup, sameGroup: true })} title={activeLead ? `Arraste imagens e vídeos para ${activeLead.name}` : 'Arraste imagens e vídeos ou clique para escolher'} />
                    <Drop disabled={!options || locked} onFiles={(f) => addCarousel(f, activeGroup)} title="Novo carrossel neste conjunto" text="De 2 a 10 arquivos, na ordem dos cartões" />
                  </div>
                  {uploads.length > 0 && (
                    <ul className="space-y-2">
                      {uploads.map((u) => (
                        <li key={u.id} className="flex items-center gap-3 text-sm">
                          <span className="min-w-0 flex-1"><span className="block truncate">{u.name}</span>{u.error ? <span className="text-bad">{u.error}</span> : <progress value={u.progress || undefined} aria-label={`Enviando ${u.name}`} className="h-1.5 w-full accent-brand" />}</span>
                          {u.error && <button type="button" onClick={() => setUploads((x) => x.filter((y) => y.id !== u.id))} aria-label={`Dispensar ${u.name}`} className="btn px-2"><Icon name="close" /></button>}
                        </li>
                      ))}
                    </ul>
                  )}
                  {visibleAds.length > 0 && (
                    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
                      {visibleAds.map((a) => {
                        const on = current?.id === a.id
                        return (
                          <li key={a.id} className={`overflow-hidden rounded-lg border transition-colors ${on ? 'border-brand' : 'border-line'}`}>
                            <div className="relative">
                              <button type="button" onClick={() => setShown(a.id)} aria-pressed={on} aria-label={`Ver e editar ${a.name}`} className="block aspect-[4/5] w-full bg-panel-2 text-muted">
                                {a.thumb ? <img src={a.thumb} alt="" className="h-full w-full object-cover" /> : <span className="grid h-full place-items-center"><Icon name={a.kind === 'video' ? 'play' : 'creatives'} className="h-7 w-7" /></span>}
                              </button>
                              {a.kind === 'video' && <span className="tag pointer-events-none absolute bottom-1.5 left-1.5 bg-black/70 text-white"><Icon name="play" className="h-3 w-3" /> Vídeo</span>}
                              {a.kind === 'carousel' && <span className="tag pointer-events-none absolute bottom-1.5 left-1.5 bg-black/70 text-white">Carrossel · {a.cards?.length}</span>}
                              <button type="button" onClick={() => removeAd(a.id)} aria-label={`Remover ${a.name}`} className="absolute right-1.5 top-1.5 grid h-10 w-10 place-items-center rounded-md bg-black/70 md:h-8 md:w-8 text-white hover:text-bad"><Icon name="close" /></button>
                            </div>
                            <input aria-label="Nome do anúncio" value={a.name} maxLength={100} onFocus={() => setShown(a.id)} onChange={(e) => editAd(a.id, { name: e.target.value })} className="field w-full rounded-none border-0 bg-transparent" />
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </Group>
                <Field label="Link da página de vendas"><input type="url" value={c.link} onChange={(e) => set({ link: e.target.value.trim() })} placeholder="https://seusite.com/oferta" className="field w-full" /></Field>
                <Group title={current ? `Texto de ${current.name}` : 'Texto'} hint={current && c.ads.length > 1 ? 'Texto principal e título ficam separados por criativo. Troque de criativo abaixo ou na lista à esquerda.' : undefined}>
                  {current && c.ads.length > 1 && (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Escolher criativo para editar o texto">
                        {c.ads.map((a) => {
                          const hasText = !!adMessage(c, a).trim()
                          return (
                            <button key={a.id} type="button" aria-pressed={a.id === current.id} onClick={() => setShown(a.id)} className="chip h-8 gap-1.5 px-2.5 text-xs">
                              <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${hasText ? 'bg-good' : 'bg-warn'}`} />
                              {a.name}
                            </button>
                          )
                        })}
                      </div>
                      {!locked && (
                        <button type="button" onClick={applyCopyToAll} disabled={!adMessage(c, current).trim() && !adHeadline(c, current).trim()} className={`btn h-8 shrink-0 px-2.5 text-xs ${copiedAll ? 'border-good/50 text-good' : ''}`}>
                          <Icon name={copiedAll ? 'check' : 'copy'} className="h-3.5 w-3.5" />
                          {copiedAll ? 'Aplicado em todos' : 'Aplicar texto em todos'}
                        </button>
                      )}
                    </div>
                  )}
                  <Field label={current && c.ads.length > 1 ? `Texto principal (${current.name})` : 'Texto principal'}>
                    <textarea value={current ? adMessage(c, current) : c.message} onChange={(e) => (current ? editAd(current.id, { message: e.target.value }) : set({ message: e.target.value }))} rows={6} className="field h-auto w-full py-2 leading-relaxed" />
                  </Field>
                  <Field label={current && c.ads.length > 1 ? `Título (${current.name})` : 'Título'}>
                    <input value={current ? adHeadline(c, current) : c.headline} onChange={(e) => (current ? editAd(current.id, { headline: e.target.value }) : set({ headline: e.target.value }))} className="field w-full" />
                  </Field>
                  {current?.kind === 'carousel' && (
                    <div className="space-y-2">
                      <p className="text-sm font-medium">Cartões de {current.name}</p>
                      <ul className="space-y-2">
                        {current.cards!.map((card, i) => (
                          <li key={card.id} className="flex items-center gap-3">
                            <span className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-md bg-panel-2 text-muted">{card.thumb ? <img src={card.thumb} alt="" className="h-full w-full object-cover" /> : <Icon name={card.kind === 'video' ? 'play' : 'creatives'} />}</span>
                            <input aria-label={`Título do cartão ${i + 1}`} value={card.headline ?? ''} onChange={(e) => editCard(current.id, card.id, { headline: e.target.value })} placeholder={`Cartão ${i + 1}: vazio usa o título de ${current.name}`} className="field min-w-0 flex-1" />
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {c.ads.length > 1 && <p className="text-xs text-muted">Botão, descrição e link de exibição valem para todos os anúncios.</p>}
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Botão"><select value={c.cta} onChange={(e) => set({ cta: e.target.value })} className="field w-full">{CTAS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select></Field>
                    <Field label="Descrição (opcional)"><input value={c.description} onChange={(e) => set({ description: e.target.value })} className="field w-full" /></Field>
                    <Field label="Link de exibição (opcional)"><input value={c.displayLink} onChange={(e) => set({ displayLink: e.target.value })} placeholder="seusite.com" className="field w-full" /></Field>
                  </div>
                </Group>
                <details>
                  <summary className="cursor-pointer text-sm"><span className="font-medium">Extras da Meta</span> <span className="text-muted">{extrasOn ? `${extrasOn} ligado${extrasOn > 1 ? 's' : ''}` : 'todos desligados'}</span></summary>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {EXTRAS.map((e) => <Toggle key={e.key} on={c.extras.includes(e.key)} onChange={(on) => set({ extras: toggle(c.extras, e.key, on) })}>{e.label}</Toggle>)}
                    <Toggle on={c.multiAdvertiser} onChange={(multiAdvertiser) => set({ multiAdvertiser })}>Aparecer junto de outros anunciantes</Toggle>
                  </div>
                </details>
                <details>
                  <summary className="cursor-pointer text-sm"><span className="font-medium">Parâmetros de URL (UTMs)</span> <span className="text-muted">{c.urlTags === data.urlTags ? 'padrão do painel' : c.urlTags ? 'personalizados' : 'vazios'}</span></summary>
                  <div className="mt-3 space-y-3">
                    <Field label="Ligam a venda ao anúncio"><textarea value={c.urlTags} onChange={(e) => set({ urlTags: e.target.value.trim() })} rows={3} spellCheck={false} className="field h-auto w-full break-all py-2 font-mono text-xs leading-relaxed" /></Field>
                    {c.urlTags !== data.urlTags && <button type="button" onClick={() => set({ urlTags: data.urlTags })} className="btn">Usar as UTMs padrão do painel</button>}
                  </div>
                </details>
              </>
            )}

            {step === 'revisao' && (
              <>
                <Title text={locked ? 'O que foi enviado' : 'Confira antes de enviar'} />
                <dl className="divide-y divide-line border-y border-line text-sm">
                  {([
                    ['campanha', 'Campanha', [data.accounts.find((a) => a.id === c.accountId)?.name, `${plural(plan.length, 'campanha', 'campanhas')}, ${plural(adsets, 'conjunto', 'conjuntos')}, ${plural(c.ads.length, 'anúncio', 'anúncios')}`, `${c.budgetLevel === 'campaign' ? 'CBO' : 'ABO'} de ${money(c.budgetCents, currency)}`, c.bid === 'cap' ? `custo máximo de ${money(c.costCapCents, currency)}` : 'maior volume']],
                    ['conjunto', 'Conjunto', [options?.pixels.find((p) => p.id === c.pixelId)?.name && `pixel ${options.pixels.find((p) => p.id === c.pixelId)!.name}`, c.startAt && `início em ${new Date(c.startAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}`, c.worldwide ? 'Mundo inteiro' : list(c.countries, COUNTRIES), c.excluded.length > 0 && `menos ${list(c.excluded, COUNTRIES)}`, c.locales.length > 0 && list(c.locales, LOCALES), `${c.ageMin} a ${c.ageMax === 65 ? '65+' : c.ageMax} anos`, c.gender ? (c.gender === 2 ? 'mulheres' : 'homens') : '', c.advantage && 'Advantage+', c.mobileOnly && 'só celular']],
                    ['anuncio', 'Anúncio', [page?.name, c.link, messageSummary, headlineSummary, extrasOn ? `${extrasOn} extras da Meta ligados` : 'extras da Meta desligados']],
                  ] as [StepId, string, (string | false | undefined)[]][]).map(([id2, label, parts]) => (
                    <div key={id2} className="flex items-start gap-3 py-3">
                      <dt className="w-20 shrink-0 text-muted">{label}</dt>
                      <dd className="min-w-0 flex-1 break-words">{parts.filter(Boolean).join(', ')}
                        {issues.filter((i) => i.step === id2).map((i) => <span key={i.text} className="mt-1 block text-warn">{i.text}</span>)}
                      </dd>
                      {!locked && <button type="button" onClick={() => go(id2)} className="shrink-0 text-brand hover:underline">Editar<span className="sr-only"> {label}</span></button>}
                    </div>
                  ))}
                </dl>
                {c.ads.length > 0 && (
                  <ul className="max-h-72 space-y-2 overflow-y-auto text-sm" aria-label="Estrutura">
                    {plan.map((p) => (
                      <li key={p.key}>
                        <Node name={p.name} done={!!result?.ids?.[p.key]} />
                        <ul className="mt-1 space-y-1 pl-4">
                          {p.adsets.map((s) => (
                            <li key={s.key}><Node name={s.name} done={!!result?.ids?.[s.key]} muted />
                              <ul className="mt-1 space-y-1 pl-4">{s.ads.map((a) => <li key={a.key}><Node name={a.name} done={!!result?.ids?.[a.key]} muted /></li>)}</ul>
                            </li>
                          ))}
                        </ul>
                      </li>
                    ))}
                  </ul>
                )}
                <div>
                  <p className="text-sm text-muted">Gasto por dia quando ativa</p>
                  <p className="text-2xl font-semibold tabular-nums">{total}</p>
                  {budgetCount > 1 && <p className="text-sm text-muted">{budgetCount} x {money(c.budgetCents, currency)}</p>}
                </div>
                {result?.warnings?.map((w) => <p key={w} className="text-sm text-warn">{w}</p>)}
                {status === 'done' ? (
                  <a href={`https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=${c.accountId}`} target="_blank" rel="noreferrer" className="btn">Abrir no Gerenciador de Anúncios</a>
                ) : locked ? (
                  <div className="space-y-3">
                    <p className="text-sm text-muted">O envio parou no meio, com {plural(created, 'item criado', 'itens criados')}. A campanha está pausada. Continuar cria só o que falta.</p>
                    <button type="button" onClick={() => setDialog('publish')} disabled={!!busy} className="btn btn-primary">{busy ? 'Enviando...' : 'Continuar envio'}</button>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => setDialog('publish')} disabled={!canSend} className="btn btn-primary"><Icon name="launch" /> {busy === 'send' ? 'Enviando...' : 'Publicar na Meta'}</button>
                    <button type="button" onClick={() => run('send', () => send(false, false))} disabled={!canSend} className="btn" title="Cria campanha, conjuntos e anúncios pausados. Não gasta nada.">{busy === 'send' ? 'Criando...' : 'Criar na Meta como rascunho (pausada)'}</button>
                    <button type="button" onClick={() => run('check', () => send(false, true))} disabled={!canSend} className="btn">{busy === 'check' ? 'Conferindo...' : 'Conferir sem criar'}</button>
                    <button type="button" onClick={() => setDialog('template')} disabled={!!busy} className="btn">Salvar como modelo</button>
                  </div>
                )}
              </>
            )}
          </fieldset>

          {step !== 'revisao' && (
            <div className="flex flex-wrap items-center gap-3 border-t border-line px-4 py-3 md:px-6">
              {at > 0 && <button type="button" onClick={() => go(STEPS[at - 1].id)} className="btn">Voltar</button>}
              <p className="min-w-0 flex-1 text-sm text-muted">{seen.has(step) && missing.length ? missing[0].text : ''}</p>
              <button type="button" onClick={() => go(STEPS[at + 1].id)} className="btn btn-primary">{at === STEPS.length - 2 ? 'Revisar' : `Ir para ${STEPS[at + 1].label.toLowerCase()}`}</button>
            </div>
          )}
        </div>

        <aside className="space-y-4 lg:col-span-2 2xl:col-span-1 2xl:sticky 2xl:top-6">
          <AdPreview c={c} pageName={page?.name ?? ''} selected={shown} onSelect={setShown} />
          {c.ads.length > 0 && <p className="px-1 text-sm text-muted">{plural(plan.length, 'campanha', 'campanhas')}, {plural(adsets, 'conjunto', 'conjuntos')}, {plural(c.ads.length, 'anúncio', 'anúncios')}. <span className="tabular-nums text-fg">{total}</span> por dia.</p>}
        </aside>
      </div>

      {dialog === 'publish' && (
        <PublishDialog summary={`${plural(plan.length, 'campanha', 'campanhas')}, ${plural(adsets, 'conjunto', 'conjuntos')} e ${plural(c.ads.length, 'anúncio', 'anúncios')} na conta ${data.accounts.find((a) => a.id === c.accountId)?.name ?? c.accountId}.`} total={total}
                       onClose={() => setDialog(null)} onConfirm={(activate) => { setDialog(null); void run('send', () => send(activate, false)) }} />
      )}
      {dialog === 'pixel' && options && (
        <PixelDialog business={options.business?.name ?? ''} account={data.accounts.find((a) => a.id === c.accountId)?.name ?? ''} suggestion={data.offers.find((o) => o.id === c.offerId)?.name ?? ''} onClose={() => setDialog(null)}
                     onCreate={async (name) => {
                       const p = await call('/api/launch/pixel', { dashboardId, accountId: c.accountId, name })
                       setOptions((o) => o && { ...o, pixels: [{ id: p.id, name: p.name }, ...o.pixels] })
                       set({ pixelId: p.id })
                       setDialog(null)
                       setNotice(p.warning ? { tone: 'bad', text: p.warning } : { tone: 'good', text: `Pixel "${p.name}" criado e escolhido nesta campanha. ID: ${p.id}`, help: 'O ID aparece embaixo do campo Pixel, com botão de copiar. O token da API de Conversões só sai pelo Gerenciador de Eventos: use o link "Gerar token" ali e cadastre ID e token em Ofertas.' })
                     }} />
      )}
      {dialog === 'template' && <TemplateDialog onClose={() => setDialog(null)} onSave={async (name) => { await call('/api/launch', { dashboardId, template: true, name, config: c }); await reload(); setDialog(null); setNotice({ tone: 'good', text: `Modelo "${name}" salvo. Ele aparece no começo desta tela.` }) }} />}
      {dialog === 'duplicate' && id && (
        <DuplicateDraftModal
          dashboardId={dashboardId}
          source={{ id, name: c.name || 'Sem nome' }}
          existingNames={data.launches.filter((l) => l.status !== 'template').map((l) => l.name)}
          onClose={() => setDialog(null)}
          onCreated={async (created, openFirst) => {
            if (openFirst && created[0]) {
              const full = await fetch(`/api/launch?${new URLSearchParams({ dashboardId, id: created[0].id })}`).then((r) => (r.ok ? r.json() : null)).catch(() => null)
              if (full) {
                setId(full.id)
                setStatus('draft')
                setResult(undefined)
                setC(full.config)
                setDirty(false)
                setNotice({ tone: 'good', text: `Cópia “${full.name}” criada e aberta para edição.` })
              }
            } else {
              setNotice({ tone: 'good', text: `${created.length} ${created.length === 1 ? 'rascunho criado' : 'rascunhos criados'} na lista. Você pode publicar em lote na tela anterior.` })
            }
            await reload()
          }}
        />
      )}
    </div>
  )
}

/** Codigo base do Meta Pixel: so muda o ID. */
const pixelCode = (id: string) => `<!-- Meta Pixel Code -->
<script>
!function(f,b,e,v,n,t,s)
{if(f.fbq)return;n=f.fbq=function(){n.callMethod?
n.callMethod.apply(n,arguments):n.queue.push(arguments)};
if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
n.queue=[];t=b.createElement(e);t.async=!0;
t.src=v;s=b.getElementsByTagName(e)[0];
s.parentNode.insertBefore(t,s)}(window, document,'script',
'https://connect.facebook.net/en_US/fbevents.js');
fbq('init', '${id}');
fbq('track', 'PageView');
</script>
<noscript><img height="1" width="1" style="display:none"
src="https://www.facebook.com/tr?id=${id}&ev=PageView&noscript=1"/></noscript>
<!-- End Meta Pixel Code -->`

function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false)
  return (
    <button type="button" onClick={() => { void navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1400) }}
            className={`btn h-8 shrink-0 px-2.5 text-xs transition-colors ${done ? 'border-good/50 text-good' : ''}`}>
      <Icon name={done ? 'check' : 'copy'} className="h-3.5 w-3.5" />{done ? 'Copiado' : label}
    </button>
  )
}

/** ID, codigo do <head> e token da API de Conversoes do pixel escolhido. */
function PixelKit({ id }: { id: string }) {
  const [open, setOpen] = useState(false)
  const code = pixelCode(id)
  return (
    <div className="divide-y divide-line rounded-lg border border-line bg-ink/40 text-sm">
      <div className="flex items-center gap-3 px-3 py-2.5">
        <span className="min-w-0 flex-1"><span className="block text-xs text-muted">ID do pixel · no checkout, desligue o evento de compra (a compra vai pela API)</span><span className="block truncate font-mono tabular-nums">{id}</span></span>
        <CopyButton text={id} label="Copiar ID" />
      </div>
      <div className="px-3 py-2.5">
        <div className="flex items-center gap-3">
          <span className="min-w-0 flex-1"><span className="block text-xs text-muted">Código do pixel · vai no &lt;head&gt; da página</span>
            <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="text-xs text-brand hover:underline">{open ? 'Esconder código' : 'Ver código'}</button></span>
          <CopyButton text={code} label="Copiar código" />
        </div>
        <div className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${open ? 'mt-2 grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}>
          <pre className="overflow-hidden rounded-md border border-line bg-ink p-3 font-mono text-[11px] leading-relaxed text-fg"><code className="block max-h-56 overflow-auto">{code}</code></pre>
        </div>
      </div>
      <div className="flex items-center gap-3 px-3 py-2.5">
        <span className="min-w-0 flex-1"><span className="block text-xs text-muted">Token da API de Conversões</span><span className="block text-xs">Gerado no Gerenciador de Eventos. Depois, cadastre em Ofertas.</span></span>
        <a href={`https://business.facebook.com/events_manager2/list/dataset/${id}/settings`} target="_blank" rel="noreferrer" className="btn h-8 shrink-0 px-2.5 text-xs">Gerar token</a>
      </div>
    </div>
  )
}

function TreeRow({ depth, icon, thumb, name, meta, action, strong, active, onClick }: { depth: 0 | 1 | 2; icon: string; thumb?: string; name: string; meta?: string; action?: React.ReactNode; strong?: boolean; active?: boolean; onClick?: () => void }) {
  return (
    <div onClick={onClick} className={`group relative flex min-h-10 items-center gap-2 border-b border-line py-1.5 pr-2 transition-colors last:border-b-0 ${onClick ? 'cursor-pointer' : ''} ${active ? 'bg-brand/15 before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-brand' : 'hover:bg-panel-2/60'}`} style={{ paddingLeft: 10 + depth * 18 }}>
      {thumb ? <img src={thumb} alt="" className="h-7 w-7 shrink-0 rounded object-cover" /> : <Icon name={icon as any} className={`h-4 w-4 shrink-0 ${depth === 0 ? 'text-brand' : 'text-muted'}`} />}
      {onClick ? <button type="button" onClick={(e) => { e.stopPropagation(); onClick() }} aria-current={active ? 'true' : undefined} className={`min-w-0 flex-1 truncate text-left ${strong ? 'font-medium' : ''}`} title={name}>{name}</button>
               : <span className={`min-w-0 flex-1 truncate ${strong ? 'font-medium' : ''}`} title={name}>{name}</span>}
      {meta && <span className="shrink-0 text-xs tabular-nums text-muted">{meta}</span>}
      {/* Remover / + Criativo nao podem abrir a etapa da linha. */}
      {action && <span className="contents" onClick={(e) => e.stopPropagation()}>{action}</span>}
    </div>
  )
}

/** "+ Criativo" num conjunto: os arquivos escolhidos entram nele. */
function AddInto({ onFiles }: { onFiles: (files: File[]) => void }) {
  return (
    <label className="btn h-7 shrink-0 cursor-pointer px-2 text-xs focus-within:border-brand">
      <Icon name="plus" className="h-3.5 w-3.5" /> Criativo
      <input type="file" multiple accept="image/*,video/*" className="sr-only" onChange={(e) => { onFiles([...(e.target.files ?? [])]); e.target.value = '' }} />
    </label>
  )
}

const ages = (from: number) => Array.from({ length: 66 - from }, (_, i) => from + i)
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

function Node({ name, done, muted }: { name: string; done: boolean; muted?: boolean }) {
  return <span className={`flex items-center gap-1.5 ${muted ? 'text-muted' : 'font-medium'}`}><span className="truncate" title={name}>{name || 'Sem nome'}</span>{done && <><Icon name="check" className="h-3.5 w-3.5 text-good" /><span className="sr-only">criado</span></>}</span>
}

const list = <T,>(keys: T[], names: [T, string][]) => { const all = keys.map((k) => names.find(([x]) => x === k)?.[1] ?? String(k)); return all.length > 4 ? `${all.slice(0, 3).join(', ')} e mais ${all.length - 3}` : all.join(', ') }

const LevelTitle = ({ icon, kind, text }: { icon: string; kind: string; text: string }) => (
  <div className="flex items-center gap-3">
    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-brand/15 text-brand"><Icon name={icon as any} className="h-[18px] w-[18px]" /></span>
    <span className="min-w-0"><span className="block text-xs uppercase tracking-wide text-muted">{kind}</span><span className="block truncate text-lg font-semibold">{text}</span></span>
  </div>
)

const Title = ({ text }: { text: string }) => <h2 className="text-lg font-semibold">{text}</h2>

function Money({ label, hint, cents, onChange }: { label: string; hint?: string; cents: number; onChange: (cents: number) => void }) {
  const [text, setText] = useState(cents ? (cents / 100).toFixed(2).replace('.', ',') : '')
  return (
    <Field label={label} hint={hint}>
      <input inputMode="decimal" value={text} placeholder="0,00" className="field w-full tabular-nums sm:w-44"
             onChange={(e) => { const v = e.target.value.replace(/[^\d.,]/g, ''); setText(v); onChange(Math.round(Number(v.includes(',') ? v.replace(/\./g, '').replace(',', '.') : v) * 100) || 0) }} />
    </Field>
  )
}

function PixelDialog({ business, account, suggestion, onClose, onCreate }: { business: string; account: string; suggestion: string; onClose: () => void; onCreate: (name: string) => Promise<void> }) {
  const [name, setName] = useState(suggestion)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try { await onCreate(name.trim()) } catch (err) { setError([errMessage(err), errHelp(err)].filter(Boolean).join(' ')); setBusy(false) }
  }
  return (
    <Modal title="Criar pixel na Meta" description={business ? `Ele é criado na BM ${business} e liberado para a conta ${account}.` : `Ele é criado na conta ${account}.`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Nome do pixel" hint="A Meta não deixa apagar um pixel depois de criado."><input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={100} placeholder="Ex: computacion-movimento" className="field w-full" /></Field>
        {error && <p role="alert" className="text-sm text-bad">{error}</p>}
        <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className="btn">Cancelar</button><button disabled={busy || !name.trim()} className="btn btn-primary">{busy ? 'Criando...' : 'Criar pixel'}</button></div>
      </form>
    </Modal>
  )
}

function Drop({ disabled, onFiles, title = 'Arraste imagens e vídeos ou clique para escolher', text = 'JPG, PNG, MP4 ou MOV' }: { disabled: boolean; onFiles: (files: File[]) => void; title?: string; text?: string }) {
  const [over, setOver] = useState(false)
  return (
    <label onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
           onDrop={(e) => { e.preventDefault(); setOver(false); if (!disabled) onFiles([...e.dataTransfer.files]) }}
           className={`flex min-h-24 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed px-4 py-5 text-center text-sm transition-colors focus-within:border-brand ${over ? 'border-brand bg-brand/10' : 'border-line bg-ink hover:border-muted'} ${disabled ? 'pointer-events-none opacity-50' : ''}`}>
      <Icon name="launch" className="h-5 w-5 text-brand" />
      <span className="font-medium">{title}</span>
      <span className="text-muted">{text}</span>
      <input type="file" multiple accept="image/*,video/*" disabled={disabled} className="sr-only" onChange={(e) => { onFiles([...(e.target.files ?? [])]); e.target.value = '' }} />
    </label>
  )
}

function PublishDialog({ summary, total, onClose, onConfirm }: { summary: string; total: string; onClose: () => void; onConfirm: (activate: boolean) => void }) {
  const [activate, setActivate] = useState(false)
  return (
    <Modal title="Publicar na Meta" description={summary} onClose={onClose}
           footer={<><button onClick={onClose} className="btn">Cancelar</button><button onClick={() => onConfirm(activate)} className="btn btn-primary">{activate ? 'Criar e ativar' : 'Criar pausada'}</button></>}>
      <div role="radiogroup" aria-label="Como publicar" className="space-y-3">
        {([[false, 'Criar pausada', 'Não gasta nada. Você revisa e ativa a campanha quando quiser.'], [true, 'Criar e ativar agora', `Começa a rodar depois da revisão da Meta e pode gastar cerca de ${total} por dia.`]] as const).map(([v, title, text]) => (
          <label key={title} className={`flex cursor-pointer gap-3 rounded-lg border p-3 ${activate === v ? 'border-brand bg-brand/10' : 'border-line'}`}>
            <input type="radio" name="activate" checked={activate === v} onChange={() => setActivate(v)} className="mt-1 accent-brand" />
            <span><span className="block text-sm font-medium">{title}</span><span className="block text-sm text-muted">{text}</span></span>
          </label>
        ))}
      </div>
    </Modal>
  )
}

function TemplateDialog({ onClose, onSave }: { onClose: () => void; onSave: (name: string) => Promise<void> }) {
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  return (
    <Modal title="Salvar como modelo" description="Guarda tudo, menos o nome da campanha, o horário e os arquivos." onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); onSave(name.trim()).catch((err) => setError(err.message)) }}>
        <Field label="Nome do modelo"><input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Ex: Espanhol mundo, CBO 20" className="field w-full" /></Field>
        {error && <p role="alert" className="text-sm text-bad">{error}</p>}
        <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className="btn">Cancelar</button><button disabled={!name.trim()} className="btn btn-primary">Salvar modelo</button></div>
      </form>
    </Modal>
  )
}
