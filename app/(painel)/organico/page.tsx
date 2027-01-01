'use client'

import { useEffect, useMemo, useState } from 'react'
import { errMessage } from '@/lib/errors'
import { ReelScheduler } from './reels-scheduler'
import { PLATFORMS, POST_STATUS, PROFILE_STATUS } from '@/lib/organic/profiles'
import Icon from '../../components/ui/icons'
import { Card, CardGroup, Empty, Field, Loading, Modal, Table, money, num, usePanel, useQuery } from '../../components/ui/ui'

type Profile = { igUsername?: string | null; id: string; handle: string; name: string; niche: string; platform: string; language: string; status: string; product: string; priceCents: number; bioLink: string; organicLinkId: string | null; followers: number; notes: string; folder: string; stats: { clicks: number; visits: number; sales: number; revenue: number } | null }
type Post = { id: string; profileId: string; code: string; title: string; ctaWord: string; status: string; scriptPath: string; videoPath: string; postUrl: string; plannedDate: string | null; postedAt: string | null; views: number; comments: number; saves: number; notes: string }

const label = (list: readonly (readonly [string, string])[], v: string) => list.find(([id]) => id === v)?.[1] ?? v
const toCents = (v: string) => Math.round(Number(v.replace(/\./g, '').replace(',', '.')) * 100) || 0
const fromCents = (c: number) => (c ? (c / 100).toFixed(2).replace('.', ',') : '')
const day = (d: string | null) => (d ? d.split('-').reverse().join('/') : '—')
const PROFILE_TONE: Record<string, string> = { ativo: 'text-good', testando: 'text-warn', criando: 'text-muted', pausado: 'text-muted', morto: 'text-bad' }
const POST_TONE: Record<string, string> = { postado: 'text-good', agendado: 'text-warn', video: 'text-warn', roteiro: 'text-muted', ideia: 'text-muted' }

async function send(method: string, url: string, body: object) {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
  const j = await res?.json().catch(() => null)
  if (!res?.ok) throw new Error(j?.error || 'Não foi possível salvar. Tente novamente.')
  return j
}

