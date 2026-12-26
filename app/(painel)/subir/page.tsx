'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { errMessage } from '@/lib/errors'
import { PRESETS, emptyLaunch, type LaunchConfig } from '@/lib/launch/launch'
import { cachedJson } from '../../components/ui/cached-json'
import Icon from '../../components/ui/icons'
import { Empty, Loading, Modal, money, usePanel } from '../../components/ui/ui'
import { Tree } from './fields'
import Editor from './editor'
import Migrate from './migrate'
import DuplicateDraftModal from './duplicate-modal'
import Scheduled, { isScheduled } from './scheduled'

export type Launch = { id: string; name: string; status: string; config: LaunchConfig; result: { ids?: Record<string, string>; warnings?: string[]; active?: boolean; error?: string }; updatedAt: string }
export type LaunchData = {
  accounts: { id: string; name: string; currency: string; usable: boolean; enabled: boolean }[]
  offers: { id: string; name: string; pageUrl: string; pixelId: string }[]
  urlTags: string; launches: Launch[]
  tzOffset?: number; activeBudgets?: { campaignId: string; accountId: string; cents: number }[]
}
export type Opened = { id: string | null; config: LaunchConfig; launch?: Launch; /** Ja preenchido: nao copiar a ultima campanha por cima. */ filled: boolean; /** Modelo pronto, aplicado depois da ultima campanha. */ preset?: string; key: number }

const STATUS: Record<string, [string, string]> = {
  draft: ['Rascunho', 'bg-panel-2 text-muted'], partial: ['Envio incompleto', 'bg-warn/15 text-warn'], publishing: ['Enviando', 'bg-brand/15 text-brand'], done: ['Na Meta', 'bg-good/15 text-good'],
}

