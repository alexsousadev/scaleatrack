'use client'

import { useState } from 'react'
import Icon from '../../components/ui/icons'
import { Modal } from '../../components/ui/ui'

const STEP_LABEL: Record<number, string> = { 1: '1º lembrete', 2: '2º lembrete', 3: '3º com desconto' }

type Plan = { step: number | null; resend?: boolean; to: string; subject: string; link: string; reason: string; lang?: string; langWhy?: string }

export const parseSent = (v?: string | null) =>
  String(v || '').split(',').filter(Boolean).map((x) => { const [step, at] = x.split('|'); return { step: Number(step), at } }).sort((a, b) => a.step - b.step)

const fmt = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

/** Linha curta na lista: quantos lembretes ja sairam. */
export function RecoveryBadge({ sent }: { sent?: string | null }) {
  const n = parseSent(sent).filter((x) => x.step <= 3).length
  if (!n) return null
  return <div className="text-xs text-brand"><Icon name="check" className="inline h-3 w-3" /> {n} {n === 1 ? 'lembrete' : 'lembretes'}</div>
}

/** Historico de e-mails do pedido e envio do proximo lembrete na hora, com confirmacao. */
export function RecoveryPanel({ row, onSent }: { row: any; onSent: (sent: string) => void }) {
  const sent = parseSent(row.recovery_sent)
  const pending = row.status === 'waiting_payment'
  const [plan, setPlan] = useState<Plan | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')

  async function open(step?: number) {
    setBusy(true); setError(''); setDone('')
    const j = await fetch(`/api/recovery/send?orderId=${encodeURIComponent(row.id)}${step ? `&step=${step}` : ''}`).then((r) => r.json()).catch(() => null)
    setBusy(false)
    if (!j) { setError('Não foi possível consultar. Tente de novo.'); return }
    if (!j.step) { setError(j.reason || 'Nada para enviar.'); return }
    setPlan(j)
  }

  async function send() {
    if (!plan?.step) return
    setBusy(true)
    const res = await fetch('/api/recovery/send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orderId: row.id, step: plan.step, again: !!plan.resend }) }).catch(() => null)
    const j = await res?.json().catch(() => null)
    setBusy(false)
    if (!res?.ok) { setError(j?.error || 'O e-mail não saiu. Tente de novo.'); setPlan(null); return }
    setDone(`${STEP_LABEL[plan.step]} ${plan.resend ? 'reenviado' : 'enviado'} para ${plan.to}.`)
    // Reenvio troca a data do passo; envio novo acrescenta.
    onSent([...sent.filter((x) => x.step !== plan.step).map((x) => `${x.step}|${x.at}`), `${plan.step}|${new Date().toISOString()}`].join(','))
    setPlan(null)
  }

  if (!pending && !sent.length) return null
  return (
    <div className="border-t border-line/60 px-4 py-3 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <div className="mr-auto">
          <div className="font-medium">Recuperação por e-mail</div>
          {sent.length
            ? <ul className="mt-1 space-y-0.5 text-muted">{sent.map((x) => (
                <li key={x.step} className="flex flex-wrap items-center gap-x-2">
                  <span><Icon name="check" className="inline h-3.5 w-3.5 text-good" /> {STEP_LABEL[x.step] ?? `Passo ${x.step}`} · {fmt(x.at)}</span>
                  {pending && <button type="button" onClick={() => open(x.step)} disabled={busy} className="text-xs text-brand hover:underline disabled:opacity-50">Reenviar</button>}
                </li>
              ))}</ul>
            : <p className="text-muted">Nenhum e-mail enviado ainda.</p>}
        </div>
        {pending && <button type="button" onClick={() => open()} disabled={busy} className="btn">{busy && !plan ? 'Consultando...' : <><Icon name="bell" /> Enviar próximo lembrete</>}</button>}
      </div>
      {error && <p role="alert" className="mt-2 text-bad">{error}</p>}
      {done && <p role="status" className="mt-2 text-good">{done}</p>}

      {plan && (
        <Modal title={`${plan.resend ? 'Reenviar' : 'Enviar'} ${STEP_LABEL[plan.step!]}?`} description={plan.resend ? 'Este lembrete já foi enviado antes. Ele sai de novo agora, com o texto atual.' : 'O e-mail sai na hora, sem esperar o horário programado.'} onClose={() => setPlan(null)}
          footer={<><button type="button" onClick={() => setPlan(null)} className="btn">Cancelar</button><button type="button" onClick={send} disabled={busy} className="btn btn-primary">{busy ? 'Enviando...' : plan.resend ? 'Reenviar agora' : 'Enviar agora'}</button></>}>
          <dl className="space-y-2 text-sm">
            <div><dt className="text-muted">Para</dt><dd className="break-all">{plan.to}</dd></div>
            {plan.lang && <div><dt className="text-muted">Idioma</dt><dd>{plan.lang === 'es' ? 'Espanhol' : 'Português'}{plan.langWhy ? ` (${plan.langWhy})` : ''}</dd></div>}
            <div><dt className="text-muted">Assunto</dt><dd>{plan.subject}</dd></div>
            <div><dt className="text-muted">Botão leva para</dt><dd className="break-all text-xs">{plan.link}</dd></div>
          </dl>
          {plan.reason && <p className="rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-sm">{plan.reason}</p>}
        </Modal>
      )}
    </div>
  )
}
