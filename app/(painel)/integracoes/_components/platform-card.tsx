import { useState } from 'react'
import Icon from '../../../components/ui/icons'
import { Field, Modal } from '../../../components/ui/ui'
import { Badge, UrlBox, Tile, formatDateTime } from './shared'
import { RESULT, SALES_PLATFORMS, type HookEvent, type Connection } from './sales-data'

export function PlatformCard({ platform, connections, events, dashboardId, open, onToggle, reload }: {
  platform: (typeof SALES_PLATFORMS)[number]; connections: Connection[]; events: HookEvent[]; dashboardId: string; open: boolean; onToggle: () => void; reload: () => Promise<void>
}) {
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [secret, setSecret] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [removing, setRemoving] = useState<Connection | null>(null)
  const connected = connections.length > 0
  const local = connections.some((c) => /\/\/(localhost|127\.)/.test(c.urls[0]?.url || ''))

  async function send(url: string, init: RequestInit) {
    setBusy(true)
    setError('')
    try {
      const res = await fetch(url, init)
      const j = await res.json()
      if (!res.ok || j.error) { setError(j.error || 'Não foi possível concluir. Tente novamente.'); return false }
      await reload()
      return true
    } catch {
      setError('Não foi possível conectar ao servidor. Tente novamente.')
      return false
    } finally {
      setBusy(false)
    }
  }

  async function create() {
    // A URL com token ja e secreta. O segredo extra so existe na rota de webhooks.
    const ok = await send(`/api/integrations/${secret ? 'webhooks' : 'api-tokens'}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dashboardId, name: name.trim() || platform.name, platform: platform.id, secret: secret || undefined }),
    })
    if (ok) { setAdding(false); setName(''); setSecret('') }
  }

  async function remove(c: Connection) {
    const ok = await send(`/api/integrations/${c.kind === 'token' ? 'api-tokens' : 'webhooks'}?id=${c.id}`, { method: 'DELETE' })
    if (ok) setRemoving(null)
  }

  const setCurrency = (c: Connection, currency: string) => send(`/api/integrations/${c.kind === 'token' ? 'api-tokens' : 'webhooks'}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: c.id, currency }),
  })

  return (
    <section className={`card ${open ? '!border-brand/60' : ''}`}>
      <h2>
        <button onClick={onToggle} aria-expanded={open} className="flex w-full items-center gap-3 rounded-xl p-4 text-left md:p-5">
          <Tile className={platform.tile}>{platform.short}</Tile>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">{platform.name}</span>
            <span className="block text-sm font-normal text-muted">{platform.about}</span>
          </span>
          {connected && <Badge>Conectado</Badge>}
          <Icon name="chevron" className={`h-5 w-5 text-muted transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      </h2>

      {open && (
        <div className="space-y-5 border-t border-line p-4 md:p-5">
          {platform.tip && (
            <div className="flex items-start gap-3 rounded-lg border border-warn/40 bg-warn/10 px-4 py-3 text-sm">
              <Icon name="alert" className="mt-0.5 h-4 w-4 text-warn" /><p>{platform.tip}</p>
            </div>
          )}
          {events.length > 0 && (
            <details className="text-sm" open={events.some((e) => e.event.startsWith('unknown:')) || undefined}>
              <summary className="cursor-pointer text-muted">O que já chegou desta plataforma{events.some((e) => e.event.startsWith('unknown:')) && <span className="ml-2 font-semibold text-warn">· há eventos não reconhecidos</span>}</summary>
              <ul className="mt-2 divide-y divide-line/60">
                {events.map((e) => {
                  const unknown = e.event.startsWith('unknown:')
                  return (
                    <li key={e.event + e.result} className="py-2">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                        <span className="min-w-0 flex-1 truncate" title={e.event}>{unknown ? `Status desconhecido: ${e.event.slice(8)}` : e.event}</span>
                        <span className={e.result === 'error' || unknown ? 'text-warn' : 'text-muted'}>{unknown ? 'não reconhecido' : RESULT[e.result] ?? e.result}</span>
                        <span className="tabular-nums text-muted">{e.total}x · {formatDateTime(e.last_at)}</span>
                      </div>
                      {unknown && (
                        <div className="mt-1 text-xs text-warn">
                          <p>O painel não soube ler este status, então a venda não foi registrada nem atualizada. Avise o suporte com o exemplo abaixo.</p>
                          {e.sample && <details className="mt-1"><summary className="cursor-pointer">Ver exemplo do aviso</summary><pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-all rounded bg-panel-2 p-2 text-muted">{e.sample}</pre></details>}
                        </div>
                      )}
                    </li>
                  )
                })}
              </ul>
            </details>
          )}
          {connected && <p className="text-sm"><b>Cole a URL abaixo na plataforma.</b> <span className="text-muted">{platform.where} Sem esse passo, as vendas não chegam ao painel.</span></p>}
          {local && <p className="text-sm text-warn">Esta URL aponta para o seu computador e não recebe vendas. Copie a do painel publicado.</p>}

          {connections.map((c) => (
            <div key={c.id} className="space-y-3">
              <div className="flex items-center gap-3 text-sm">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{c.name}</div>
                  {c.kind === 'token' && <div className="text-xs text-muted">{c.lastUsed ? `Último recebimento em ${formatDateTime(c.lastUsed)}` : 'Ainda não recebeu nenhum aviso'}</div>}
                </div>
                <button onClick={() => { setError(''); setRemoving(c) }} className="btn btn-danger">Desconectar</button>
              </div>
              {platform.id === 'hotmart' ? <p className="text-xs text-muted">Vendas em outra moeda entram em real, pela conversão que a própria Hotmart informa.</p> : (
                <label className="block text-sm"><span className="flex items-center gap-3">Moeda das vendas
                  <select value={c.currency} disabled={busy} onChange={(e) => setCurrency(c, e.target.value)} className="field"><option value="BRL">Real (R$)</option><option value="USD">Dólar (US$)</option><option value="EUR">Euro (€)</option></select></span>
                  <span className="mt-1.5 block text-xs text-muted">Usada quando a plataforma não informa a moeda. Dólar e euro são convertidos pela cotação do dia da venda. Vale para as próximas vendas.</span>
                </label>
              )}
              {c.urls[0] && <UrlBox label={c.urls[0].title} url={c.urls[0].url} />}
              {c.urls.length > 1 && (
                <details className="text-sm">
                  <summary className="cursor-pointer text-muted">URLs para afiliados, co-produtores e recorrência</summary>
                  <div className="mt-3 space-y-3">{c.urls.slice(1).map((u) => <UrlBox key={u.url} label={u.title} url={u.url} />)}</div>
                </details>
              )}
            </div>
          ))}

          {!connected || adding ? (
            <div className="space-y-4">
              <Field label="Nome da integração" hint="Aparece ao lado de cada venda.">
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder={platform.name} className="field w-full" />
              </Field>
              <details className="text-sm">
                <summary className="cursor-pointer text-muted">Segredo (opcional)</summary>
                <div className="mt-3"><Field label="Segredo enviado pela plataforma" hint="Preencha só se a plataforma também enviar esse valor no webhook. Se não bater, a venda é recusada.">
                  <input type="password" autoComplete="off" value={secret} onChange={(e) => setSecret(e.target.value)} className="field w-full" />
                </Field></div>
              </details>
              <div className="flex gap-2">
                <button onClick={create} disabled={busy} className="btn btn-primary">{busy ? 'Gerando...' : 'Gerar URL do webhook'}</button>
                {connected && <button onClick={() => setAdding(false)} className="btn">Cancelar</button>}
              </div>
            </div>
          ) : (
            <button onClick={() => setAdding(true)} className="btn"><Icon name="plus" /> Adicionar outra URL</button>
          )}
          {error && !removing && <p role="alert" className="text-sm text-bad">{error}</p>}
        </div>
      )}

      {removing && (
        <Modal title={`Desconectar ${removing.name}?`} onClose={() => setRemoving(null)}>
          <p className="text-sm text-muted">A URL para de funcionar na hora e não pode ser recuperada: para voltar, será preciso gerar outra e colar na plataforma. As vendas já recebidas continuam no painel.</p>
          {error && <p role="alert" className="text-sm text-bad">{error}</p>}
          <div className="flex justify-end gap-2">
            <button onClick={() => setRemoving(null)} className="btn">Cancelar</button>
            <button onClick={() => remove(removing)} disabled={busy} className="btn btn-danger">Desconectar</button>
          </div>
        </Modal>
      )}
    </section>
  )
}
