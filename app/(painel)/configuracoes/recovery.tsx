'use client'

import { useEffect, useState } from 'react'
import Icon from '../../components/ui/icons'
import { Loading, Switch, money, usePanel } from '../../components/ui/ui'
import type { Lang, OfferLang, OfferRecovery, RecoveryMode, RecoverySettings, Template, VariantB } from '@/lib/recovery/recovery-plan'

type MethodSeen = { platform: string; method: string; kind: string; label: string; orders: number; voucherLink: number; pixCode: number; pixPage: number; barcode: number; countries: string[] }

/** O que o botao do lembrete faz com cada meio de pagamento, e se esta tudo certo. */
function methodAction(m: MethodSeen): [ok: boolean, text: string] {
  if (m.kind === 'pix') return m.pixCode ? [true, `Mostra o QR Code do Pix gerado (${m.pixCode} de ${m.orders} com código). Se venceu, leva ao checkout.`] : [false, 'A plataforma não manda o código Pix: o botão leva ao checkout.']
  if (m.kind === 'voucher') return m.voucherLink ? [true, `Leva ao comprovante já gerado (${m.voucherLink} de ${m.orders} com link).`] : [false, 'A plataforma não manda o link do comprovante: o botão leva ao checkout.']
  if (m.kind === 'online') return [true, 'Débito online vence na hora: o botão leva ao checkout.']
  if (m.kind === 'card') return [true, 'Cartão: o botão leva ao checkout.']
  return [false, 'Meio não reconhecido: o botão leva ao checkout.']
}

function Methods({ methods }: { methods: MethodSeen[] }) {
  return (
    <section className="card p-4 md:p-5">
      <h2 className="font-semibold">Meios de pagamento vistos</h2>
      <p className="text-sm text-muted">Pedidos dos últimos 90 dias. Mostra, para cada meio que chegou, para onde o botão do lembrete leva.</p>
      {methods.length ? (
        <ul className="mt-3 divide-y divide-line/60">
          {methods.map((m) => {
            const [ok, text] = methodAction(m)
            return (
              <li key={`${m.platform}|${m.method}`} className="flex gap-3 py-3 text-sm">
                <span className={`mt-0.5 shrink-0 ${ok ? 'text-good' : 'text-warn'}`}>{ok ? '✓' : '!'}</span>
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{m.platform} · {m.method} <span className="font-normal text-muted">({m.label})</span></div>
                  <div className="text-muted">{text}</div>
                  <div className="text-xs text-muted">{m.orders} {m.orders === 1 ? 'pedido' : 'pedidos'}{m.countries.length ? ` · ${m.countries.join(', ')}` : ''}</div>
                </div>
              </li>
            )
          })}
        </ul>
      ) : <p className="mt-3 text-sm text-muted">Nenhum pedido com meio de pagamento informado ainda.</p>}
    </section>
  )
}

type Stats = { days: number; steps: { step: number; sent: number; recovered: number; amountCents: number }[] }
type OfferRow = { id: string; name: string; status: string }

const MODES: { id: RecoveryMode; label: string; hint: string }[] = [
  { id: 'auto', label: 'Automático', hint: 'Os lembretes saem sozinhos' },
  { id: 'manual', label: 'Manual', hint: 'Só pelo botão em Pedidos' },
  { id: 'off', label: 'Desligado', hint: 'Nenhum e-mail' },
]
const EMPTY: OfferRecovery = { mode: 'manual', lang: 'auto', discountUrl: '', discountLabel: '' }
const STEP_NAMES = ['1º lembrete', '2º lembrete', '3º com desconto']

