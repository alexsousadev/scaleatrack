import { useEffect, useState } from 'react'
import Icon from '../../../components/ui/icons'
import AccountList, { type Account } from '../accounts'
import { Field, Loading, Modal } from '../../../components/ui/ui'
import { Tile } from './shared'

export function MetaTab({ dashboardId }: { dashboardId: string }) {
  const [accounts, setAccounts] = useState<Account[]>([])
  const [token, setToken] = useState('')
  const [name, setName] = useState('')
  const [modal, setModal] = useState(false)
  const [msg, setMsg] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [oauth, setOauth] = useState(false)
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null)

  const load = () =>
    fetch(`/api/integrations/accounts?dashboardId=${dashboardId}`)
      .then((r) => r.json())
      .then((j) => { setAccounts(j.accounts || []); setOauth(Boolean(j.oauth)); setLoaded(true) })

  // Volta do "Conectar com Facebook".
  useEffect(() => {
    const q = new URLSearchParams(window.location.search)
    const status = q.get('meta')
    if (!status) return
    if (status === 'ok') {
      const exp = q.get('exp')
      setNotice({ ok: true, text: `${q.get('n') || 0} conta(s) conectada(s)${Number(q.get('r')) ? `, token atualizado em mais ${q.get('r')} conta(s) de outras operações` : ''}. ${exp ? `O acesso vale até ${new Date(exp).toLocaleDateString('pt-BR')}.` : 'O acesso não expira.'}` })
    } else setNotice({ ok: false, text: q.get('msg') || 'Não foi possível conectar.' })
    window.history.replaceState(null, '', window.location.pathname)
  }, [])

  useEffect(() => {
    load()
    window.addEventListener('scaletrack:meta-sync', load)
    return () => window.removeEventListener('scaletrack:meta-sync', load)
  }, [dashboardId])

  async function connect() {
    setMsg('Conectando...')
    const res = await fetch('/api/integrations/accounts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dashboardId, accessToken: token || undefined, profileName: name || undefined }),
    })
    const j = await res.json()
    if (j.error) {
      setMsg(j.error)
    } else {
      const d = j.diagnostics
      const businessText = d
        ? ` Meta retornou ${d.businesses?.length || 0} BM(s), ${d.directCount || 0} direta(s), ${d.ownedCount || 0} owned e ${d.clientCount || 0} client.`
        : ''
      const warnText = d?.warnings?.length ? ` Avisos: ${d.warnings.join(' | ')}` : ''
      const expText = j.expiresAt ? ` Token válido até ${new Date(j.expiresAt).toLocaleDateString('pt-BR')}.` : ''
      setMsg(`${j.imported} conta(s) importada(s).${j.refreshed ? ` Token atualizado em mais ${j.refreshed} conta(s) de outras operações.` : ''}${expText}${businessText}${warnText}`)
    }
    if (!j.error) {
      setToken('')
      setName('')
      load()
    }
  }

  if (!loaded) return <Loading rows={4} />

  const active = accounts.filter((a) => a.enabled).length
  const facebook = () => { window.location.href = `/api/integrations/meta-oauth/start?dashboardId=${encodeURIComponent(dashboardId)}` }
  const expiries = accounts.map((a: any) => a.token_expires_at).filter(Boolean).sort()
  const soonest = expiries[0] ? new Date(expiries[0]) : null
  const daysLeft = soonest ? Math.ceil((soonest.getTime() - Date.now()) / 864e5) : null
  return (
    <div className="space-y-4">
      {notice && <p role="status" className={`card p-3 text-sm ${notice.ok ? 'text-good' : 'text-bad'}`}>{notice.text}</p>}
      {daysLeft !== null && daysLeft <= 7 && (
        <div role="alert" className="card flex flex-wrap items-center gap-3 border-warn/50 p-3 text-sm">
          <span className="mr-auto text-warn">{daysLeft <= 0 ? 'O acesso à Meta venceu.' : `O acesso à Meta vence em ${daysLeft} dia(s).`} Reconecte para não parar a sincronização e as regras.</span>
          {oauth && <button onClick={facebook} className="btn btn-primary">Reconectar com Facebook</button>}
        </div>
      )}
      <section className="card p-4 md:p-5">
        <div className="flex flex-wrap items-center gap-3">
          <Tile className="bg-brand/15 text-brand"><Icon name="campaigns" className="h-5 w-5" /></Tile>
          <div className="mr-auto min-w-0">
            <h2 className="font-semibold">Meta Ads</h2>
            <p className="text-sm text-muted">{accounts.length ? `${active} de ${accounts.length} contas de anúncio sincronizando` : 'Conecte um perfil para importar as contas de anúncio'}</p>
          </div>
          {oauth && <button onClick={facebook} className="btn btn-primary">Conectar com Facebook</button>}
          <button onClick={() => { setMsg(''); setModal(true) }} className={`btn ${accounts.length || oauth ? '' : 'btn-primary'}`}><Icon name="plus" /> {oauth ? 'Colar token' : accounts.length ? 'Conectar ou trocar token' : 'Conectar'}</button>
        </div>
        {accounts.length > 0 && <AccountList accounts={accounts} dashboardId={dashboardId} reload={load} />}
      </section>

      {modal && (
        <Modal title="Conectar Meta Ads" onClose={() => setModal(false)}>
          <Field label="Nome do perfil">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex: Alexandre Sousa"
                   className="field w-full" />
          </Field>
          <Field label="Token de acesso da Meta">
            <input value={token} onChange={(e) => setToken(e.target.value)} placeholder="EAAxxxxxxxx..."
                   className="field w-full" type="password" />
          </Field>
          {msg && <p className="text-xs text-muted">{msg}</p>}
          <div className="flex justify-end gap-2">
            <button onClick={() => setModal(false)} className="btn">Cancelar</button>
            <button onClick={connect} className="btn btn-primary">Importar contas</button>
          </div>
        </Modal>
      )}
    </div>
  )
}
