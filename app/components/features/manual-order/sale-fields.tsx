import { Field } from '../../ui/ui'
import type { ManualOrderCtx } from './use-manual-order'

export default function SaleFields({ m }: { m: ManualOrderCtx }) {
  const { rawText, setRawText, platform, setPlatform, externalId, setExternalId, status, setStatus, productName, setProductName, gross, setGross, net, setNet, fee, setFee, paymentMethod, setPaymentMethod, installments, setInstallments, createdAtLocal, setCreatedAtLocal, customerName, setCustomerName, customerEmail, setCustomerEmail, customerPhone, setCustomerPhone, customerDoc, setCustomerDoc, checkoutUrl, setCheckoutUrl, targets, parsedUrl, hasTracking, applyParsed } = m
  return (
    <>
      <div className="space-y-2 rounded-lg border border-line bg-ink/40 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium">Colar texto da venda (Cakto)</span>
          <button type="button" onClick={() => applyParsed(rawText)} disabled={!rawText.trim()} className="btn py-1 text-xs">
            Preencher campos
          </button>
        </div>
        <textarea
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          onPaste={(e) => {
            const pasted = e.clipboardData.getData('text')
            if (pasted) window.setTimeout(() => applyParsed(pasted), 0)
          }}
          rows={4}
          placeholder="Cole aqui o texto copiado da tela de detalhes da venda na Cakto..."
          className="field h-auto min-h-20 w-full py-2 text-xs"
        />
      </div>
      
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Plataforma">
          <select value={platform} onChange={(e) => setPlatform(e.target.value)} className="field w-full">
            <option value="cakto">Cakto</option>
            <option value="hotmart">Hotmart</option>
            <option value="kiwify">Kiwify</option>
            <option value="wiapy">Wiapy</option>
            <option value="xpag">XPag</option>
            <option value="lowify">Lowify</option>
            <option value="kirvano">Kirvano</option>
            <option value="generic">Outra</option>
          </select>
        </Field>
        <Field label="ID da venda">
          <input value={externalId} onChange={(e) => setExternalId(e.target.value)} placeholder="Ex: 5r37WZg" className="field w-full" required />
        </Field>
        <Field label="Status">
          <select value={status} onChange={(e) => setStatus(e.target.value as 'paid' | 'waiting_payment')} className="field w-full">
            <option value="paid">Pago</option>
            <option value="waiting_payment">Pendente</option>
          </select>
        </Field>
      </div>
      
      <Field label="Produto">
        <input value={productName} onChange={(e) => setProductName(e.target.value)} placeholder="Nome do produto" className="field w-full" required />
      </Field>
      
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Valor pago / bruto (R$)">
          <input inputMode="decimal" value={gross} onChange={(e) => setGross(e.target.value)} placeholder="19,90" className="field w-full" />
        </Field>
        <Field label="Valor líquido (R$)">
          <input inputMode="decimal" value={net} onChange={(e) => setNet(e.target.value)} placeholder="15,48" className="field w-full" />
        </Field>
        <Field label="Taxa (R$)">
          <input inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} placeholder="3,43" className="field w-full" />
        </Field>
      </div>
      
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Método">
          <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} className="field w-full">
            <option value="pix">PIX</option>
            <option value="credit_card">Cartão de crédito</option>
            <option value="boleto">Boleto</option>
          </select>
        </Field>
        <Field label="Parcelas">
          <input inputMode="numeric" value={installments} onChange={(e) => setInstallments(e.target.value.replace(/\D/g, ''))} className="field w-full" />
        </Field>
        <Field label="Data e hora da venda">
          <input type="datetime-local" value={createdAtLocal} onChange={(e) => setCreatedAtLocal(e.target.value)} className="field w-full" required />
        </Field>
      </div>
      
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nome">
          <input value={customerName} onChange={(e) => setCustomerName(e.target.value)} className="field w-full" />
        </Field>
        <Field label="E-mail">
          <input type="email" value={customerEmail} onChange={(e) => setCustomerEmail(e.target.value)} className="field w-full" />
        </Field>
        <Field label="Telefone">
          <input value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} className="field w-full" />
        </Field>
        <Field label="CPF / CNPJ">
          <input value={customerDoc} onChange={(e) => setCustomerDoc(e.target.value)} className="field w-full" />
        </Field>
      </div>
      
      <Field label="URL do Checkout (opcional, traz UTMs, fbclid e rt_vid)">
        <input type="url" value={checkoutUrl} onChange={(e) => setCheckoutUrl(e.target.value)} placeholder="https://pay.cakto.com.br/..." className="field w-full" />
        {hasTracking && (
          <span className="block text-xs text-good">
            Rastreamento detectado: {[
              (targets.utms.utm_campaign || targets.campaignName) && 'UTM campanha',
              parsedUrl.clickIds.fbclid && 'fbclid',
              parsedUrl.visitorId && 'rt_vid',
            ].filter(Boolean).join(' · ')}
          </span>
        )}
      </Field>
      
    </>
  )
}