export default function LaunchPage() {
  const { dashboardId } = usePanel()
  const [data, setData] = useState<{ for: string; value: LaunchData } | null>(null)
  const [error, setError] = useState('')
  const [open, setOpen] = useState<Opened | null>(null)
  const [migrating, setMigrating] = useState(false)
  const [duplicating, setDuplicating] = useState<{ id: string; name: string } | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [confirmBatch, setConfirmBatch] = useState(false)
  const [batchActivate, setBatchActivate] = useState(false)
  const [batchRunning, setBatchRunning] = useState(false)
  const [batchStatus, setBatchStatus] = useState<{ tone: 'good' | 'bad' | 'info'; text: string } | null>(null)

  const load = useCallback(async () => {
    if (!dashboardId) return
    try {
      await cachedJson(`/api/launch?dashboardId=${dashboardId}`, (j) => setData({ for: dashboardId, value: j }))
      setError('')
    } catch {
      setError('Não foi possível carregar os rascunhos. Recarregue a página.')
    }
  }, [dashboardId])
  useEffect(() => { setOpen(null); setSelected(new Set()); setBatchStatus(null); void load() }, [load])

  // Vindo de "Escalar no Subir" (?id=): abre o rascunho criado e limpa o endereco.
  const asked = useRef('')
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('id')
    if (!id || !data || data.for !== dashboardId || asked.current === id) return
    asked.current = id
    window.history.replaceState(window.history.state, '', window.location.pathname)
    fetch(`/api/launch?${new URLSearchParams({ dashboardId, id })}`).then((r) => (r.ok ? r.json() : null)).then((full: Launch | null) => {
      if (full) setOpen({ id: full.id, launch: full, filled: true, key: Date.now(), config: { ...emptyLaunch(), ...full.config } })
      else setError('Não foi possível abrir o rascunho. Recarregue a página.')
    }).catch(() => setError('Não foi possível abrir o rascunho. Recarregue a página.'))
  }, [data, dashboardId])

  if (error) return <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 px-4 py-3 text-sm text-bad">{error}</p>
  if (!data || data.for !== dashboardId) return <Loading rows={4} />
  const { accounts, launches, urlTags } = data.value
  if (!accounts.length) return <Empty>Conecte uma conta de anúncio em Integrações para subir campanhas por aqui.</Empty>

  const start = (config: Partial<LaunchConfig>, rest: Partial<Opened> = {}) => setOpen({ id: null, filled: false, key: Date.now(), ...rest, config: { ...emptyLaunch(), urlTags, ...config } })
  if (open) return <Editor key={open.key} opened={open} data={data.value} reload={load} onClose={() => { setOpen(null); void load() }} />

  const first = (accounts.find((a) => a.enabled && a.usable) ?? accounts[0]).id
  // A lista vem sem todas as miniaturas: busca o rascunho inteiro ao abrir.
  const openLaunch = async (l: Pick<Launch, 'id'>) => {
    const full: Launch | null = await fetch(`/api/launch?${new URLSearchParams({ dashboardId, id: l.id })}`).then((r) => (r.ok ? r.json() : null)).catch(() => null)
    if (!full) { setError('Não foi possível abrir. Recarregue a página.'); return }
    start(full.config, { id: full.id, launch: full, filled: true })
  }
  const templates = launches.filter((l) => l.status === 'template')
  const rows = launches.filter((l) => l.status !== 'template')
  const eligible = rows.filter((l) => l.status === 'draft' || l.status === 'partial')
  const eligibleSelected = eligible.filter((l) => selected.has(l.id))
  const allEligibleSelected = eligible.length > 0 && eligibleSelected.length === eligible.length
  const toggleOne = (id: string, checked: boolean) => setSelected((prev) => {
    const next = new Set(prev)
    if (checked) next.add(id)
    else next.delete(id)
    return next
  })
  const toggleAll = (checked: boolean) => setSelected(checked ? new Set(eligible.map((l) => l.id)) : new Set())

  const publishSelected = async (activate: boolean) => {
    const queue = [...eligibleSelected]
    if (!queue.length) return
    setConfirmBatch(false)
    setBatchRunning(true)
    const ok: string[] = []
    const fail: string[] = []
    try {
      for (const [idx, item] of queue.entries()) {
        setBatchStatus({ tone: 'info', text: `Publicando ${idx + 1} de ${queue.length}: ${item.name}...` })
        try {
          let finished = false
          for (let attempt = 0; attempt < 40; attempt++) {
            const res = await fetch('/api/launch/publish', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ dashboardId, id: item.id, activate, checkOnly: false }),
            }).catch(() => null)
            const j = await res?.json().catch(() => null)
            if (!res?.ok) throw new Error([j?.error || 'Falha ao publicar.', j?.help].filter(Boolean).join(' '))
            if (j.done) { finished = true; break }
            if (j.waiting) {
              setBatchStatus({ tone: 'info', text: `Publicando ${idx + 1} de ${queue.length}: ${item.name} — ${j.waiting}` })
              await new Promise((done) => setTimeout(done, 6000))
            }
          }
          if (!finished) throw new Error('A Meta ainda está processando o vídeo. Tente continuar depois.')
          ok.push(item.name)
        } catch (e) {
          fail.push(`${item.name}: ${errMessage(e) || 'falha'}`)
        }
      }
      setSelected(new Set())
      if (fail.length) {
        setBatchStatus({ tone: 'bad', text: `${ok.length} de ${queue.length} publicadas. Falhas: ${fail.join(' • ')}` })
      } else {
        setBatchStatus({ tone: 'good', text: `${ok.length} ${ok.length === 1 ? 'campanha publicada' : 'campanhas publicadas'} na Meta (${activate ? 'ativas' : 'pausadas'}).` })
      }
    } finally {
      setBatchRunning(false)
      await load()
    }
  }
  const remove = async (l: Launch) => {
    const onMeta = Object.keys(l.result.ids || {}).length > 0
    if (!confirm(onMeta ? `Tirar "${l.name}" desta lista? O que já está na Meta continua lá.` : `Excluir "${l.name}"? Não dá para desfazer.`)) return
    const res = await fetch(`/api/launch?${new URLSearchParams({ dashboardId, id: l.id })}`, { method: 'DELETE' }).catch(() => null)
    if (!res?.ok) setError('Não foi possível excluir. Recarregue a página.')
    else await load()
  }

  return (
    <div className="space-y-5">
      {migrating && <Migrate accounts={accounts} onClose={() => setMigrating(false)} onDone={() => void load()} />}
      {duplicating && (
        <DuplicateDraftModal
          dashboardId={dashboardId}
          source={duplicating}
          existingNames={rows.map((l) => l.name)}
          onClose={() => setDuplicating(null)}
          onCreated={async (created, openFirst) => {
            if (openFirst && created[0]) {
              await load()
              await openLaunch(created[0])
              return
            }
            await load()
            setSelected((prev) => new Set([...prev, ...created.map((x) => x.id)]))
            setBatchStatus({ tone: 'good', text: `${created.length} ${created.length === 1 ? 'rascunho criado' : 'rascunhos criados'}. Selecione para publicar em lote ou edite cada um.` })
          }}
        />
      )}
      {confirmBatch && (
        <Modal
          title={`Publicar ${eligibleSelected.length} ${eligibleSelected.length === 1 ? 'rascunho' : 'rascunhos'}?`}
          description="Os rascunhos serão enviados um por um para a Meta."
          onClose={() => setConfirmBatch(false)}
          footer={
            <>
              <button type="button" onClick={() => setConfirmBatch(false)} className="btn">Cancelar</button>
              <button type="button" onClick={() => void publishSelected(batchActivate)} className="btn btn-primary">
                {batchActivate ? 'Publicar e ativar' : 'Publicar pausadas'}
              </button>
            </>
          }
        >
          <div role="radiogroup" aria-label="Como publicar em lote" className="space-y-3">
            {([[false, 'Criar pausadas', 'Não gasta nada. Você revisa e ativa quando quiser.'], [true, 'Criar e ativar agora', 'As campanhas entram em veiculação após a revisão da Meta.']] as const).map(([v, title, text]) => (
              <label key={title} className={`flex cursor-pointer gap-3 rounded-lg border p-3 ${batchActivate === v ? 'border-brand bg-brand/10' : 'border-line'}`}>
                <input type="radio" name="batchActivate" checked={batchActivate === v} onChange={() => setBatchActivate(v)} className="mt-1 accent-brand" />
                <span><span className="block text-sm font-medium">{title}</span><span className="block text-sm text-muted">{text}</span></span>
              </label>
            ))}
          </div>
        </Modal>
      )}
      <section className="card p-4 md:p-5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="mr-auto min-w-[12rem]">
            <h2 className="font-semibold">Escolha um modelo para começar</h2>
            <p className="text-sm text-muted">Montados a partir das suas campanhas. Página e pixel vêm da última campanha da conta.</p>
          </div>
          {accounts.length > 1 && <button onClick={() => setMigrating(true)} className="btn" title="Contingência: leva as campanhas que dão lucro para uma conta reserva">Migrar vencedoras</button>}
          <button onClick={() => start({ accountId: first })} className="btn"><Icon name="plus" /> Copiar a última campanha</button>
        </div>
        <ul className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {PRESETS.map((x) => (
            <li key={x.id}>
              <button onClick={() => start({ accountId: first }, { preset: x.id })} className="group flex h-full w-full items-center gap-4 rounded-lg border border-line bg-ink/40 p-4 text-left transition-colors hover:border-brand/60 hover:bg-panel-2/60">
                <Tree shape={x.config.structure!} active={false} />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{x.name}</span>
                  <span className="mt-1 block text-sm text-muted">{x.text}</span>
                  <span className="mt-2 block text-sm tabular-nums">{money(x.budget.BRL, 'BRL')} ou {money(x.budget.USD, 'USD')} por dia</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        {templates.length > 0 && (
          <div className="mt-5 border-t border-line pt-4">
            <h3 className="text-sm font-medium">Seus modelos</h3>
            <ul className="mt-3 flex flex-wrap gap-2">
              {templates.map((t) => (
                <li key={t.id} className="flex max-w-full">
                  <button onClick={() => start(t.config, { filled: true })} className="btn min-w-0 rounded-r-none"><Icon name="offers" /><span className="truncate">{t.name}</span></button>
                  <button onClick={() => remove(t)} aria-label={`Excluir modelo ${t.name}`} className="btn rounded-l-none border-l-0 px-2 text-muted"><Icon name="close" /></button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {batchStatus && (
        <div role={batchStatus.tone === 'bad' ? 'alert' : 'status'} className={`rounded-lg border px-4 py-3 text-sm ${batchStatus.tone === 'bad' ? 'border-bad/40 bg-bad/10 text-bad' : batchStatus.tone === 'good' ? 'border-good/40 bg-good/10 text-fg' : 'border-line bg-panel'}`}>
          {batchStatus.text}
        </div>
      )}
      <Scheduled data={data.value} onOpen={(l) => void openLaunch(l)} />
      {rows.length === 0 ? <Empty>Nenhum rascunho ainda. O que você salvar ou enviar aparece aqui.</Empty> : (
        <section className="card">
          <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3 md:px-5">
            {eligible.length > 0 && (
              <input
                type="checkbox"
                checked={allEligibleSelected}
                disabled={batchRunning}
                onChange={(e) => toggleAll(e.target.checked)}
                aria-label="Selecionar todos os rascunhos prontos"
                className="h-4 w-4 shrink-0"
              />
            )}
            <h2 className="mr-auto font-semibold">Rascunhos e envios</h2>
            {eligibleSelected.length > 0 && (
              <>
                <span className="text-sm text-muted">{eligibleSelected.length} {eligibleSelected.length === 1 ? 'selecionado' : 'selecionados'}</span>
                <button type="button" onClick={() => setSelected(new Set())} disabled={batchRunning} className="btn">Limpar</button>
                <button type="button" onClick={() => { setBatchActivate(false); setConfirmBatch(true) }} disabled={batchRunning} className="btn btn-primary">
                  <Icon name="launch" /> {batchRunning ? 'Publicando...' : 'Publicar selecionados'}
                </button>
              </>
            )}
          </div>
          <ul className="divide-y divide-line">
            {rows.map((l) => {
              const [label, tone] = STATUS[l.status] ?? STATUS.draft
              const locked = l.status !== 'draft'
              const canSelect = l.status === 'draft' || l.status === 'partial'
              const structureLabel = l.config.structure === 'single' ? '1-1-X' : l.config.structure === 'adsets' ? '1-X-1' : '1-1-1'
              return (
                <li key={l.id} className="flex flex-wrap items-center gap-3 px-4 py-3 md:px-5">
                  {canSelect ? (
                    <input
                      type="checkbox"
                      checked={selected.has(l.id)}
                      disabled={batchRunning}
                      onChange={(e) => toggleOne(l.id, e.target.checked)}
                      aria-label={`Selecionar ${l.name}`}
                      className="h-4 w-4 shrink-0"
                    />
                  ) : <span className="w-4 shrink-0" aria-hidden="true" />}
                  <div className="flex -space-x-3">{l.config.ads.slice(0, 3).map((a) => a.thumb && <img key={a.id} src={a.thumb} alt="" className="h-10 w-10 rounded-md border border-line object-cover" />)}</div>
                  <div className="mr-auto min-w-0">
                    <p className="truncate font-medium">{l.name}</p>
                    <p className="text-sm text-muted">{accounts.find((a) => a.id === l.config.accountId)?.name ?? 'Sem conta'} · {structureLabel} · {l.config.ads.length} {l.config.ads.length === 1 ? 'anúncio' : 'anúncios'}</p>
                  </div>
                  <span className={`tag ${isScheduled(l, data.value.tzOffset) ? 'bg-brand/15 text-brand' : tone}`}>{l.status === 'done' ? (isScheduled(l, data.value.tzOffset) ? `Programada · ${l.config.startAt.slice(8, 10)}/${l.config.startAt.slice(5, 7)} ${l.config.startAt.slice(11, 16)}` : l.result.active ? 'Ativa na Meta' : 'Pausada na Meta') : label}</span>
                  <button onClick={() => void openLaunch(l)} disabled={batchRunning} className="btn">{locked ? 'Ver' : 'Editar'}</button>
                  <button onClick={() => setDuplicating({ id: l.id, name: l.name })} disabled={batchRunning} className="btn">Duplicar</button>
                  <button onClick={() => remove(l)} disabled={batchRunning} aria-label={`Excluir ${l.name}`} className="btn px-2 text-muted"><Icon name="close" /></button>
                </li>
              )
            })}
          </ul>
        </section>
      )}
    </div>
  )
}
