import type { PixelRow, PixelTargetRow } from '@/lib/db/types'
import { useEffect, useState } from 'react'
import { Field, Modal } from '../../../components/ui/ui'
import { Panel, CopyButton, Badge, Info } from './shared'

export type PixelItem = PixelRow & { targets?: (Partial<PixelTargetRow> & { capi_token_suffix?: string })[] }

export function PixelsTab({ dashboardId }: { dashboardId: string }) {
  const [pixels, setPixels] = useState<PixelItem[]>([])
  const [trackingDomain, setTrackingDomain] = useState('')
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<PixelItem | null>(null)
  const [msg, setMsg] = useState('')
  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const scriptOrigin = trackingDomain ? `https://${trackingDomain}` : origin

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
      .then((j) => {
        setPixels(j.pixels || [])
        setTrackingDomain(String(j.trackingDomain || ''))
      })

  useEffect(() => {
    load()
  }, [dashboardId])

  function openNew() {
    setEditing(null)
    setForm(emptyForm)
    setMsg('')
    setModalOpen(true)
  }

  function openEdit(pixel: PixelItem) {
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
                snippet={`<script src="${scriptOrigin}/t.js" data-id="${dashboardId}" defer></script>`}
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
                      ['pay.hotmart.com', 'pay.kiwify.com.br', 'checkout.wiapay.com.br', 'checkout.lowify.com.br', 'checkout'].includes(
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
                    <option value="pay.kiwify.com.br">Kiwify (pay.kiwify.com.br)</option>
                    <option value="checkout.wiapay.com.br">Wiapay (wiapay)</option>
                    <option value="checkout.lowify.com.br">Lowify (lowify)</option>
                    <option value="checkout">Genérico (checkout)</option>
                    <option value="outro">Outro (digitar manual)...</option>
                  </select>

                  {(!['pay.hotmart.com', 'pay.kiwify.com.br', 'checkout.wiapay.com.br', 'checkout.lowify.com.br', 'checkout'].includes(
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
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={form.browserPixel} onChange={(e) => setForm({ ...form, browserPixel: e.target.checked })} /><span>Disparar também o pixel no navegador<span className="block text-xs text-muted">O script instala o pixel e usa o mesmo ID do servidor (event_id), para a Meta não contar em dobro. Remova do &lt;head&gt; qualquer outro código base do Meta Pixel ou eventos InitiateCheckout duplicados.</span></span></label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.sendPageView} onChange={(e) => setForm({ ...form, sendPageView: e.target.checked })} />Enviar visitas (PageView) pelo servidor</label>
          <details className="rounded-md border border-line bg-ink/35 p-3"><summary className="cursor-pointer text-xs text-muted">Opções avançadas</summary><div className="mt-3 grid gap-2"><select value={form.sendPurchaseType} onChange={(e) => setForm({ ...form, sendPurchaseType: e.target.value })} className="field"><option value="paid_sales_only">Purchase só vendas pagas</option><option value="paid_plus_payment_info">Purchase pagas + AddPaymentInfo em pendentes</option><option value="paid_and_pending_sales">Purchase pagas e pendentes</option></select><select value={form.sendValueType} onChange={(e) => setForm({ ...form, sendValueType: e.target.value })} className="field"><option value="commission">Valor: comissão</option><option value="gross">Valor: bruto</option><option value="no_value">Sem valor</option></select><input value={form.testCode} onChange={(e) => setForm({ ...form, testCode: e.target.value })} className="field" placeholder="Código de teste" /></div></details>
          {msg && <p className="text-xs text-bad">{msg}</p>}
          <div className="flex justify-end gap-2"><button onClick={() => setModalOpen(false)} className="btn">Cancelar</button><button onClick={save} className="btn btn-primary">{editing ? 'Salvar' : 'Criar Pixel'}</button></div>
        </Modal>
      )}
    </div>
  )
}

export function PixelCard({ pixel, dashboardId, snippet, onToggle, onEdit, onRemove }: { pixel: PixelItem; dashboardId: string; snippet: string; onToggle: (enabled: boolean) => void; onEdit: () => void; onRemove: () => void }) {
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
