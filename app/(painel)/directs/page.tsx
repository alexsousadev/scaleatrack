'use client'

import type { Rule } from '@/lib/directs/dm-rules'
import { useCallback, useEffect, useState } from 'react'
import { CopyBox, Empty, Field, Loading, Switch, usePanel } from '../../components/ui/ui'

type Data = {
  accounts: { profileId: string; username: string }[]
  profileId: string
  configured: boolean
  automations: (Rule & { profile_id: string })[]
  events: { event_id: string; username: string; from_id: string; text: string; status: string; created_at: string }[]
  media: { id: string; caption?: string; thumbnail_url?: string; media_url?: string }[]
}

const TRIGGERS = { comment: 'Comentário', story: 'Resposta a Story', dm: 'Mensagem no direct' }
const EMPTY = { profileId: '', trigger: 'comment', keyword: '', any: false, typos: false, mediaId: '', dm: '', buttonTitle: '', buttonUrl: '', reply: '' }

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />{label}</label>
}

type MissedComment = { id: string; mediaId: string; permalink: string; username: string; text: string; at: string; error: string }

function Missed({ dashboardId, profileId, onSent }: { dashboardId: string; profileId: string; onSent: () => void }) {
  const [list, setList] = useState<MissedComment[] | null>(null)
  const [error, setError] = useState('')
  const [sending, setSending] = useState('')

  const load = useCallback(async () => {
    setList(null); setError('')
    const res = await fetch(`/api/directs/pending?${new URLSearchParams({ dashboardId, profileId })}`, { cache: 'no-store' }).catch(() => null)
    const json = await res?.json().catch(() => null)
    if (res?.ok) setList(json.comments)
    else { setList([]); setError(json?.error || 'Não foi possível buscar os comentários.') }
  }, [dashboardId, profileId])
  useEffect(() => { void load() }, [load])

  const send = async (c: MissedComment) => {
    setSending(c.id); setError('')
    const res = await fetch('/api/directs/pending', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dashboardId, profileId, commentId: c.id, mediaId: c.mediaId }) }).catch(() => null)
    const json = await res?.json().catch(() => null)
    setSending('')
    if (res?.ok) { setList((l) => l?.filter((x) => x.id !== c.id) ?? l); onSent() }
    else setError(`@${c.username}: ${json?.error || 'não foi possível enviar.'}`)
  }

  return (
    <section className="card p-4 md:p-5">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className="font-semibold">Comentaram e ainda não receberam{list?.length ? ` (${list.length})` : ''}</h2>
        <button type="button" className="btn" disabled={!list} onClick={() => void load()}>Atualizar</button>
      </div>
      <p className="mb-2 text-xs text-muted">Comentários dos últimos 7 dias, nos 25 posts mais recentes, que combinam com uma automação ligada.</p>
      {error && <p role="alert" className="mb-2 text-sm text-bad">{error}</p>}
      {!list ? <Loading rows={2} /> : !list.length ? <Empty>Ninguém esperando.</Empty> : (
        <div className="divide-y divide-line/60">
          {list.map((c) => (
            <div key={c.id} className="flex items-center gap-3 py-3 text-sm">
              <div className="mr-auto min-w-0">
                <b>@{c.username}</b> <span className="text-xs text-muted">{new Date(c.at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</span>
                {c.permalink && <a href={c.permalink} target="_blank" rel="noreferrer" className="ml-2 text-xs underline">ver post</a>}
                <div className="break-words text-muted">{c.text}</div>
                {c.error && <div className="text-xs text-bad">{c.error}</div>}
              </div>
              <button type="button" className="btn btn-primary" disabled={!!sending} onClick={() => void send(c)}>{sending === c.id ? 'Enviando...' : 'Enviar'}</button>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

export default function DirectsPage() {
  const { dashboardId } = usePanel()
  const [data, setData] = useState<Data | null>(null)
  const [form, setForm] = useState(EMPTY)
  const [editing, setEditing] = useState<number | null>(null)
  const [profile, setProfile] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    if (!dashboardId) return
    const res = await fetch(`/api/directs?${new URLSearchParams({ dashboardId, profileId: profile })}`, { cache: 'no-store' }).catch(() => null)
    if (!res?.ok) { setError('Não foi possível carregar os directs.'); return }
    setData(await res.json())
  }, [dashboardId, profile])
  useEffect(() => { setError(''); void load() }, [load])

  if (!data) return error ? <p role="alert" className="text-sm text-bad">{error}</p> : <Loading rows={4} />

  const post = async (body: object) => {
    setBusy(true); setError('')
    const res = await fetch('/api/directs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dashboardId, ...body }) }).catch(() => null)
    const json = await res?.json().catch(() => null)
    if (res?.ok) await load()
    else setError(json?.error || 'Não foi possível salvar.')
    setBusy(false)
    return !!res?.ok
  }
  const set = (patch: Partial<typeof EMPTY>) => setForm({ ...form, ...patch })
  const isComment = form.trigger === 'comment'
  const edit = (r: Data['automations'][number]) => {
    setEditing(r.id)
    setProfile(r.profile_id)
    setForm({
      profileId: r.profile_id, trigger: r.trigger, keyword: r.keyword === '*' ? '' : r.keyword, any: r.keyword === '*',
      typos: !!r.typos, mediaId: r.media_id, dm: r.dm, buttonTitle: r.button_title, buttonUrl: r.button_url, reply: r.reply,
    })
    document.getElementById('automacao')?.scrollIntoView({ behavior: 'smooth' })
  }

  return (
    <div className="space-y-6">
      {error && <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 px-4 py-3 text-sm text-bad">{error}</p>}

      <section className="card space-y-3 p-4 md:p-5">
        <h2 className="font-semibold">Contas conectadas</h2>
        {!data.configured && <p className="text-sm text-bad">Defina IG_APP_ID, IG_APP_SECRET e IG_WEBHOOK_VERIFY_TOKEN no servidor.</p>}
        <p className="text-sm">
          {data.accounts.length ? data.accounts.map((a) => `@${a.username}`).join(', ') : 'Nenhuma conta ainda.'}{' '}
          <a href="/organico" className="underline">Conectar pelo perfil no Orgânico</a>
        </p>
        <div><span className="text-xs text-muted">URL do webhook no app da Meta</span><CopyBox text={`${window.location.origin}/api/instagram/webhook`} /></div>
      </section>

      <form id="automacao" className="card space-y-4 p-4 md:p-5" onSubmit={async (e) => { e.preventDefault(); if (await post({ action: editing ? 'update' : 'create', id: editing ?? undefined, automation: { ...form, profileId: data.profileId } })) { setForm(EMPTY); setEditing(null) } }}>
        <h2 className="font-semibold">{editing ? 'Editar automação' : 'Nova automação'}</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Perfil">
            <select className="field w-full" value={data.profileId} onChange={(e) => { setProfile(e.target.value); set({ mediaId: '' }) }}>
              {data.accounts.map((a) => <option key={a.profileId} value={a.profileId}>@{a.username}</option>)}
            </select>
          </Field>
          <Field label="Quando alguém mandar">
            <select className="field w-full" value={form.trigger} onChange={(e) => set({ trigger: e.target.value })}>
              {Object.entries(TRIGGERS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </Field>
          <Field label="Palavras-chave (separe por vírgula)">
            <input className="field w-full" disabled={form.any} value={form.keyword} onChange={(e) => set({ keyword: e.target.value })} placeholder="ebook, quero" />
          </Field>
        </div>
        <div className="flex flex-wrap gap-4">
          <Check label="Responder a qualquer texto" checked={form.any} onChange={(any) => set({ any })} />
          <Check label="Aceitar um erro de digitação (5+ letras)" checked={form.typos} onChange={(typos) => set({ typos })} />
        </div>
        {isComment && data.media.length > 0 && (
          <div>
            <span className="mb-2 block text-xs text-muted">Em qual post</span>
            <div className="flex max-h-56 flex-wrap gap-2 overflow-auto">
              <button type="button" onClick={() => set({ mediaId: '' })} className={`h-20 w-20 rounded-lg border-2 text-xs ${form.mediaId ? 'border-line' : 'border-accent'}`}>Todos</button>
              {data.media.map((m) => (
                <button type="button" key={m.id} title={m.caption} aria-pressed={form.mediaId === m.id} onClick={() => set({ mediaId: m.id })} className={`h-20 w-20 overflow-hidden rounded-lg border-2 ${form.mediaId === m.id ? 'border-accent' : 'border-line'}`}>
                  <img src={m.thumbnail_url ?? m.media_url} alt={m.caption?.slice(0, 60) ?? 'Post'} className="h-full w-full object-cover" />
                </button>
              ))}
            </div>
          </div>
        )}
        <Field label="Mensagem no direct" hint={`Para variar, separe as versões com uma linha só com ---. Uma é sorteada a cada envio.${isComment ? ' {usuario} vira o @ de quem comentou.' : ''}`}>
          <textarea rows={14} maxLength={7000} className="field h-auto min-h-80 w-full py-2 resize-y leading-relaxed [field-sizing:content]" value={form.dm} onChange={(e) => set({ dm: e.target.value })} />
        </Field>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Texto do botão (opcional)"><input className="field w-full" maxLength={20} value={form.buttonTitle} onChange={(e) => set({ buttonTitle: e.target.value })} /></Field>
          <Field label="Link do botão" hint="Sai com utm_source=ig_direct para a venda aparecer atribuída."><input type="url" className="field w-full" placeholder="https://" value={form.buttonUrl} onChange={(e) => set({ buttonUrl: e.target.value })} /></Field>
        </div>
        {isComment && <Field label="Resposta pública no comentário (opcional)" hint="Para variar, separe as versões com uma linha só com ---. Uma é sorteada a cada envio."><textarea rows={14} maxLength={7000} className="field h-auto min-h-80 w-full py-2 resize-y leading-relaxed [field-sizing:content]" value={form.reply} onChange={(e) => set({ reply: e.target.value })} /></Field>}
        <div className="flex gap-2">
          <button className="btn btn-primary" disabled={busy || !data.accounts.length}>{editing ? 'Salvar alterações' : 'Salvar automação'}</button>
          {editing && <button type="button" className="btn" onClick={() => { setEditing(null); setForm(EMPTY) }}>Cancelar</button>}
        </div>
      </form>

      <section className="card p-4 md:p-5">
        <h2 className="mb-2 font-semibold">Automações</h2>
        {!data.automations.length ? <Empty>Nenhuma automação ainda.</Empty> : (
          <div className="divide-y divide-line/60">
            {data.automations.map((r) => (
              <div key={r.id} className="flex items-center gap-3 py-3">
                <div className="mr-auto min-w-0">
                  <div className="text-sm font-medium">{r.keyword === '*' ? 'Qualquer texto' : r.keyword} <span className="font-normal text-muted">· @{data.accounts.find((a) => a.profileId === r.profile_id)?.username ?? 'desconectada'} · {TRIGGERS[r.trigger]}{r.media_id ? ' · um post' : ''}</span></div>
                  <div className="truncate text-xs text-muted">{r.dm}</div>
                </div>
                <Switch checked={!!r.active} onChange={() => void post({ action: 'toggle', id: r.id })} label={`Automação ${r.keyword}`} />
                <button className="btn" disabled={busy} onClick={() => edit(r)}>Editar</button>
                <button className="btn btn-danger" disabled={busy} onClick={() => { if (confirm('Excluir esta automação?')) { if (editing === r.id) { setEditing(null); setForm(EMPTY) } void post({ action: 'delete', id: r.id }) } }}>Excluir</button>
              </div>
            ))}
          </div>
        )}
      </section>

      {data.profileId && dashboardId && <Missed key={data.profileId} dashboardId={dashboardId} profileId={data.profileId} onSent={load} />}

      <section className="card p-4 md:p-5">
        <h2 className="mb-2 font-semibold">Últimos disparos</h2>
        {!data.events.length ? <Empty>Nenhum disparo ainda.</Empty> : (
          <div className="divide-y divide-line/60">
            {data.events.map((e) => (
              <div key={e.event_id} className="py-3 text-sm">
                <b>{e.username ? `@${e.username}` : e.from_id}</b> <span className="text-xs text-muted">{new Date(`${e.created_at.replace(' ', 'T')}Z`).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</span>
                <div className="break-words text-muted">{e.text}</div>
                <div className={`text-xs ${e.status.startsWith('erro') ? 'text-bad' : 'text-muted'}`}>{e.status}</div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
