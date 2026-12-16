'use client'

import { useEffect, useState } from 'react'
import Icon, { type IconName } from '../../components/icons'
import { Field, Loading, Modal, Switch, usePanel } from '../../components/ui'

const URL_TEMPLATE =
  'utm_source=FB&utm_campaign={{campaign.name}}|{{campaign.id}}&utm_medium={{adset.name}}|{{adset.id}}&utm_content={{ad.name}}|{{ad.id}}&utm_term={{placement}}'

const TABS: readonly (readonly [string, string, IconName])[] = [
  ['vendas', 'Plataformas de venda', 'cart'],
  ['meta', 'Meta Ads', 'campaigns'],
  ['pixels', 'Pixel geral', 'code'],
  ['utms', 'UTMs', 'utms'],
  ['ajuda', 'Ajuda', 'help'],
]

export default function IntegracoesPage() {
  const { dashboardId } = usePanel()
  const [tab, setTab] = useState('vendas')

  if (!dashboardId) return <Loading rows={3} />

  return (
    <div className="space-y-5">
      <div className="segmented" role="tablist" aria-label="Integrações">
        {TABS.map(([id, label, icon]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className="segment"><Icon name={icon} /> {label}</button>
        ))}
      </div>

      {tab === 'vendas' && <SalesTab dashboardId={dashboardId} />}
      {tab === 'meta' && <MetaTab dashboardId={dashboardId} />}
      {tab === 'pixels' && <PixelsTab dashboardId={dashboardId} />}
      {tab === 'utms' && <UtmsTab />}
      {tab === 'ajuda' && <HelpTab />}
    </div>
  )
}

function Panel({ title, actions, children, footer }: { title: string; actions?: React.ReactNode; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 md:px-5 border-b border-line">
        <h2 className="text-sm font-semibold">{title}</h2>
        {actions}
      </div>
      {children}
      {footer && <div className="border-t border-line px-4 md:px-4 py-2.5 text-xs text-muted">{footer}</div>}
    </section>
  )
}

function CopyButton({ text, label = 'Copiar' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false)
  return (
    <button
      onClick={() => {
        navigator.clipboard.writeText(text)
        setDone(true)
        setTimeout(() => setDone(false), 1400)
      }}
      className="btn"
    >
      {done ? 'Copiado' : label}
    </button>
  )
}

function Badge({ children, muted }: { children: React.ReactNode; muted?: boolean }) {
  return <span className={`tag ${muted ? 'bg-panel-2 text-muted' : 'bg-good/15 text-good'}`}>{children}</span>
}