export default function OrganicPage() {
  const { dashboardId, currency } = usePanel()
  const query = useQuery()
  const [data, setData] = useState<{ profiles: Profile[]; posts: Post[]; links: { id: string; label: string }[] } | null>(null)
  const [error, setError] = useState('')
  const [profileForm, setProfileForm] = useState<any>(null)
  const [postForm, setPostForm] = useState<any>(null)
  const [fProfile, setFProfile] = useState('')
  const [fStatus, setFStatus] = useState('')

  // Volta do login do Instagram: mostra o resultado e limpa o endereco.
  const [picking, setPicking] = useState(false)
  const [warning, setWarning] = useState('')
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null)
  useEffect(() => {
    const q = new URLSearchParams(window.location.search)
    const ig = q.get('ig')
    if (!ig) return
    setWarning(q.get('aviso') || '')
    window.history.replaceState(null, '', window.location.pathname)
    if (ig === 'escolher') { setPicking(true); return }
    setNotice(ig === 'ok' ? { ok: true, text: `Conectado: @${q.get('msg')}.` } : { ok: false, text: q.get('msg') || 'Falha ao conectar.' })
  }, [])
  const load = () => {
    if (!query) return
    fetch(`/api/organic/profiles?${query}`).then(async (r) => {
      const j = await r.json()
      if (!r.ok) throw new Error(j.error)
      setData(j); setError('')
    }).catch((e) => setError(e.message))
  }
  useEffect(load, [query])

  const byProfile = useMemo(() => new Map((data?.profiles ?? []).map((p) => [p.id, p])), [data])
  if (!data) return error ? <p role="alert" className="card p-4 text-sm text-bad">{error}</p> : <Loading />

  const posted = data.posts.filter((p) => p.status === 'postado')
  const views = posted.reduce((s, p) => s + p.views, 0)
  const sales = data.profiles.reduce((s, p) => s + (p.stats?.sales ?? 0), 0)
  const revenue = data.profiles.reduce((s, p) => s + (p.stats?.revenue ?? 0), 0)
  const rows = data.posts.filter((p) => (!fProfile || p.profileId === fProfile) && (!fStatus || p.status === fStatus))
  const del = (url: string, id: string, what: string) => { if (confirm(`Excluir ${what}?`)) send('DELETE', url, { dashboardId, id }).then(load).catch((e) => setError(e.message)) }

  return (
    <div className="space-y-6">
      <CardGroup className="grid-cols-2 xl:grid-cols-4">
        <Card label="Perfis" value={String(data.profiles.length)} hint={`${data.profiles.filter((p) => p.status === 'ativo' || p.status === 'testando').length} ativos ou em teste`} />
        <Card label="Reels postados" value={String(posted.length)} hint={`${data.posts.length - posted.length} na fila`} />
        <Card label="Views dos reels" value={num(views)} />
        <Card label="Vendas orgânicas" value={String(sales)} hint={sales ? money(revenue, currency) : 'Vincule o link da bio de cada perfil'} tone={sales ? 'good' : 'neutral'} />
      </CardGroup>
      {warning && <p role="alert" className="text-sm text-bad">{warning}</p>}
      {notice && <p role="status" className={`text-sm ${notice.ok ? 'text-good' : 'text-bad'}`}>{notice.text}</p>}
      {picking && dashboardId && <PickAccounts dashboardId={dashboardId} onClose={() => setPicking(false)} onDone={(n) => { setPicking(false); setNotice(n); load() }} />}
      {error && <p role="alert" className="text-sm text-bad">{error}</p>}

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-semibold">Perfis</h2>
          <div className="flex flex-wrap gap-2">
            <a href={`/api/instagram/oauth/start?${new URLSearchParams({ dashboardId })}`} className="btn">Importar do Instagram</a>
            <button onClick={() => setProfileForm({ handle: '', name: '', niche: '', platform: 'instagram', language: 'pt-BR', status: 'criando', product: '', price: '', bioLink: '', organicLinkId: '', followers: '', folder: '', notes: '' })} className="btn btn-primary"><Icon name="plus" /> Novo perfil</button>
          </div>
        </div>
        {data.profiles.length === 0 ? <Empty>Nenhum perfil cadastrado ainda.</Empty> : (
          <div className="grid gap-3 lg:grid-cols-2 xl:grid-cols-3">
            {data.profiles.map((p) => {
              const mine = data.posts.filter((x) => x.profileId === p.id)
              return (
                <article key={p.id} className="card space-y-3 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="truncate font-semibold">{p.name || `@${p.handle}`}</h3>
                      <p className="truncate text-xs text-muted">@{p.handle} · {label(PLATFORMS, p.platform)} · {p.language}</p>
                    </div>
                    <span className={`shrink-0 text-xs font-medium ${PROFILE_TONE[p.status] ?? ''}`}>{label(PROFILE_STATUS, p.status)}</span>
                  </div>
                  {p.niche && <p className="text-sm">{p.niche}</p>}
                  <p className="text-sm text-muted">{p.product ? <>Produto: <span className="text-text">{p.product}</span>{p.priceCents ? ` · ${money(p.priceCents, currency)}` : ''}</> : 'Sem produto na bio ainda.'}</p>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
                    {POST_STATUS.map(([id, name]) => { const n = mine.filter((x) => x.status === id).length; return n ? <span key={id}>{name.replace(/^\d · /, '')}: <b className="text-text">{n}</b></span> : null })}
                    {mine.length === 0 && <span>Nenhum reel cadastrado</span>}
                  </div>
                  <div className="grid grid-cols-4 gap-2 text-center text-xs">
                    <div><div className="font-semibold">{num(p.followers)}</div><div className="text-muted">seguidores</div></div>
                    <div><div className="font-semibold">{p.stats ? num(p.stats.clicks) : '—'}</div><div className="text-muted">cliques</div></div>
                    <div><div className="font-semibold">{p.stats ? p.stats.sales : '—'}</div><div className="text-muted">vendas</div></div>
                    <div><div className="font-semibold">{p.stats ? money(p.stats.revenue, currency) : '—'}</div><div className="text-muted">receita</div></div>
                  </div>
                  <div className="flex justify-end gap-1">
                    {p.platform === 'instagram' && (p.igUsername
                      ? <button title={`Conectado como @${p.igUsername}. Clique para desconectar.`} onClick={() => { if (confirm(`Desconectar @${p.igUsername}?`)) send('POST', '/api/directs', { dashboardId, action: 'disconnect', profileId: p.id }).then(load).catch((e) => setError(e.message)) }} className="btn text-good">Conectado</button>
                      : <a href={`/api/instagram/oauth/start?${new URLSearchParams({ dashboardId, profileId: p.id })}`} className="btn">Conectar Instagram</a>)}
                    <button onClick={() => setPostForm({ profileId: p.id, code: '', title: '', ctaWord: '', status: 'ideia', scriptPath: '', videoPath: '', postUrl: '', plannedDate: '', postedAt: '', views: '', comments: '', saves: '', notes: '' })} className="btn"><Icon name="plus" /> Reel</button>
                    <button aria-label="Editar" onClick={() => setProfileForm({ ...p, price: fromCents(p.priceCents), organicLinkId: p.organicLinkId ?? '', followers: String(p.followers || '') })} className="btn px-2.5"><Icon name="edit" /></button>
                    <button aria-label="Excluir" onClick={() => del('/api/organic/profiles', p.id, `o perfil @${p.handle} e seus reels`)} className="btn px-2.5"><Icon name="close" /></button>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </section>

      {dashboardId && <ReelScheduler dashboardId={dashboardId} onChange={load} />}

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold">Reels</h2>
          <div className="flex flex-wrap gap-2">
            <select value={fProfile} onChange={(e) => setFProfile(e.target.value)} className="field"><option value="">Todos os perfis</option>{data.profiles.map((p) => <option key={p.id} value={p.id}>@{p.handle}</option>)}</select>
            <select value={fStatus} onChange={(e) => setFStatus(e.target.value)} className="field"><option value="">Todos os status</option>{POST_STATUS.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select>
            <button disabled={!data.profiles.length} onClick={() => setPostForm({ profileId: fProfile || data.profiles[0]?.id, code: '', title: '', ctaWord: '', status: 'ideia', scriptPath: '', videoPath: '', postUrl: '', plannedDate: '', postedAt: '', views: '', comments: '', saves: '', notes: '' })} className="btn btn-primary"><Icon name="plus" /> Novo reel</button>
          </div>
        </div>
        <Table rows={rows} empty="Nenhum reel com esse filtro." columns={[
          { key: 'code', label: 'Código', render: (r: Post) => r.code || '—' },
          { key: 'profile', label: 'Perfil', render: (r: Post) => `@${byProfile.get(r.profileId)?.handle ?? '?'}` },
          { key: 'title', label: 'Tema / gancho', render: (r: Post) => <span className="whitespace-normal">{r.title}{r.ctaWord ? <span className="text-muted"> · comenta {r.ctaWord}</span> : null}</span> },
          { key: 'status', label: 'Status', render: (r: Post) => <span className={POST_TONE[r.status] ?? ''}>{label(POST_STATUS, r.status)}</span> },
          { key: 'date', label: 'Data', render: (r: Post) => day(r.postedAt || r.plannedDate) },
          { key: 'views', label: 'Views', align: 'right', render: (r: Post) => (r.status === 'postado' ? num(r.views) : '—') },
          { key: 'comments', label: 'Comentários', align: 'right', render: (r: Post) => (r.status === 'postado' ? num(r.comments) : '—') },
          { key: 'links', label: '', render: (r: Post) => r.postUrl ? <a href={r.postUrl} target="_blank" rel="noreferrer" className="text-accent"><Icon name="link" /></a> : null },
          { key: 'actions', label: '', align: 'right', render: (r: Post) => (
            <span className="inline-flex gap-1">
              <button aria-label="Editar" onClick={() => setPostForm({ ...r, views: String(r.views || ''), comments: String(r.comments || ''), saves: String(r.saves || ''), plannedDate: r.plannedDate ?? '', postedAt: r.postedAt ?? '' })} className="btn px-2.5"><Icon name="edit" /></button>
              <button aria-label="Excluir" onClick={() => del('/api/organic/posts', r.id, 'este reel')} className="btn px-2.5"><Icon name="close" /></button>
            </span>
          ) },
        ]} />
      </section>

      {profileForm && <ProfileForm initial={profileForm} links={data.links} onClose={() => setProfileForm(null)} onSaved={() => { setProfileForm(null); load() }} />}
      {postForm && <PostForm initial={postForm} profiles={data.profiles} onClose={() => setPostForm(null)} onSaved={() => { setPostForm(null); load() }} />}
    </div>
  )
}

function PickAccounts({ dashboardId, onClose, onDone }: { dashboardId: string; onClose: () => void; onDone: (notice: { ok: boolean; text: string }) => void }) {
  const [accounts, setAccounts] = useState<{ id: string; username: string; name: string; connected: boolean }[] | null>(null)
  const [chosen, setChosen] = useState<string[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    fetch(`/api/instagram/oauth/pending?${new URLSearchParams({ dashboardId })}`, { cache: 'no-store' })
      .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error); setAccounts(j.accounts) })
      .catch((e) => setError(e.message))
  }, [dashboardId])

  const open = (accounts ?? []).filter((a) => !a.connected)
  async function submit() {
    setBusy(true); setError('')
    const res = await fetch('/api/instagram/oauth/pending', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dashboardId, ids: chosen }) }).catch(() => null)
    const j = await res?.json().catch(() => null)
    setBusy(false)
    if (!res?.ok) { setError(j?.error || 'Não foi possível importar.'); return }
    onDone(j.failed.length ? { ok: false, text: j.failed.join(' ') } : { ok: true, text: `Conectado: ${j.done.map((u: string) => `@${u}`).join(', ')}.` })
  }

  return (
    <Modal title="Quais contas importar?" onClose={onClose}>
      <div className="space-y-3">
        {error && <p role="alert" className="text-sm text-bad">{error}</p>}
        {!accounts && !error && <p className="text-sm text-muted">Carregando...</p>}
        {accounts && !accounts.length && <p className="text-sm text-muted">A escolha expirou. Clique em Importar do Instagram de novo.</p>}
        {open.length > 1 && (
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" checked={open.every((a) => chosen.includes(a.id))} onChange={(e) => setChosen(e.target.checked ? open.map((a) => a.id) : [])} />Marcar todas
          </label>
        )}
        <div className="max-h-72 space-y-2 overflow-auto">
          {accounts?.map((a) => (
            <label key={a.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={chosen.includes(a.id)} onChange={(e) => setChosen(e.target.checked ? [...chosen, a.id] : chosen.filter((id) => id !== a.id))} />
              <span>@{a.username} <span className="text-muted">{a.connected ? '· já conectada (marque para renovar as permissões)' : a.name}</span></span>
            </label>
          ))}
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn">Cancelar</button>
          <button type="button" disabled={busy || !chosen.length} onClick={() => void submit()} className="btn btn-primary">{busy ? 'Importando...' : `Importar (${chosen.length})`}</button>
        </div>
      </div>
    </Modal>
  )
}

