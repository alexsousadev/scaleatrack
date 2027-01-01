'use client'

import { useRef, useState } from 'react'
import { errMessage } from '@/lib/errors'
import Icon from '../../components/ui/icons'
import { usePanel } from '../../components/ui/ui'

type Plan = { section: string; label: string; count: number; notes: string[] }

/** Exporta e importa regras, recuperação, modelos de /subir, critérios de testes e metas. Sem segredos. */
export default function ConfigPack() {
  const { dashboardId, dashboards } = usePanel()
  const file = useRef<HTMLInputElement>(null)
  const [pack, setPack] = useState<unknown>(null)
  const [plan, setPlan] = useState<Plan[] | null>(null)
  const [chosen, setChosen] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const name = dashboards.find((d) => d.id === dashboardId)?.name

  async function exportIt() {
    setError(''); setDone('')
    const res = await fetch(`/api/config-pack?dashboardId=${dashboardId}`).catch(() => null)
    if (!res?.ok) return setError('Não foi possível exportar.')
    const url = URL.createObjectURL(await res.blob())
    Object.assign(document.createElement('a'), { href: url, download: 'scaletrack-config.json' }).click()
    URL.revokeObjectURL(url)
  }

  async function call(body: object) {
    const res = await fetch('/api/config-pack', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dashboardId, ...body }) }).catch(() => null)
    const j = await res?.json().catch(() => ({}))
    if (!res?.ok) throw new Error(j?.error || 'Não foi possível importar.')
    return j
  }

  async function pick(f: File | undefined) {
    setError(''); setDone(''); setPlan(null)
    if (!f) return
    setBusy(true)
    try {
      const parsed = JSON.parse(await f.text())
      const j = await call({ pack: parsed, sections: ['rules', 'recovery', 'launchTemplates', 'criteria', 'goal'], apply: false })
      setPack(parsed); setPlan(j.plan); setChosen(j.plan.map((p: Plan) => p.section))
    } catch (e) {
      setError(e instanceof SyntaxError ? 'Arquivo não é um JSON válido.' : errMessage(e))
    } finally { setBusy(false); if (file.current) file.current.value = '' }
  }

  async function apply() {
    setBusy(true); setError('')
    try {
      const j = await call({ pack, sections: chosen, apply: true })
      setDone(`Importado: ${j.plan.map((p: Plan) => `${p.label} (${p.count})`).join(', ') || 'nada'}.`)
      setPlan(null); setPack(null)
    } catch (e) { setError(errMessage(e)) } finally { setBusy(false) }
  }

  return (
    <section className="card p-4 md:p-5">
      <div className="flex items-center gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand/15 text-brand"><Icon name="download" className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1"><h2 className="font-semibold">Pacote de configuração</h2><p className="text-sm text-muted">Leve regras, recuperação, modelos de /subir, critérios de testes e metas de uma operação para outra. Sem tokens nem senhas.</p></div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <button onClick={exportIt} className="btn"><Icon name="download" /> Exportar {name ? `de ${name}` : ''}</button>
        <button onClick={() => file.current?.click()} disabled={busy} className="btn"><Icon name="launch" /> Importar para {name ?? 'esta operação'}</button>
        <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => void pick(e.target.files?.[0])} />
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-bad">{error}</p>}
      {done && <p className="mt-3 text-sm text-good">{done}</p>}
      {plan && (
        <div className="mt-4 space-y-3 border-t border-line pt-4">
          <p className="text-sm font-medium">Prévia: escolha o que importar{name ? ` em ${name}` : ''}</p>
          {plan.length === 0 && <p className="text-sm text-muted">O arquivo não tem nada importável.</p>}
          {plan.map((p) => (
            <label key={p.section} className="flex items-start gap-3 text-sm">
              <input type="checkbox" className="mt-1" checked={chosen.includes(p.section)} onChange={(e) => setChosen(e.target.checked ? [...chosen, p.section] : chosen.filter((s) => s !== p.section))} />
              <span><span className="font-medium">{p.label}</span> <span className="text-muted">· {p.count} {p.count === 1 ? 'item' : 'itens'}</span>
                {p.notes.map((n, i) => <span key={i} className="block text-xs text-muted">{n}</span>)}</span>
            </label>
          ))}
          <div className="flex gap-2">
            <button onClick={apply} disabled={busy || !chosen.length} className="btn btn-primary">Importar selecionados</button>
            <button onClick={() => { setPlan(null); setPack(null) }} className="btn">Cancelar</button>
          </div>
        </div>
      )}
    </section>
  )
}