function MetaTab({ dashboardId }: { dashboardId: string }) {
  const [accounts, setAccounts] = useState<any[]>([])
  const [token, setToken] = useState('')
  const [name, setName] = useState('')
  const [modal, setModal] = useState(false)
  const [msg, setMsg] = useState('')
  const [toggleError, setToggleError] = useState('')
  const [loaded, setLoaded] = useState(false)

  const load = () =>
    fetch(`/api/integrations/accounts?dashboardId=${dashboardId}`)
      .then((r) => r.json())
      .then((j) => { setAccounts(j.accounts || []); setLoaded(true) })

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
      setMsg(`${j.imported} conta(s) importada(s).${businessText}${warnText}`)
    }
    if (!j.error) {
      setToken('')
      setName('')
      load()
    }
  }

  async function toggle(id: string, enabled: boolean) {
    setToggleError('')
    setAccounts((list) => list.map((a) => (a.id === id ? { ...a, enabled: enabled ? 1 : 0 } : a)))
    const res = await fetch('/api/integrations/accounts', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, enabled }),
    }).catch(() => null)
    if (!res?.ok) setToggleError('Não foi possível salvar a mudança. Tente novamente.')
    load()
  }

  if (!loaded) return <Loading rows={4} />

  const active = accounts.filter((a) => a.enabled).length
  const metaActive = (status: unknown) => Number(status) === 1 || status == null
  const groups = new Map<string, any[]>()
  for (const a of accounts) {
    const key = a.profile_name || 'Perfil Meta Ads'
    groups.set(key, [...(groups.get(key) ?? []), a])
  }

  return (
    <div>
      <section className="card p-4 md:p-5">
        <div className="flex flex-wrap items-center gap-3">
          <Tile className="bg-brand/15 text-brand"><Icon name="campaigns" className="h-5 w-5" /></Tile>
          <div className="mr-auto min-w-0">
            <h2 className="font-semibold">Meta Ads</h2>
            <p className="text-sm text-muted">{accounts.length ? `${active} de ${accounts.length} contas de anúncio sincronizando` : 'Conecte um perfil para importar as contas de anúncio'}</p>
          </div>
          <button onClick={() => { setMsg(''); setModal(true) }} className={`btn ${accounts.length ? '' : 'btn-primary'}`}><Icon name="plus" /> {accounts.length ? 'Conectar ou trocar token' : 'Conectar'}</button>
        </div>
        {toggleError && <p role="alert" className="mt-4 text-sm text-bad">{toggleError}</p>}

        {[...groups].map(([profile, list]) => (
          <div key={profile} className="mt-6">
            <div className="mb-3 flex flex-wrap items-baseline gap-x-3">
              <h3 className="text-sm font-semibold">{profile}</h3>
              <span className="text-xs text-muted">{list.filter((a) => a.enabled).length} de {list.length} ligadas</span>
            </div>
            <ul className="space-y-2">
              {list.map((a) => {
                const campaigns = Number(a.active_campaigns || 0)
                return (
                  <li key={a.id} className={`flex items-center gap-3 rounded-lg border px-3 py-3 transition-colors md:px-4 ${a.enabled ? 'border-brand/50 bg-brand/10' : 'border-line'}`}>
                    <Switch checked={!!a.enabled} onChange={(v) => toggle(a.id, v)} label={`Sincronizar ${a.name || a.account_id}`} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium" title={a.name}>{a.name || a.account_id}</div>
                      <div className="truncate text-xs text-muted">act_{a.account_id} · {a.currency}{a.business_name ? ` · ${a.business_name}` : ''}</div>
                    </div>
                    {!metaActive(a.account_status) && <span className="tag bg-warn/15 text-warn">Restrita na Meta</span>}
                    {campaigns > 0 && <span className={`hidden shrink-0 text-sm sm:block ${a.enabled ? '' : 'text-warn'}`}>{campaigns} {campaigns === 1 ? 'campanha ativa' : 'campanhas ativas'}</span>}
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
        {accounts.length > 0 && <p className="mt-4 text-xs text-muted">Ao ligar uma conta, use Atualizar no topo da página para buscar as campanhas e os gastos dela.</p>}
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

function PixelsTab({ dashboardId }: { dashboardId: string }) {
  const [pixels, setPixels] = useState<any[]>([])
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<any | null>(null)
  const [msg, setMsg] = useState('')
  const origin = typeof window !== 'undefined' ? window.location.origin : ''

  const emptyForm = {
    name: 'Meta Pixel',
    platformPixelId: '',
    capiToken: '',
    testCode: '',
    sendPurchaseType: 'paid_sales_only',
    sendValueType: 'commission',
    sendIpRule: 'ipv6_fallback_ipv4',
    sendInitiateCheckout: true,
    icDetectionType: 'button_url_match',
    icDetectionValue: 'checkout',
    sendLead: false,
    leadDetectionValue: '',
    sendAddToCart: false,
    atcDetectionType: 'button_text_match',
    atcDetectionValue: '',
    allowedDomain: '',
    sendPageView: true,
    browserPixel: true,
  }
  const [form, setForm] = useState(emptyForm)

  const load = () =>
    fetch(`/api/integrations/pixels?dashboardId=${dashboardId}`)
      .then((r) => r.json())
      .then((j) => setPixels(j.pixels || []))

  useEffect(() => {
    load()
  }, [dashboardId])

  function openNew() {
    setEditing(null)
    setForm(emptyForm)
    setMsg('')
    setModalOpen(true)
  }

  function openEdit(pixel: any) {
    const target = pixel.targets?.[0] || {}
    setEditing(pixel)
    setForm({
      ...emptyForm,
      name: pixel.name || 'Meta Pixel',
      platformPixelId: target.platform_pixel_id || '',
      testCode: target.test_code || '',
      sendPurchaseType: pixel.send_purchase_type || 'paid_sales_only',
      sendValueType: pixel.send_value_type || 'commission',
      sendIpRule: pixel.send_ip_rule || 'ipv6_fallback_ipv4',
      sendInitiateCheckout: !!pixel.send_initiate_checkout,
      icDetectionType: pixel.ic_detection_type || 'button_url_match',
      icDetectionValue: pixel.ic_detection_value || '',
      sendLead: !!pixel.send_lead,
      leadDetectionValue: pixel.lead_detection_value || '',
      sendAddToCart: !!pixel.send_add_to_cart,
      atcDetectionType: pixel.atc_detection_type || 'button_text_match',
      atcDetectionValue: pixel.atc_detection_value || '',
      allowedDomain: pixel.allowed_domain || '',
      sendPageView: pixel.send_page_view !== 0,
      browserPixel: pixel.browser_pixel !== 0,
    })
    setMsg('')
    setModalOpen(true)
  }

  async function save() {
    if (!form.platformPixelId.trim()) return setMsg('Informe o ID do pixel.')
    const res = await fetch('/api/integrations/pixels', {
      method: editing ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: editing?.id,
        dashboardId,
        name: form.name,
        sendPurchaseType: form.sendPurchaseType,
        sendValueType: form.sendValueType,
        sendIpRule: form.sendIpRule,
        sendInitiateCheckout: form.sendInitiateCheckout,
        icDetectionType: form.icDetectionType,
        icDetectionValue: form.icDetectionValue || null,
        sendLead: form.sendLead,
        leadDetectionValue: form.leadDetectionValue || null,
        sendAddToCart: form.sendAddToCart,
        atcDetectionType: form.atcDetectionType,
        atcDetectionValue: form.atcDetectionValue || null,
        allowedDomain: form.allowedDomain || null,
        sendPageView: form.sendPageView,
        browserPixel: form.browserPixel,
        targets: [{ id: editing?.targets?.[0]?.id, platformPixelId: form.platformPixelId, name: form.name, capiToken: form.capiToken || null, testCode: form.testCode || null }],
      }),
    })
    const j = await res.json()
    if (!res.ok || j.error) return setMsg(j.error || 'Não foi possível salvar')
    setModalOpen(false)
    await load()
  }

  async function toggle(id: string, enabled: boolean) {
    await fetch('/api/integrations/pixels', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, enabled }) })
    load()
  }

  async function remove(id: string) {
    await fetch(`/api/integrations/pixels?id=${id}`, { method: 'DELETE' })
    load()
  }

  return (
    <div>
      <Panel
        title={`Pixels gerais (${pixels.length}/5)`}
        actions={<div className="flex gap-2"><button onClick={openNew} className="btn btn-primary">Novo pixel</button></div>}
      >
        {pixels.length === 0 ? (
          <div className="px-4 md:px-5 py-12 text-center text-muted">Nenhum pixel geral. Ele vale para páginas sem oferta; para cada oferta, cadastre o pixel em Ofertas.</div>
        ) : (
          <div className="divide-y divide-line">
            {pixels.map((p) => (
              <PixelCard
                key={p.id}
                pixel={p}
                dashboardId={dashboardId}
                snippet={`<script src="${origin}/t.js" data-id="${dashboardId}" defer></script>`}
                onToggle={(enabled) => toggle(p.id, enabled)}
                onEdit={() => openEdit(p)}
                onRemove={() => remove(p.id)}
              />
            ))}
          </div>
        )}
      </Panel>

      {modalOpen && (
        <Modal title={editing ? 'Editar Pixel de Rastreio' : 'Novo pixel de rastreio'} onClose={() => setModalOpen(false)}>
          <Field label="Nome do pixel"><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="field w-full" placeholder="Ex: Pixel Produto X" /></Field>
          <Field label="ID do pixel" hint="Gerenciador de Eventos -> Fontes de Dados -> ID do Pixel"><input value={form.platformPixelId} onChange={(e) => setForm({ ...form, platformPixelId: e.target.value })} className="field w-full" placeholder="Ex: 123456789012345" /></Field>
          <Field label="Token da API de Conversões" hint="Gerenciador de Eventos -> Configurações -> Gerar Token de Acesso"><input value={form.capiToken} onChange={(e) => setForm({ ...form, capiToken: e.target.value })} className="field w-full" placeholder={editing ? 'Deixe vazio para manter o token atual' : 'EAAxxxxxxxx...'} type="password" /></Field>
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Como detectar o checkout">
              <select
                value={form.icDetectionType}
                onChange={(e) => setForm({ ...form, icDetectionType: e.target.value, sendInitiateCheckout: true })}
                className="field w-full"
              >
                <option value="button_url_match">Contém URL</option>
                <option value="button_text_match">Contém texto</option>
                <option value="button_css_match">Seletor CSS</option>
              </select>
            </Field>

            <Field label="Valor da regra" hint="Selecione um gateway ou escolha Outro para digitar.">
              {form.icDetectionType === 'button_url_match' ? (
                <div className="space-y-2">
                  <select
                    value={
                      ['pay.hotmart.com', 'checkout.wiapay.com.br', 'checkout.lowify.com.br', 'checkout'].includes(
                        form.icDetectionValue || ''
                      )
                        ? form.icDetectionValue
                        : 'outro'
                    }
                    onChange={(e) => {
                      const val = e.target.value
                      if (val === 'outro') {
                        setForm({ ...form, icDetectionValue: '', sendInitiateCheckout: true })
                      } else {
                        setForm({ ...form, icDetectionValue: val, sendInitiateCheckout: true })
                      }
                    }}
                    className="field w-full"
                  >
                    <option value="pay.hotmart.com">Hotmart (pay.hotmart.com)</option>
                    <option value="checkout.wiapay.com.br">Wiapay (wiapay)</option>
                    <option value="checkout.lowify.com.br">Lowify (lowify)</option>
                    <option value="checkout">Genérico (checkout)</option>
                    <option value="outro">Outro (digitar manual)...</option>
                  </select>

                  {(!['pay.hotmart.com', 'checkout.wiapay.com.br', 'checkout.lowify.com.br', 'checkout'].includes(
                    form.icDetectionValue || ''
                  ) ||
                    form.icDetectionValue === '') && (
                    <input
                      value={form.icDetectionValue}
                      onChange={(e) => setForm({ ...form, icDetectionValue: e.target.value, sendInitiateCheckout: true })}
                      className="field w-full"
                      placeholder="Ex: pay.seugateway.com"
                      autoFocus
                    />
                  )}
                </div>
              ) : (
                <input
                  value={form.icDetectionValue}
                  onChange={(e) => setForm({ ...form, icDetectionValue: e.target.value, sendInitiateCheckout: true })}
                  className="field w-full"
                  placeholder="Ex: Comprar Agora ou #btn-checkout"
                />
              )}
            </Field>
          </div>
          <Field label="Domínios autorizados (opcional)" hint="1 por linha. Vazio aceita qualquer lugar. Use domínio ou URL completa."><textarea value={form.allowedDomain} onChange={(e) => setForm({ ...form, allowedDomain: e.target.value })} className="field h-auto min-h-20 w-full py-2" placeholder={'meusite.com.br\nmeusite.com.br/p/123/produto-x'} /></Field>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={form.browserPixel} onChange={(e) => setForm({ ...form, browserPixel: e.target.checked })} /><span>Disparar também o pixel no navegador<span className="block text-xs text-muted">O script instala o pixel e usa o mesmo ID do servidor, para a Meta não contar em dobro. Remova da página eventos InitiateCheckout disparados por outro codigo.</span></span></label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.sendPageView} onChange={(e) => setForm({ ...form, sendPageView: e.target.checked })} />Enviar visitas (PageView) pelo servidor</label>
          <details className="rounded-md border border-line bg-ink/35 p-3"><summary className="cursor-pointer text-xs text-muted">Opções avançadas</summary><div className="mt-3 grid gap-2"><select value={form.sendPurchaseType} onChange={(e) => setForm({ ...form, sendPurchaseType: e.target.value })} className="field"><option value="paid_sales_only">Purchase so vendas pagas</option><option value="paid_and_pending_sales">Purchase pagas e pendentes</option></select><select value={form.sendValueType} onChange={(e) => setForm({ ...form, sendValueType: e.target.value })} className="field"><option value="commission">Valor: comissão</option><option value="gross">Valor: bruto</option><option value="no_value">Sem valor</option></select><input value={form.testCode} onChange={(e) => setForm({ ...form, testCode: e.target.value })} className="field" placeholder="Código de teste" /></div></details>
          {msg && <p className="text-xs text-bad">{msg}</p>}
          <div className="flex justify-end gap-2"><button onClick={() => setModalOpen(false)} className="btn">Cancelar</button><button onClick={save} className="btn btn-primary">{editing ? 'Salvar' : 'Criar Pixel'}</button></div>
        </Modal>
      )}
    </div>
  )
}

function PixelCard({ pixel, dashboardId, snippet, onToggle, onEdit, onRemove }: { pixel: any; dashboardId: string; snippet: string; onToggle: (enabled: boolean) => void; onEdit: () => void; onRemove: () => void }) {
  const target = pixel.targets?.[0] || {}
  const [testing, setTesting] = useState(false)
  const ruleLabel = pixel.ic_detection_type === 'button_text_match' ? 'Texto' : pixel.ic_detection_type === 'button_css_match' ? 'CSS' : 'URL'
  const createdAt = pixel.created_at ? new Intl.DateTimeFormat('pt-BR').format(new Date(pixel.created_at)) : '-'
  return (
    <div className="space-y-5 px-4 py-4 md:px-5">
      <div className="flex flex-wrap items-center gap-3">
        <Badge muted={!pixel.enabled}>{pixel.enabled ? 'Ativo' : 'Inativo'}</Badge>
        <h3 className="font-semibold">{pixel.name}</h3>
        <div className="ml-auto flex flex-wrap gap-2">
          <button onClick={async () => { setTesting(true); await fetch('/api/collect', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dashboardId, type: 'initiate_checkout', eventId: `test-${Date.now()}`, url: window.location.href }) }).catch(() => {}); setTimeout(() => setTesting(false), 1200) }} className="btn">{testing ? 'Enviado' : 'Testar'}</button>
          <button onClick={onEdit} className="btn">Editar</button>
          <button onClick={() => onToggle(!pixel.enabled)} className="btn">{pixel.enabled ? 'Desativar' : 'Ativar'}</button>
          <button onClick={onRemove} className="btn btn-danger">Excluir</button>
        </div>
      </div>
      <div className="grid gap-5 md:grid-cols-2">
        <Info label="Pixel ID" value={target.platform_pixel_id || '-'} />
        <Info label="Token CAPI" value={target.capi_token_suffix ? `••••••${target.capi_token_suffix}` : '-'} />
        <div><div className="mb-2 text-xs text-muted">Regra de IC</div><div className="flex items-center gap-2 text-sm"><Badge>{ruleLabel}</Badge><span>{pixel.ic_detection_value || '-'}</span></div></div>
        <Info label="Criado em" value={createdAt} />
      </div>
      <div><div className="mb-2 text-xs text-muted">Instale no &lt;head&gt; do seu site:</div><div className="relative rounded-md border border-line bg-ink p-4 pr-20"><code className="block break-all text-xs text-fg">{snippet}</code><span className="absolute right-3 top-3"><CopyButton text={snippet} /></span></div></div>
      <div className="rounded-md border border-line bg-panel-2 px-4 py-3 text-sm text-muted"><b>Dica:</b> nosso pixel captura automaticamente os parâmetros da URL e repassa para todos os links da página, inclusive o checkout.</div>
    </div>
  )
}

