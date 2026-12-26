'use client'

import { useCallback, useEffect, useState } from 'react'
import { errMessage } from '@/lib/errors'
import { Loading, Switch, usePanel } from '../../components/ui/ui'

type LaunchPolicy = { enabled: boolean; allowActivate: boolean }
type Data = {
  url: string
  launchPolicy: LaunchPolicy
  connections: { id: string; name: string; created_at: string; last_used_at: string | null }[]
  activity: { id: string; name: string; tool: string; ok: number; ms: number | null; created_at: string }[]
}

const TOOL_LABELS: Record<string, string> = {
  listar_ofertas: 'Listar ofertas',
  resultado_oferta: 'Resultado da oferta',
  diario_oferta: 'Diário da oferta',
  resumo: 'Resumo financeiro',
  campanhas: 'Campanhas',
  criativos: 'Criativos',
  testes: 'Testes',
  rastreamento: 'Rastreamento',
  regras: 'Regras',
  pedidos: 'Pedidos',
  sugerir_pausa: 'Sugerir pausa',
  sugerir_orcamento: 'Sugerir orçamento',
  sugerir_rascunho: 'Sugerir rascunho',
  opcoes_subida: 'Opções de subida',
  midias_conta: 'Mídias da conta',
  subir_midia: 'Subir mídia',
  criar_rascunho: 'Criar rascunho',
  duplicar_rascunho: 'Duplicar rascunho',
  publicar_campanha: 'Publicar campanha',
}

const GUIDES: Record<string, (url: string) => React.ReactNode[]> = {
  Claude: () => [
    'No Claude, abra Configurações e depois Conectores.',
    'Escolha adicionar um conector personalizado, escreva ScaleTrack no campo Nome e cole o endereço da conexão MCP acima.',
    'Clique em Conectar. Vai abrir o ScaleTrack: entre com a senha do painel, se ainda não estiver logado.',
    'Na tela “Permitir”, confira o pedido e clique em Permitir.',
    'Volte ao Claude e pergunte, por exemplo, “quanto lucrei ontem?”.',
  ],
  ChatGPT: () => [
    'No ChatGPT, abra Configurações → Apps e conectores e ative o Modo desenvolvedor em Avançado.',
    'Clique em Criar, escreva ScaleTrack no Nome, cole o endereço acima em URL do servidor MCP e escolha OAuth na autenticação.',
    'Clique em Criar. Vai abrir o ScaleTrack: entre com a senha do painel, se ainda não estiver logado.',
    'Na tela “Permitir”, confira o pedido e clique em Permitir.',
    'Numa conversa nova, ative o ScaleTrack em + → Mais e pergunte, por exemplo, “qual oferta deu mais lucro esta semana?”.',
  ],
  'Codex e outras IAs': (url) => [
    <>Claude Code: <code className="rounded bg-ink px-1.5 py-0.5 text-xs">claude mcp add --transport http scaletrack {url}</code> e depois <code className="rounded bg-ink px-1.5 py-0.5 text-xs">/mcp</code> para entrar.</>,
    <>Codex: <code className="rounded bg-ink px-1.5 py-0.5 text-xs">codex mcp add scaletrack --url {url}</code> e depois <code className="rounded bg-ink px-1.5 py-0.5 text-xs">codex mcp login scaletrack</code>.</>,
    'Cursor, Windsurf e outras: adicione um servidor MCP remoto (HTTP) com o endereço acima. O login abre no navegador.',
    'Na tela “Permitir” do ScaleTrack, clique em Permitir.',
  ],
}