export default function Recovery() {
  const { dashboardId, currency } = usePanel()
  const [s, setS] = useState<RecoverySettings | null>(null)
  const [info, setInfo] = useState<{ hasApiKey: boolean; ready: boolean; stats: Stats | null; clicks?: Record<number, number>; methods?: MethodSeen[]; variants?: { variant: 'A' | 'B'; sent: number; clicks: number; recovered: number; netCents: number }[] } | null>(null)
  const [offers, setOffers] = useState<OfferRow[]>([])
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState('')
  // Ultimo estado salvo: o resumo do remetente mostra so o que ja vale de verdade.
  const [persisted, setPersisted] = useState<RecoverySettings | null>(null)
  const [senderOpen, setSenderOpen] = useState(false)

  useEffect(() => {
    if (!dashboardId) return
    fetch(`/api/recovery/settings?dashboardId=${dashboardId}`).then((r) => r.json())
      .then((j) => { if (!j.settings) throw new Error(); setS(j.settings); setPersisted(j.settings); setInfo(j) })
      .catch(() => setError('Não foi possível carregar a recuperação. Recarregue a página.'))
    fetch(`/api/offers?dashboardId=${dashboardId}`).then((r) => r.json()).then((j) => setOffers(j.offers ?? [])).catch(() => {})
  }, [dashboardId])

  if (!s) return error ? <p role="alert" className="text-sm text-bad">{error}</p> : <Loading rows={3} />

  const save = async (next: RecoverySettings, where = '') => {
    setBusy(true)
    const res = await fetch('/api/recovery/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next) }).catch(() => null)
    const j = res?.ok ? await res.json().catch(() => null) : null
    setBusy(false)
    if (!j?.settings) { setError('Não foi salvo. Tente de novo.'); return }
    if (where === 'remetente' && !j.settings.fromEmail) { setError('E-mail de envio inválido. Confira o endereço.'); return }
    setError(''); setS(j.settings); setPersisted(j.settings); setSaved(where || 'geral')
    if (where === 'remetente') setSenderOpen(false)
    setTimeout(() => setSaved(''), 2500)
  }
  const offerCfg = (id: string) => s.offers[id] ?? EMPTY
  const setOffer = (id: string, patch: Partial<OfferRecovery>) => setS({ ...s, offers: { ...s.offers, [id]: { ...offerCfg(id), ...patch } } })
  const setDelay = (i: number, v: number) => { const d = [...s.delays] as [number, number, number]; d[i] = v; setS({ ...s, delays: d }) }
  const recovered = info?.stats?.steps.reduce((a, x) => a + x.recovered, 0) ?? 0
  const amount = info?.stats?.steps.reduce((a, x) => a + x.amountCents, 0) ?? 0

  const SaveButton = ({ where, label = 'Salvar' }: { where: string; label?: string }) => (
    <div className="flex items-center justify-end gap-3">
      {saved === where && <span role="status" className="text-sm text-good"><Icon name="check" className="inline h-4 w-4" /> Salvo</span>}
      <button type="button" onClick={() => void save(s, where)} disabled={busy} className="btn btn-primary">{busy ? 'Salvando...' : label}</button>
    </div>
  )

  return (
    <div className="space-y-5">
      {error && <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 px-4 py-3 text-sm text-bad">{error}</p>}

      <section className="card p-4 md:p-5">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand/15 text-brand"><Icon name="money" className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold">Envio automático</h2>
            <p className="text-sm text-muted">Liga os lembretes automáticos nas ofertas marcadas como Automático. O envio manual em Pedidos funciona com ele ligado ou desligado.</p>
          </div>
          <Switch checked={s.enabled} onChange={(enabled) => void save({ ...s, enabled }, 'geral')} label="Ligar envio automático" />
        </div>
        <p className="mt-4 text-sm text-muted">
          {s.startedAt
            ? <>O automático só considera pedidos feitos a partir de <b className="text-fg">{new Date(s.startedAt).toLocaleString('pt-BR')}</b>. Pedidos anteriores nunca recebem e-mail sozinhos.</>
            : 'Ao ligar, só os pedidos feitos dali em diante recebem e-mail automático. Os antigos ficam de fora.'}
        </p>
        {!info?.hasApiKey && <p className="mt-3 rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-sm">Falta a variável <code>RESEND_API_KEY</code> no servidor. Sem ela nenhum e-mail sai.</p>}
      </section>

      <section className="card space-y-4 p-4 md:p-5">
        <div>
          <h2 className="font-semibold">Remetente</h2>
          <p className="text-sm text-muted">Quem aparece como remetente dos e-mails. O domínio do e-mail precisa estar verificado na Resend.</p>
        </div>
        {persisted?.fromEmail && !senderOpen ? (
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-good/30 bg-good/5 px-3 py-3">
            <Icon name="check" className="h-5 w-5 shrink-0 text-good" />
            <div className="min-w-0 flex-1">
              <div className="break-all font-medium">{persisted.fromName ? `${persisted.fromName} <${persisted.fromEmail}>` : persisted.fromEmail}</div>
              <div className="break-all text-xs text-muted">{persisted.replyTo ? `Respostas vão para ${persisted.replyTo}` : 'Respostas voltam para o próprio e-mail de envio'}</div>
            </div>
            {saved === 'remetente' && <span role="status" className="text-sm text-good">Salvo</span>}
            <button type="button" onClick={() => setSenderOpen(true)} className="btn"><Icon name="edit" /> Editar</button>
          </div>
        ) : (<>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-sm">Nome que o cliente vê<input className="field mt-1 w-full" value={s.fromName} onChange={(e) => setS({ ...s, fromName: e.target.value })} placeholder="Ex.: Ateliê Criativo" /></label>
          <label className="text-sm">E-mail de envio<input className="field mt-1 w-full" type="email" value={s.fromEmail} onChange={(e) => setS({ ...s, fromEmail: e.target.value })} placeholder="contato@seudominio.com" /></label>
          <label className="text-sm">Respostas vão para (opcional)<input className="field mt-1 w-full" type="email" value={s.replyTo} onChange={(e) => setS({ ...s, replyTo: e.target.value })} placeholder="seuemail@gmail.com" /></label>
        </div>
        <div className="flex items-center justify-end gap-3">
          {persisted?.fromEmail && <button type="button" onClick={() => { setS({ ...s, fromName: persisted.fromName, fromEmail: persisted.fromEmail, replyTo: persisted.replyTo }); setSenderOpen(false) }} className="btn">Cancelar</button>}
          <button type="button" onClick={() => void save(s, 'remetente')} disabled={busy} className="btn btn-primary">{busy ? 'Salvando...' : 'Salvar remetente'}</button>
        </div>
        </>)}
      </section>

      <section className="card p-4 md:p-5">
        <h2 className="font-semibold">Ofertas</h2>
        <p className="text-sm text-muted">Comece no <b className="text-fg">Manual</b>: o e-mail só sai quando você clicar em <i>Enviar lembrete agora</i> no pedido, então dá para testar sem afetar clientes. Passe para <b className="text-fg">Automático</b> quando estiver tudo certo.</p>
        <div className="mt-3 divide-y divide-line/60">
          {offers.filter((o) => o.status !== 'paused').map((o) => {
            const c = offerCfg(o.id)
            const open = editing === o.id
            return (
              <div key={o.id} className="py-4">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="min-w-[12rem] flex-1">
                    <div className="font-medium">{o.name}</div>
                    <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted">
                      <span className={c.discountUrl ? 'text-good' : ''}>{c.discountUrl ? '✓' : '○'} Desconto do 3º e-mail</span>
                    </div>
                  </div>
                  <div className="segmented" role="radiogroup" aria-label={`Envio em ${o.name}`}>
                    {MODES.map((m) => (
                      <button key={m.id} type="button" role="radio" aria-checked={c.mode === m.id} title={m.hint} disabled={busy}
                        onClick={() => void save({ ...s, offers: { ...s.offers, [o.id]: { ...c, mode: m.id } } }, o.id)}
                        className={`segment ${c.mode === m.id ? 'bg-accent font-medium text-white hover:text-white' : ''}`}>{m.label}</button>
                    ))}
                  </div>
                  <button type="button" onClick={() => setEditing(open ? '' : o.id)} aria-expanded={open} className="btn"><Icon name="edit" /> Opções</button>
                </div>
                {saved === o.id && !open && <p role="status" className="mt-1 text-xs text-good">Salvo: {MODES.find((m) => m.id === c.mode)?.hint}</p>}
                {open && (
                  <div className="mt-3 space-y-3 rounded-lg border border-line bg-panel-2/40 p-3">
                    <div className="grid gap-3 sm:grid-cols-[1fr_9rem]">
                      <label className="block text-sm">
                        <span className="font-medium">Checkout com desconto (3º e-mail)</span>
                        <span className="block text-xs text-muted">Crie na plataforma (Cakto, Kirvano...) um checkout ou cupom com desconto e cole o link aqui. Sem ele, o 3º e-mail não sai.</span>
                        <input className="field mt-1 w-full" value={c.discountUrl} onChange={(e) => setOffer(o.id, { discountUrl: e.target.value })} placeholder="https://..." />
                      </label>
                      <label className="block text-sm">
                        <span className="font-medium">Texto do desconto</span>
                        <span className="block text-xs text-muted">Aparece no assunto.</span>
                        <input className="field mt-1 w-full" value={c.discountLabel} onChange={(e) => setOffer(o.id, { discountLabel: e.target.value })} placeholder="Ex.: 50% OFF" />
                      </label>
                    </div>
                    <label className="block text-sm">
                      <span className="font-medium">Idioma dos e-mails</span>
                      <span className="block text-xs text-muted">Automático decide por moeda e país de quem comprou. Fixe um idioma se a oferta é só de um público.</span>
                      <select className="field mt-1" value={c.lang} onChange={(e) => setOffer(o.id, { lang: e.target.value as OfferLang })}>
                        <option value="auto">Automático</option><option value="pt">Sempre português</option><option value="es">Sempre espanhol</option>
                      </select>
                    </label>
                    <SaveButton where={o.id} label="Salvar opções" />
                  </div>
                )}
              </div>
            )
          })}
          {!offers.length && <p className="py-4 text-sm text-muted">Nenhuma oferta cadastrada nesta operação.</p>}
        </div>
      </section>

      <Messages s={s} setS={setS} save={save} busy={busy} saved={saved} />

      <details className="card group p-4 md:p-5">
        <summary className="flex cursor-pointer list-none items-center gap-2 font-semibold [&::-webkit-details-marker]:hidden">
          Horários dos lembretes<Icon name="chevron" className="ml-auto h-4 w-4 text-muted transition-transform group-open:rotate-180" />
        </summary>
        <div className="mt-4 space-y-4">
          <div>
            <div className="text-sm font-medium">Quando mandar no automático (horas depois do pedido)</div>
            <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
              {STEP_NAMES.map((name, i) => (
                <label key={name} className="flex items-center gap-2">{name}
                  <input type="number" min={0.25} max={168} step={0.25} className="field w-20" value={s.delays[i]} onChange={(e) => setDelay(i, Number(e.target.value))} />h
                </label>
              ))}
              <label className="flex items-center gap-2">Desconto vale por<input type="number" min={1} max={168} className="field w-20" value={s.discountHours} onChange={(e) => setS({ ...s, discountHours: Number(e.target.value) })} />h</label>
            </div>
            <p className="mt-2 text-xs text-muted">Só sai das 8h às 21h no horário de quem comprou. O prazo do desconto é o que o e-mail promete: desative o cupom na plataforma depois dele.</p>
          </div>
          <SaveButton where="horarios" />
        </div>
      </details>

      {info?.methods && <Methods methods={info.methods} />}

      {info?.variants && info.variants.some((x) => x.variant === 'B' && x.sent > 0) && (
        <section className="card p-4 md:p-5">
          <h2 className="font-semibold">Teste A/B dos e-mails</h2>
          <p className="text-sm text-muted">Últimos {info.stats?.days ?? 30} dias. Cada pedido cai sempre na mesma variante (sorteio 50/50). Só entra no teste o passo com variante B preenchida.</p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-muted"><th className="py-2 pr-3 font-normal">Variante</th><th className="px-3 text-right font-normal">Enviados</th><th className="px-3 text-right font-normal">Cliques</th><th className="px-3 text-right font-normal">Vendas recuperadas</th><th className="pl-3 text-right font-normal">Receita líquida</th></tr></thead>
              <tbody className="divide-y divide-line/60">
                {info.variants.map((x) => <tr key={x.variant}><td className="py-2 pr-3 font-medium">{x.variant}</td><td className="px-3 text-right tabular-nums">{x.sent}</td><td className="px-3 text-right tabular-nums">{x.clicks}</td><td className="px-3 text-right tabular-nums">{x.recovered}</td><td className="pl-3 text-right tabular-nums">{money(x.netCents, currency)}</td></tr>)}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {info?.stats && (
        <section className="card p-4 md:p-5">
          <h2 className="font-semibold">Resultados dos últimos {info.stats.days} dias</h2>
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {STEP_NAMES.map((name, i) => {
              const x = info.stats!.steps.find((v) => v.step === i + 1)
              return <div key={name} className="rounded-lg border border-line p-3"><div className="text-xs text-muted">{name}</div><div className="text-lg font-semibold">{x?.sent ?? 0} enviados</div><div className="text-xs text-muted">{info.clicks?.[i + 1] ?? 0} clicaram · {x?.recovered ?? 0} pagos depois</div></div>
            })}
            <div className="rounded-lg border border-brand/40 bg-brand/10 p-3"><div className="text-xs text-muted">Recuperado</div><div className="text-lg font-semibold">{money(amount, currency)}</div><div className="text-xs text-muted">{recovered} {recovered === 1 ? 'venda recuperada' : 'vendas recuperadas'}</div></div>
          </div>
        </section>
      )}
    </div>
  )
}

const LANGS: [Lang, string][] = [['pt', 'Português'], ['es', 'Español']]
const STEPS = ['1', '2', '3'] as const

/** Texto dos 3 lembretes em cada idioma, com previa. */
function Messages({ s, setS, save, busy, saved }: {
  s: RecoverySettings; setS: (s: RecoverySettings) => void; save: (s: RecoverySettings, where?: string) => Promise<void>; busy: boolean; saved: string
}) {
  const [lang, setLang] = useState<Lang>('pt')
  const [step, setStep] = useState<(typeof STEPS)[number]>('1')
  const [preview, setPreview] = useState<{ subject: string; html: string } | null>(null)
  const t = s.templates[lang][step]
  const set = (patch: Partial<Template>) => setS({ ...s, templates: { ...s.templates, [lang]: { ...s.templates[lang], [step]: { ...t, ...patch } } } })
  const b = s.variants[lang][step]
  const setB = (patch: Partial<VariantB>) => setS({ ...s, variants: { ...s.variants, [lang]: { ...s.variants[lang], [step]: { ...b, ...patch } } } })

  async function showPreview() {
    const j = await fetch('/api/recovery/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ templates: s.templates, lang, step }) }).then((r) => r.json()).catch(() => null)
    if (j?.html) setPreview(j)
  }

  return (
    <section className="card space-y-4 p-4 md:p-5">
      <div>
        <h2 className="font-semibold">Mensagens</h2>
        <p className="text-sm text-muted">O idioma é escolhido sozinho: <b className="text-fg">espanhol</b> quando o cliente paga em moeda latina (MXN, COP, CLP, ARS, PEN...) ou é de país hispânico; <b className="text-fg">português</b> no resto. Dá para fixar o idioma em cada oferta, em Opções.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <div className="segmented" role="tablist" aria-label="Idioma">
          {LANGS.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={lang === id} onClick={() => { setLang(id); setPreview(null) }} className="segment">{label}</button>)}
        </div>
        <div className="segmented" role="tablist" aria-label="Lembrete">
          {STEPS.map((id) => <button key={id} type="button" role="tab" aria-selected={step === id} onClick={() => { setStep(id); setPreview(null) }} className="segment">{id === '3' ? '3º com desconto' : `${id}º lembrete`}</button>)}
        </div>
      </div>
      <label className="block text-sm">Assunto<input className="field mt-1 w-full" value={t.subject} onChange={(e) => set({ subject: e.target.value })} /></label>
      <label className="block text-sm">Texto<textarea className="field mt-1 min-h-40 w-full py-2" value={t.body} onChange={(e) => set({ body: e.target.value })} /></label>
      <label className="block text-sm">Texto do botão<input className="field mt-1 w-full sm:w-72" value={t.cta} onChange={(e) => set({ cta: e.target.value })} /></label>
      <div className="space-y-2 rounded-lg border border-line bg-panel-2/40 p-3">
        <div className="text-sm font-medium">Teste A/B (opcional)</div>
        <p className="text-xs text-muted">Metade dos pedidos, sorteada por pedido, recebe a variante B neste lembrete. Deixe vazio para não testar. O resultado aparece em Resultados.</p>
        <label className="block text-sm">Assunto da variante B<input className="field mt-1 w-full" value={b.subject} onChange={(e) => setB({ subject: e.target.value })} placeholder="Vazio: mesmo assunto" /></label>
        {step === '3' && <label className="block text-sm">Texto do desconto da variante B<input className="field mt-1 w-full sm:w-72" value={b.discountLabel} maxLength={40} onChange={(e) => setB({ discountLabel: e.target.value })} placeholder="Ex.: 40% OFF" /></label>}
      </div>
      <p className="text-xs text-muted">Variáveis: <code>{'{nome}'}</code> primeiro nome · <code>{'{produto}'}</code> · <code>{'{desconto}'}</code> ex.: 50% OFF · <code>{'{horas}'}</code> prazo do desconto. Linha em branco separa parágrafos. Código Pix/boleto, aviso &quot;se já pagou&quot; e descadastro entram sozinhos.</p>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <button type="button" onClick={() => { set({ subject: '', body: '', cta: '' }); setPreview(null) }} className="btn mr-auto">Restaurar padrão</button>
        <button type="button" onClick={showPreview} className="btn"><Icon name="eye" /> Ver prévia</button>
        {saved === 'mensagens' && <span role="status" className="text-sm text-good"><Icon name="check" className="inline h-4 w-4" /> Salvo</span>}
        <button type="button" onClick={() => void save(s, 'mensagens')} disabled={busy} className="btn btn-primary">{busy ? 'Salvando...' : 'Salvar mensagens'}</button>
      </div>
      <p className="text-xs text-muted">Restaurar padrão limpa os campos; ao salvar, voltam os textos originais.</p>
      {preview && (
        <div className="overflow-hidden rounded-lg border border-line">
          <div className="border-b border-line bg-panel-2/40 px-3 py-2 text-sm"><span className="text-muted">Assunto:</span> {preview.subject}</div>
          <iframe title="Prévia do e-mail" srcDoc={preview.html} sandbox="" className="h-[28rem] w-full bg-white" />
        </div>
      )}
    </section>
  )
}