function UtmsTab() {
  const rows = [
    ['utm_source', 'FB', 'Identifica que o tráfego vem do Facebook'],
    ['utm_campaign', '{{campaign.name}}|{{campaign.id}}', 'Nome e ID da campanha'],
    ['utm_medium', '{{adset.name}}|{{adset.id}}', 'Nome e ID do conjunto de anúncios'],
    ['utm_content', '{{ad.name}}|{{ad.id}}', 'Nome e ID do anúncio'],
    ['utm_term', '{{placement}}', 'Posicionamento'],
  ]
  return (
    <Panel title="UTMs para Facebook Ads">
      <div className="space-y-7 px-4 py-4 md:px-5">
        <div><h3 className="font-semibold">O que são UTMs?</h3><p className="mt-3 text-sm text-muted">UTMs são parâmetros adicionados à URL do anúncio que permitem identificar exatamente de qual campanha, conjunto e anúncio veio cada clique e venda.</p></div>
        <div><h3 className="font-semibold">Como configurar</h3><ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-muted"><li>No Gerenciador de Anúncios, edite ou crie um anúncio</li><li>Role até a seção Rastreamento</li><li>No campo Parâmetros de URL, cole o valor abaixo</li><li>Publique normalmente</li></ol></div>
        <div><h3 className="font-semibold">Parâmetros de URL</h3><div className="mt-3 flex items-center gap-2 rounded-md border border-line bg-ink p-3"><code className="flex-1 break-all text-xs">{URL_TEMPLATE}</code><CopyButton text={URL_TEMPLATE} /></div></div>
        <div className="rounded-md border border-line p-5"><h3 className="font-semibold">Entenda cada parâmetro</h3><table className="mt-5 w-full text-sm"><thead><tr className="text-left text-xs text-muted [&>th]:font-medium"><th className="py-3">Parâmetro</th><th>Valor</th><th>O que captura</th></tr></thead><tbody>{rows.map((r) => <tr key={r[0]} className="border-t border-line"><td className="py-4 font-mono">{r[0]}</td><td className="font-mono">{r[1]}</td><td>{r[2]}</td></tr>)}</tbody></table></div>
        <div className="rounded-md bg-panel-2 px-4 py-3 text-sm"><b>Importante:</b> os valores entre {'{{ }}'} sao macros dinâmicas do Facebook. Não altere os nomes dentro das chaves.</div>
      </div>
    </Panel>
  )
}

