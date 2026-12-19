'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { PRESETS, emptyLaunch, type LaunchConfig } from '@/lib/launch'
import { cachedJson } from '../../components/cached-json'
import Icon from '../../components/icons'
import { Empty, Loading, money, usePanel } from '../../components/ui'
import { Tree } from './fields'
import Editor from './editor'
import Migrate from './migrate'

export type Launch = { id: string; name: string; status: string; config: LaunchConfig; result: { ids?: Record<string, string>; warnings?: string[]; active?: boolean; error?: string }; updatedAt: string }
export type LaunchData = {
  accounts: { id: string; name: string; currency: string; usable: boolean; enabled: boolean }[]
  offers: { id: string; name: string; pageUrl: string; pixelId: string }[]
  urlTags: string; launches: Launch[]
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

  const load = useCallback(async () => {
    if (!dashboardId) return
    try {
      await cachedJson(`/api/launch?dashboardId=${dashboardId}`, (j) => setData({ for: dashboardId, value: j }))
      setError('')
    } catch {
      setError('Não foi possível carregar os rascunhos. Recarregue a página.')
    }
  }, [dashboardId])
  useEffect(() => { setOpen(null); void load() }, [load])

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
  const openLaunch = async (l: Launch, copy: boolean) => {
    const full: Launch | null = await fetch(`/api/launch?${new URLSearchParams({ dashboardId, id: l.id })}`).then((r) => (r.ok ? r.json() : null)).catch(() => null)
    if (!full) { setError('Não foi possível abrir. Recarregue a página.'); return }
    if (copy) start({ ...full.config, name: `${full.config.name} (cópia)`, startAt: '' }, { filled: true })
    else start(full.config, { id: full.id, launch: full, filled: true })
  }
  const templates = launches.filter((l) => l.status === 'template')
  const rows = launches.filter((l) => l.status !== 'template')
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

      {rows.length === 0 ? <Empty>Nenhum rascunho ainda. O que você salvar ou enviar aparece aqui.</Empty> : (
        <section className="card">
          <h2 className="border-b border-line px-4 py-3 font-semibold md:px-5">Rascunhos e envios</h2>
          <ul className="divide-y divide-line">
            {rows.map((l) => {
              const [label, tone] = STATUS[l.status] ?? STATUS.draft
              const locked = l.status !== 'draft'
              return (
                <li key={l.id} className="flex flex-wrap items-center gap-3 px-4 py-3 md:px-5">
                  <div className="flex -space-x-3">{l.config.ads.slice(0, 3).map((a) => a.thumb && <img key={a.id} src={a.thumb} alt="" className="h-10 w-10 rounded-md border border-line object-cover" />)}</div>
                  <div className="mr-auto min-w-0">
                    <p className="truncate font-medium">{l.name}</p>
                    <p className="text-sm text-muted">{accounts.find((a) => a.id === l.config.accountId)?.name ?? 'Sem conta'}, {l.config.ads.length} {l.config.ads.length === 1 ? 'anúncio' : 'anúncios'}</p>
                  </div>
                  <span className={`tag ${tone}`}>{l.status === 'done' ? (l.result.active ? 'Ativa na Meta' : 'Pausada na Meta') : label}</span>
                  <button onClick={() => void openLaunch(l, false)} className="btn">{locked ? 'Ver' : 'Editar'}</button>
                  <button onClick={() => void openLaunch(l, true)} className="btn">Duplicar</button>
                  <button onClick={() => remove(l)} aria-label={`Excluir ${l.name}`} className="btn px-2 text-muted"><Icon name="close" /></button>
                </li>
              )
            })}
          </ul>
        </section>
      )}
    </div>
  )
}
