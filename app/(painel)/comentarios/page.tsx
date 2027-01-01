'use client'

import { REQUIRED_COMMENT_PERMS, type CommentDiagnostic, type CommentStatus } from '@/lib/comments/comments-config'
import { useCallback, useEffect, useState } from 'react'
import { Empty, Loading, Switch, Table, usePanel } from '../../components/ui/ui'

type Settings = { enabled: boolean; words: string[]; hideLinks: boolean; autoReply: boolean; replyText: string; questions: string[] }
type Data = {
  settings: Settings; defaults: { words: string[]; questions: string[] }
  status: CommentStatus | null
  comments: { id: string; ad: string; text: string; author: string; hidden: boolean; replied: boolean; reason: string; createdAt: string }[]
}

const TOKEN_TYPE_LABEL: Record<string, string> = {
  system_user: 'Usuário do Sistema',
  user: 'Usuário',
}

function DiagnosticsBlock({ diagnostics, open }: { diagnostics: CommentDiagnostic[]; open: boolean }) {
  return (
    <details open={open} className="mt-3 rounded-lg border border-line bg-panel-2/60 p-3">
      <summary className="cursor-pointer text-xs font-medium text-fg">Diagnóstico da conexão ({diagnostics.length})</summary>
      <div className="mt-3 space-y-3">
        {diagnostics.map((d) => {
          const canCheckPerms = d.grantedPermissions.length > 0 || d.missingPermissions.length > 0
          return (
            <div key={d.accountId} className="rounded-md border border-line bg-ink/30 p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-medium text-fg">
                  {d.accountName} <span className="font-normal text-muted">({d.accountId})</span>
                </div>
                <div className="text-muted">
                  {TOKEN_TYPE_LABEL[d.tokenType] ?? 'Token'} · {d.tokenSuffix ? `••••${d.tokenSuffix}` : 'sem token'}
                </div>
              </div>
              <div className="mt-1 text-muted">
                {d.activeAds} anúncios ativos · {d.checkedStories} posts lidos · {d.visiblePages} páginas acessíveis
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {REQUIRED_COMMENT_PERMS.map((perm) => {
                  const missing = d.missingPermissions.includes(perm)
                  const granted = canCheckPerms && !missing
                  const cls = missing
                    ? 'bg-bad/15 text-bad'
                    : granted
                      ? 'bg-good/15 text-good'
                      : 'bg-panel-2 text-muted'
                  return (
                    <span key={perm} className={`tag font-mono ${cls}`}>
                      {missing ? '✗ ' : granted ? '✓ ' : ''}{perm}
                    </span>
                  )
                })}
              </div>
              {d.pageErrors.length > 0 && (
                <ul className="mt-2 space-y-1 border-t border-line/60 pt-2 text-bad">
                  {d.pageErrors.map((err, i) => (
                    <li key={`${err.step}-${err.pageId}-${i}`}>
                      <b>{err.step}{err.pageId ? ` · ${err.pageId}` : ''}:</b> {err.message}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )
        })}
      </div>
    </details>
  )
}

const lines = (t: string) => t.split('\n').map((x) => x.trim()).filter(Boolean)

function Row({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return <div className="flex items-center justify-between gap-4 py-3"><div><div className="text-sm font-medium">{title}</div><div className="text-xs text-muted">{hint}</div></div>{children}</div>
}

export default function CommentsPage() {
  const { dashboardId } = usePanel()
  const [data, setData] = useState<Data | null>(null)
  const [draft, setDraft] = useState<Settings | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')

  const load = useCallback(async () => {
    if (!dashboardId) return
    const j = await fetch(`/api/comments?${new URLSearchParams({ dashboardId })}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
    if (!j) { setError('Não foi possível carregar os comentários.'); return }
    setError(''); setData(j); setDraft(j.settings)
  }, [dashboardId])
  useEffect(() => { setData(null); void load() }, [load])

  if (error) return <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 px-4 py-3 text-sm text-bad">{error}</p>
  if (!data || !draft) return <Loading rows={4} />

  const post = (body: object) => fetch('/api/comments', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dashboardId, ...body }) })
  const save = async (next: Settings) => {
    setDraft(next); setBusy('save'); setError('')
    const res = await post({ settings: next }).catch(() => null)
    setBusy('')
    if (!res?.ok) setError('Não foi possível salvar.')
    else setData({ ...data, settings: (await res.json()).settings })
  }
  const run = async () => {
    setBusy('run'); setError('')
    const res = await post({ run: true }).catch(() => null)
    setBusy('')
    if (!res?.ok) { setError('Não foi possível conferir agora.'); return }
    const json = await res.json().catch(() => null)
    if (json?.status) setData((prev) => (prev ? { ...prev, status: json.status } : prev))
    await load()
  }
  const dirty = JSON.stringify(draft) !== JSON.stringify(data.settings)
  const st = data.status

  return (
    <div className="space-y-6">
      <section className="card p-4 md:p-5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="mr-auto">
            <h2 className="font-semibold">Moderação de comentários</h2>
            <p className="text-sm text-muted">Confere os comentários dos anúncios ativos a cada ciclo do agendador, oculta o que não deve aparecer e responde perguntas simples. Desligado por padrão.</p>
          </div>
          <button onClick={run} disabled={!!busy} className="btn">{busy === 'run' ? 'Conferindo...' : 'Conferir agora'}</button>
          <Switch checked={draft.enabled} onChange={(enabled) => void save({ ...draft, enabled })} label="Moderar comentários" />
        </div>
        {st && (
          <p className="mt-3 text-xs text-muted">
            Última conferência {new Date(st.at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}: {st.checked} anúncios lidos, {st.hidden} ocultados, {st.replied} respondidos.
          </p>
        )}
        {st?.errors.map((e) => <p key={e} role="alert" className="mt-2 text-sm text-bad">{e}</p>)}
        {st?.diagnostics && st.diagnostics.length > 0 && (
          <DiagnosticsBlock
            diagnostics={st.diagnostics}
            open={Boolean(st.errors.length || st.diagnostics.some((d) => d.missingPermissions.length > 0))}
          />
        )}
        <p className="mt-3 text-xs text-muted">Precisa das permissões pages_show_list, pages_read_engagement, pages_read_user_content e pages_manage_engagement no token da conta, e que o usuário administre a página do anúncio.</p>
      </section>

      <section className="card p-4 md:p-5">
        <div className="divide-y divide-line/60">
          <Row title="Ocultar links externos" hint="Comentário com endereço de site é ocultado"><Switch checked={draft.hideLinks} onChange={(hideLinks) => setDraft({ ...draft, hideLinks })} label="Ocultar links externos" /></Row>
          <Row title="Responder perguntas simples" hint="Ex.: “como compro”, “cómo compro”"><Switch checked={draft.autoReply} onChange={(autoReply) => setDraft({ ...draft, autoReply })} label="Responder perguntas simples" /></Row>
        </div>
        <div className="mt-3 grid gap-4 md:grid-cols-2">
          <label className="block space-y-2"><span className="block text-xs text-muted">Palavras proibidas (uma por linha, português e espanhol)</span>
            <textarea rows={8} className="field w-full" value={draft.words.join('\n')} onChange={(e) => setDraft({ ...draft, words: lines(e.target.value) })} /></label>
          <label className="block space-y-2"><span className="block text-xs text-muted">Perguntas que recebem resposta (uma por linha)</span>
            <textarea rows={8} className="field w-full" value={draft.questions.join('\n')} onChange={(e) => setDraft({ ...draft, questions: lines(e.target.value) })} /></label>
        </div>
        <label className="mt-4 block space-y-2"><span className="block text-xs text-muted">Texto da resposta automática</span>
          <textarea rows={3} maxLength={500} className="field w-full" value={draft.replyText} onChange={(e) => setDraft({ ...draft, replyText: e.target.value })} /></label>
        <div className="mt-4 flex justify-end gap-2">
          <button className="btn" onClick={() => setDraft({ ...draft, words: data.defaults.words, questions: data.defaults.questions })}>Restaurar listas padrão</button>
          <button className="btn btn-primary" disabled={!dirty || busy === 'save'} onClick={() => void save(draft)}>{busy === 'save' ? 'Salvando...' : 'Salvar'}</button>
        </div>
      </section>

      <section>
        <h2 className="text-sm font-semibold">Comentários vistos</h2>
        <div className="mt-3">
          {data.comments.length === 0 ? <Empty>Nenhum comentário novo ainda.</Empty> : (
            <Table rows={data.comments} columns={[
              { key: 'createdAt', label: 'Quando', render: (r) => new Date(r.createdAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) },
              { key: 'ad', label: 'Anúncio', render: (r) => <span className="block max-w-[200px] truncate" title={r.ad}>{r.ad || '—'}</span> },
              { key: 'author', label: 'Autor' },
              { key: 'text', label: 'Comentário', render: (r) => <span className="block max-w-[360px] truncate" title={r.text}>{r.text}</span> },
              { key: 'status', label: 'Ação', render: (r) => (r.hidden ? `Ocultado (${r.reason})` : r.replied ? 'Respondido' : '—') },
            ]} />
          )}
        </div>
      </section>
    </div>
  )
}