type Connection = { id: string; kind: 'token' | 'webhook'; name: string; platform: string; currency: string; urls: { title: string; url: string }[]; lastUsed?: string }

/** So plataformas com leitor de webhook em lib/adapters. Listar outras faria a venda se perder. */
const SALES_PLATFORMS = [
  { id: 'hotmart', name: 'Hotmart', short: 'H', tile: 'bg-[#f04e23] text-white', about: 'Vendas, reembolsos e chargebacks', where: 'Na Hotmart: Ferramentas, depois Webhook.', tip: 'Marque o produto principal e todos os order bumps. O que ficar desmarcado não chega ao painel, e o faturamento aparece menor que o real.' },
  { id: 'wiapy', name: 'Wiapy', short: 'W', tile: 'bg-[#2f9e58] text-white', about: 'Pagamentos aprovados, pendentes e estornos', where: 'Na Wiapy: configurações de webhook do produto.' },
  { id: 'lowify', name: 'Lowify', short: 'Lo', tile: 'bg-[#5aa845] text-white', about: 'Vendas pagas, pendentes e reembolsadas', where: 'Na Lowify: configurações de webhook, campo “URL para enviar (POST)”.' },
  { id: 'kirvano', name: 'Kirvano', short: 'K', tile: 'bg-white text-[#14141c]', about: 'Vendas, Pix e boleto gerados, reembolsos', where: 'Na Kirvano: configurações de webhook.' },
  { id: 'cakto', name: 'Cakto', short: 'C', tile: 'bg-[#1f7a3f] text-white', about: 'Vendas, pendências e reembolsos', where: 'Na Cakto: configurações de webhook.' },
  { id: 'generic', name: 'Outra plataforma', short: '+', tile: 'bg-panel-2 text-muted', about: 'Webhook genérico para quem não está na lista', where: 'No campo de URL do webhook (POST) da sua plataforma.', tip: 'Faça uma venda de teste e confira em Vendas: cada plataforma envia os dados de um jeito, e algum campo pode não ser reconhecido.' },
]