function useForm(initial: any) {
  const [f, setF] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return { f, set: (patch: object) => setF({ ...f, ...patch }), busy, setBusy, error, setError }
}

function ProfileForm({ initial, links, onClose, onSaved }: { initial: any; links: { id: string; label: string }[]; onClose: () => void; onSaved: () => void }) {
  const { dashboardId } = usePanel()
  const { f, set, busy, setBusy, error, setError } = useForm(initial)
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError('')
    try {
      await send(f.id ? 'PATCH' : 'POST', '/api/organic/profiles', { dashboardId, id: f.id, handle: f.handle, name: f.name, niche: f.niche, platform: f.platform, language: f.language, status: f.status, product: f.product, priceCents: toCents(String(f.price || '0')), bioLink: f.bioLink, organicLinkId: f.organicLinkId || null, followers: f.followers, folder: f.folder, notes: f.notes })
      onSaved()
    } catch (err) { setError(errMessage(err)); setBusy(false) }
  }
  return (
    <Modal title={f.id ? 'Editar perfil' : 'Novo perfil'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="@ do perfil"><input value={f.handle} onChange={(e) => set({ handle: e.target.value })} className="field w-full" placeholder="mestredemao" required /></Field>
          <Field label="Nome do projeto"><input value={f.name} onChange={(e) => set({ name: e.target.value })} className="field w-full" placeholder="Mestre de Mão" /></Field>
          <Field label="Nicho"><input value={f.niche} onChange={(e) => set({ niche: e.target.value })} className="field w-full" placeholder="Pintores, orçamento por m²" /></Field>
          <Field label="Status"><select value={f.status} onChange={(e) => set({ status: e.target.value })} className="field w-full">{PROFILE_STATUS.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></Field>
          <Field label="Plataforma"><select value={f.platform} onChange={(e) => set({ platform: e.target.value })} className="field w-full">{PLATFORMS.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></Field>
          <Field label="Idioma"><input value={f.language} onChange={(e) => set({ language: e.target.value })} className="field w-full" placeholder="pt-BR" /></Field>
          <Field label="Produto na bio"><input value={f.product} onChange={(e) => set({ product: e.target.value })} className="field w-full" placeholder="Guia + planilha" /></Field>
          <Field label="Preço"><input inputMode="decimal" value={f.price} onChange={(e) => set({ price: e.target.value })} className="field w-full" placeholder="0,00" /></Field>
          <Field label="Seguidores"><input inputMode="numeric" value={f.followers} onChange={(e) => set({ followers: e.target.value })} className="field w-full" placeholder="0" /></Field>
          <Field label="Pasta dos arquivos"><input value={f.folder} onChange={(e) => set({ folder: e.target.value })} className="field w-full" placeholder="ORGANICO/pintores-br" /></Field>
        </div>
        <Field label="Link rastreado da bio" hint="Crie em Ofertas › Links rastreados. Com ele o painel mostra cliques, vendas e receita deste perfil."><select value={f.organicLinkId} onChange={(e) => set({ organicLinkId: e.target.value })} className="field w-full"><option value="">Sem link vinculado</option>{links.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}</select></Field>
        <Field label="Link da bio (texto livre)"><input value={f.bioLink} onChange={(e) => set({ bioLink: e.target.value })} className="field w-full" placeholder="https://..." /></Field>
        <Field label="Observações"><textarea value={f.notes} onChange={(e) => set({ notes: e.target.value })} rows={3} className="field w-full" /></Field>
        {error && <p role="alert" className="text-sm text-bad">{error}</p>}
        <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className="btn">Cancelar</button><button disabled={busy} className="btn btn-primary">{busy ? 'Salvando...' : 'Salvar'}</button></div>
      </form>
    </Modal>
  )
}

function PostForm({ initial, profiles, onClose, onSaved }: { initial: any; profiles: Profile[]; onClose: () => void; onSaved: () => void }) {
  const { dashboardId } = usePanel()
  const { f, set, busy, setBusy, error, setError } = useForm(initial)
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError('')
    try {
      await send(f.id ? 'PATCH' : 'POST', '/api/organic/posts', { dashboardId, id: f.id, profileId: f.profileId, code: f.code, title: f.title, ctaWord: f.ctaWord, status: f.status, scriptPath: f.scriptPath, videoPath: f.videoPath, postUrl: f.postUrl, plannedDate: f.plannedDate || null, postedAt: f.postedAt || null, views: f.views, comments: f.comments, saves: f.saves, notes: f.notes })
      onSaved()
    } catch (err) { setError(errMessage(err)); setBusy(false) }
  }
  return (
    <Modal title={f.id ? 'Editar reel' : 'Novo reel'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Perfil"><select value={f.profileId} onChange={(e) => set({ profileId: e.target.value })} className="field w-full">{profiles.map((p) => <option key={p.id} value={p.id}>@{p.handle}</option>)}</select></Field>
          <Field label="Status"><select value={f.status} onChange={(e) => set({ status: e.target.value })} className="field w-full">{POST_STATUS.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></Field>
          <Field label="Código"><input value={f.code} onChange={(e) => set({ code: e.target.value })} className="field w-full" placeholder="R01" /></Field>
          <Field label="Palavra do CTA (opcional)"><input value={f.ctaWord} onChange={(e) => set({ ctaWord: e.target.value })} className="field w-full" placeholder="GUIA" /></Field>
        </div>
        <Field label="Tema / gancho"><input value={f.title} onChange={(e) => set({ title: e.target.value })} className="field w-full" placeholder="Duas demãos dobram o preço?" required /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Data planejada"><input type="date" value={f.plannedDate} onChange={(e) => set({ plannedDate: e.target.value })} className="field w-full" /></Field>
          <Field label="Postado em"><input type="date" value={f.postedAt} onChange={(e) => set({ postedAt: e.target.value })} className="field w-full" /></Field>
          <Field label="Roteiro (caminho do arquivo)"><input value={f.scriptPath} onChange={(e) => set({ scriptPath: e.target.value })} className="field w-full" /></Field>
          <Field label="Vídeo (caminho do arquivo)"><input value={f.videoPath} onChange={(e) => set({ videoPath: e.target.value })} className="field w-full" /></Field>
        </div>
        <Field label="Link do reel no ar"><input value={f.postUrl} onChange={(e) => set({ postUrl: e.target.value })} className="field w-full" placeholder="https://www.instagram.com/reel/..." /></Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Views"><input inputMode="numeric" value={f.views} onChange={(e) => set({ views: e.target.value })} className="field w-full" /></Field>
          <Field label="Comentários"><input inputMode="numeric" value={f.comments} onChange={(e) => set({ comments: e.target.value })} className="field w-full" /></Field>
          <Field label="Salvamentos"><input inputMode="numeric" value={f.saves} onChange={(e) => set({ saves: e.target.value })} className="field w-full" /></Field>
        </div>
        <Field label="Observações"><textarea value={f.notes} onChange={(e) => set({ notes: e.target.value })} rows={2} className="field w-full" /></Field>
        {error && <p role="alert" className="text-sm text-bad">{error}</p>}
        <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className="btn">Cancelar</button><button disabled={busy} className="btn btn-primary">{busy ? 'Salvando...' : 'Salvar'}</button></div>
      </form>
    </Modal>
  )
}
