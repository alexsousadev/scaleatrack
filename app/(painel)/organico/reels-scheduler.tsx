'use client'

import { CHUNK, MAX_CAPTION, MAX_SIZE } from '@/lib/reels/limits'
import type { ReelJob } from '@/lib/reels/reels'
import { useCallback, useEffect, useState } from 'react'
import { Empty, Field, Modal } from '../../components/ui/ui'

type Data = { jobs: ReelJob[]; accounts: { profileId: string; username: string }[] }

const STATUS: Record<string, string> = { agendado: 'Programado', preparando: 'Enviando à Meta', processando: 'Processando na Meta', publicando: 'Publicando', publicado: 'Publicado', erro: 'Erro' }

async function post(body: object) {
  const res = await fetch('/api/reels', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
  const json = await res?.json().catch(() => null)
  if (!res?.ok) throw new Error(json?.error || 'Não foi possível salvar.')
  return json
}

/** Valor de um campo datetime-local no fuso de quem esta usando. */
const localInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)

export function ReelScheduler({ dashboardId, onChange }: { dashboardId: string; onChange: () => void }) {
  const [data, setData] = useState<Data | null>(null)
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    const res = await fetch(`/api/reels?${new URLSearchParams({ dashboardId })}`, { cache: 'no-store' }).catch(() => null)
    if (res?.ok) setData(await res.json())
  }, [dashboardId])
  useEffect(() => { void load() }, [load])

  const act = async (action: string, id: string) => {
    setError('')
    try { await post({ dashboardId, action, id }) } catch (e) { setError((e as Error).message) }
    await load(); onChange()
  }

  return (
    <section className="card p-4 md:p-5">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold">Programação de reels</h2>
          <p className="text-xs text-muted">Sai na hora marcada; a Meta pode levar alguns minutos para processar o vídeo.</p>
        </div>
        <button className="btn btn-primary" disabled={!data} onClick={() => setOpen(true)}>Programar reel</button>
      </div>
      {error && <p role="alert" className="text-sm text-bad">{error}</p>}
      {!data?.jobs.length ? <Empty>Nenhum reel programado.</Empty> : (
        <div className="divide-y divide-line/60">
          {data.jobs.map((j) => (
            <div key={j.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
              <div className="mr-auto min-w-0">
                <b>@{data.accounts.find((a) => a.profileId === j.profile_id)?.username ?? 'desconectada'}</b>
                <span className="ml-2 text-xs text-muted">{new Date(j.publish_at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</span>
                <div className="max-w-xl truncate text-muted">{j.caption || 'Sem legenda'}</div>
                <div className={`text-xs ${j.status === 'erro' ? 'text-bad' : j.status === 'publicado' ? 'text-good' : 'text-muted'}`}>{STATUS[j.status] ?? j.status}{j.error && `: ${j.error}`}</div>
              </div>
              {j.permalink && <a href={j.permalink} target="_blank" rel="noreferrer" className="btn">Ver</a>}
              {j.status === 'erro' && <button className="btn" onClick={() => void act('retry', j.id)}>Tentar de novo</button>}
              <button className="btn btn-danger" onClick={() => { if (confirm(j.status === 'publicado' ? 'Tirar da lista? O reel continua no Instagram.' : 'Cancelar este reel?')) void act('cancel', j.id) }}>{j.status === 'publicado' ? 'Remover' : 'Cancelar'}</button>
            </div>
          ))}
        </div>
      )}
      {open && data && <NewReel dashboardId={dashboardId} accounts={data.accounts} onClose={() => setOpen(false)} onDone={() => { setOpen(false); void load(); onChange() }} />}
    </section>
  )
}

function NewReel({ dashboardId, accounts, onClose, onDone }: { dashboardId: string; accounts: Data['accounts']; onClose: () => void; onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState('')
  const [over, setOver] = useState(false)
  const [profileId, setProfileId] = useState(accounts[0]?.profileId ?? '')
  const [caption, setCaption] = useState('')
  const [when, setWhen] = useState(() => localInput(new Date(Date.now() + 3600_000)))
  const [now, setNow] = useState(false)
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!file) return
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  const take = (f?: File) => {
    if (!f) return
    if (!/^video\/(mp4|quicktime)$/.test(f.type)) { setError('Use um vídeo MP4 ou MOV.'); return }
    if (f.size > MAX_SIZE) { setError('O vídeo precisa ter até 100 MB.'); return }
    setError(''); setFile(f)
  }

  async function submit() {
    if (!file) return
    setError(''); setProgress(0)
    const at = now ? new Date() : new Date(when)
    try {
      const { id } = await post({ dashboardId, action: 'create', profileId, caption, size: file.size, mime: file.type, publishAt: at.toISOString(), plannedDate: localInput(at).slice(0, 10) })
      const total = Math.ceil(file.size / CHUNK)
      for (let i = 0; i < total; i++) {
        const res = await fetch(`/api/reels/chunk?${new URLSearchParams({ dashboardId, id, idx: String(i) })}`, { method: 'PUT', body: file.slice(i * CHUNK, (i + 1) * CHUNK) })
        if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || 'O envio do vídeo falhou.')
        setProgress(Math.round(((i + 1) / total) * 100))
      }
      await post({ dashboardId, action: 'schedule', id })
      onDone()
    } catch (e) {
      setError((e as Error).message); setProgress(null)
    }
  }

  const busy = progress !== null
  return (
    <Modal title="Programar reel" onClose={busy ? () => {} : onClose} wide>
      <div className="space-y-4">
        {!accounts.length && <p className="text-sm text-bad">Conecte um perfil do Instagram primeiro.</p>}
        <label
          onDragOver={(e) => { e.preventDefault(); setOver(true) }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files[0]) }}
          className={`flex min-h-40 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-4 text-center text-sm ${over ? 'border-accent bg-accent/10' : 'border-line'}`}
        >
          {preview && file ? <video src={preview} controls className="max-h-64 rounded-lg" /> : <span className="font-medium">Arraste o vídeo aqui ou clique para escolher</span>}
          <span className="text-xs text-muted">{file ? `${file.name} · ${(file.size / 1048576).toFixed(1)} MB` : 'MP4 ou MOV, em pé (9:16), até 100 MB'}</span>
          <input type="file" accept="video/mp4,video/quicktime" className="sr-only" onChange={(e) => take(e.target.files?.[0])} />
        </label>
        <Field label="Perfil">
          <select className="field w-full" value={profileId} onChange={(e) => setProfileId(e.target.value)}>
            {accounts.map((a) => <option key={a.profileId} value={a.profileId}>@{a.username}</option>)}
          </select>
        </Field>
        <Field label="Legenda (o Reels não tem título: a primeira linha faz esse papel)">
          <textarea rows={8} maxLength={MAX_CAPTION} className="field h-auto min-h-40 w-full resize-y py-2 leading-relaxed" value={caption} onChange={(e) => setCaption(e.target.value)} />
        </Field>
        <div className="flex flex-wrap items-end gap-4">
          <div className="min-w-56 flex-1"><Field label="Dia e hora"><input type="datetime-local" className="field w-full" disabled={now} value={when} onChange={(e) => setWhen(e.target.value)} /></Field></div>
          <label className="flex h-9 items-center gap-2 text-sm"><input type="checkbox" checked={now} onChange={(e) => setNow(e.target.checked)} />Publicar agora</label>
        </div>
        {error && <p role="alert" className="text-sm text-bad">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" disabled={busy} onClick={onClose}>Cancelar</button>
          <button type="button" className="btn btn-primary" disabled={busy || !file || !profileId || (!now && !when)} onClick={() => void submit()}>
            {busy ? (progress < 100 ? `Enviando ${progress}%` : 'Finalizando...') : now ? 'Publicar agora' : 'Programar'}
          </button>
        </div>
      </div>
    </Modal>
  )
}