function SalesTab({ dashboardId }: { dashboardId: string }) {
  const [connections, setConnections] = useState<Connection[] | null>(null)
  const [open, setOpen] = useState('')
  const [error, setError] = useState('')

  const load = async () => {
    try {
      const [t, w] = await Promise.all(['api-tokens', 'webhooks'].map(async (path) => {
        const res = await fetch(`/api/integrations/${path}?dashboardId=${dashboardId}`)
        if (!res.ok) throw new Error()
        return res.json()
      }))
      setConnections([
        ...(t.tokens || []).map((x: any) => ({ id: x.id, kind: 'token', name: x.name, platform: x.platform, currency: x.currency || 'BRL', urls: [{ title: 'URL do webhook', url: x.url }], lastUsed: x.last_used_at })),
        ...(w.webhooks || []).map((x: any) => ({ id: x.id, kind: 'webhook', name: x.name, platform: x.platform, currency: x.currency || 'BRL', urls: x.integrationUrls || [] })),
      ])
      setError('')
    } catch {
      setConnections((c) => c ?? [])
      setError('Não foi possível carregar as integrações. Recarregue a página.')
    }
  }
  useEffect(() => { load() }, [dashboardId])

  if (!connections) return <Loading rows={4} />
  return (
    <div className="space-y-4">
      {error && <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 px-4 py-3 text-sm text-bad">{error}</p>}
      <div className="grid grid-cols-1 items-start gap-3 md:gap-4 lg:grid-cols-2">
        {SALES_PLATFORMS.map((p) => (
          <PlatformCard key={p.id} platform={p} dashboardId={dashboardId} reload={load}
            connections={connections.filter((c) => c.platform === p.id)}
            open={open === p.id} onToggle={() => setOpen(open === p.id ? '' : p.id)} />
        ))}
      </div>
      <p className="text-xs text-muted">Cotações: Banco Central Europeu e <a href="https://www.exchangerate-api.com" target="_blank" rel="noreferrer" className="underline">Exchange Rate API</a>.</p>
    </div>
  )
}

function PlatformCard({ platform, connections, dashboardId, open, onToggle, reload }: {
  platform: (typeof SALES_PLATFORMS)[number]; connections: Connection[]; dashboardId: string; open: boolean; onToggle: () => void; reload: () => Promise<void>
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

function UrlBox({ label, url }: { label: string; url: string }) {
  return (
    <div>
      <div className="mb-1.5 text-xs text-muted">{label.replace('padrao', 'do webhook').replace('recorrencia', 'recorrência')}</div>
      <div className="flex items-center gap-2 rounded-lg border border-line bg-ink p-2 pl-3">
        <code className="min-w-0 flex-1 truncate text-xs" title={url}>{url}</code><CopyButton text={url} />
      </div>
    </div>
  )
}

function Tile({ children, className }: { children: React.ReactNode; className: string }) {
  return <span aria-hidden="true" className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl font-semibold ${className}`}>{children}</span>
}

function HelpTab() {
  const items = [
    ['Como o rastreamento funciona?', 'O script captura UTMs e click ids, grava a visita e repassa os parâmetros para o checkout.'],
    ['Preciso instalar outro pixel?', 'Não. O pixel de rastreio desta tela envia os eventos pelo servidor, pela API de Conversões da Meta.'],
    ['Quando o gasto atualiza?', 'A sincronização vem da Meta, pelas contas ligadas na aba Meta Ads.'],
    ['Dá para usar como aplicativo?', 'Sim. No Chrome, abra o menu do navegador, escolha Salvar e compartilhar e depois Instalar página como app.'],
  ]
  return <Panel title="Dúvidas"><div className="divide-y divide-line">{items.map(([q, a]) => <div key={q} className="px-4 py-4 md:px-5"><h3 className="font-semibold">{q}</h3><p className="mt-2 text-sm text-muted">{a}</p></div>)}</div></Panel>
}

function Info({ label, value }: { label: string; value: string }) {
  return <div><div className="mb-2 text-xs text-muted">{label}</div><div className="text-sm text-fg">{value}</div></div>
}

/** O banco grava "AAAA-MM-DD HH:MM:SS" em UTC, sem o Z. */
function formatDateTime(value: string) {
  const date = new Date(value.includes('T') ? value : `${value.replace(' ', 'T')}Z`)
  return date.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
}