const when = (v: string | null) => (v ? new Date(v.includes('T') ? v : `${v.replace(' ', 'T')}Z`).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—')

export default function ConnectAiPage() {
  const { dashboardId } = usePanel()
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState('')
  const [tab, setTab] = useState('Claude')
  const [copied, setCopied] = useState(false)

  const load = useCallback(async () => {
    if (!dashboardId) return
    try {
      const r = await fetch(`/api/integrations/mcp?dashboardId=${dashboardId}`)
      const j = await r.json()
      if (!r.ok) throw new Error(j.error)
      setData(j)
    } catch (e) {
      setError(errMessage(e) || 'Não foi possível carregar.')
    }
  }, [dashboardId])
  useEffect(() => { void load() }, [load])

  async function disconnect(id: string) {
    await fetch(`/api/integrations/mcp?dashboardId=${dashboardId}&id=${id}`, { method: 'DELETE' })
    await load()
  }

  async function updatePolicy(patch: Partial<LaunchPolicy>) {
    if (!data) return
    const next: LaunchPolicy = {
      enabled: patch.enabled ?? data.launchPolicy.enabled,
      allowActivate: (patch.enabled ?? data.launchPolicy.enabled) ? (patch.allowActivate ?? data.launchPolicy.allowActivate) : false,
    }
    setData({ ...data, launchPolicy: next })
    const r = await fetch('/api/integrations/mcp', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dashboardId, ...next }),
    }).catch(() => null)
    const j = await r?.json().catch(() => null)
    if (!r?.ok || !j?.launchPolicy) {
      setError(j?.error || 'Não foi possível salvar a permissão.')
      await load()
      return
    }
    setData((prev) => (prev ? { ...prev, launchPolicy: j.launchPolicy } : prev))
  }

  if (error) return <p role="alert" className="text-sm text-bad">{error}</p>
  if (!data) return <Loading rows={3} />

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <section className="card space-y-4 p-4 md:p-5">
        <h2 className="font-semibold">Como conectar</h2>
        <div>
          <div className="mb-1.5 text-xs text-muted">Endereço da conexão MCP</div>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-lg border border-line bg-ink px-3 py-2 text-sm" title={data.url}>{data.url}</code>
            <button className="btn" onClick={() => { void navigator.clipboard.writeText(data.url); setCopied(true); setTimeout(() => setCopied(false), 1400) }}>
              {copied ? 'Copiado' : 'Copiar'}
            </button>
          </div>
        </div>
        <div className="segmented" role="tablist" aria-label="IA">
          {Object.keys(GUIDES).map((k) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className="segment">{k}</button>)}
        </div>
        <ol className="list-decimal space-y-2 pl-5 text-sm">
          {GUIDES[tab](data.url).map((step, i) => <li key={i}>{step}</li>)}
        </ol>
      </section>

      <section className="card space-y-4 p-4 md:p-5">
        <h2 className="font-semibold">Subida de campanhas pelo MCP</h2>
        <div className="flex items-start gap-4">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">Permitir subir campanhas pelo MCP</p>
            <p className="text-sm text-muted">Libera a IA a criar/duplicar rascunhos, enviar mídia por URL e publicar campanhas pausadas na Meta.</p>
          </div>
          <Switch checked={data.launchPolicy.enabled} onChange={(enabled) => void updatePolicy({ enabled })} label="Permitir subir campanhas pelo MCP" />
        </div>
        {data.launchPolicy.enabled && (
          <div className="flex items-start gap-4 border-t border-line pt-4">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">Permitir ativar campanhas automaticamente</p>
              <p className="text-sm text-muted">Libera ativar na Meta ao publicar (ativar: true), sempre respeitando o teto diário configurado em Regras.</p>
            </div>
            <Switch checked={data.launchPolicy.allowActivate} onChange={(allowActivate) => void updatePolicy({ allowActivate })} label="Permitir ativar campanhas automaticamente" />
          </div>
        )}
      </section>

      <section className="card p-4 md:p-5">
        <h2 className="font-semibold">Conexões ativas</h2>
        {data.connections.length ? (
          <ul className="mt-3 divide-y divide-line">
            {data.connections.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-3 py-3">
                <div className="mr-auto">
                  <div className="font-medium">{c.name}</div>
                  <div className="text-xs text-muted">Conectada em {when(c.created_at)} · último uso {when(c.last_used_at)}</div>
                </div>
                <button onClick={() => disconnect(c.id)} className="btn btn-danger">Desconectar</button>
              </li>
            ))}
          </ul>
        ) : <p className="mt-3 text-sm text-muted">Nenhuma IA conectada ainda. Siga o passo a passo acima e a conexão aparece aqui.</p>}
      </section>

      <section className="card p-4 md:p-5">
        <h2 className="font-semibold">Atividade</h2>
        <p className="mt-1 text-sm text-muted">As chamadas da sua IA, das mais novas para as mais antigas. Mostra quando, qual aplicativo, qual ferramenta e o resultado, nunca o conteúdo.</p>
        {data.activity.length ? (
          <table className="mt-3 w-full text-sm">
            <thead><tr className="text-left text-xs text-muted [&>th]:py-2 [&>th]:font-medium"><th>Quando</th><th>Aplicativo</th><th>Ferramenta</th><th className="text-right">Resultado</th></tr></thead>
            <tbody>
              {data.activity.map((a) => (
                <tr key={a.id} className="border-t border-line [&>td]:py-2">
                  <td className="tabular-nums">{when(a.created_at)}</td>
                  <td>{a.name}</td>
                  <td>{TOOL_LABELS[a.tool] ?? a.tool}</td>
                  <td className={`text-right ${a.ok ? 'text-good' : 'text-bad'}`}>{a.ok ? 'OK' : 'Erro'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="mt-3 text-sm text-muted">Nenhuma chamada ainda.</p>}
      </section>
    </div>
  )
}
