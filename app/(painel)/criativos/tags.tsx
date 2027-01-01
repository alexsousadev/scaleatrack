'use client'

import { useState } from 'react'
import { PRESET_TAGS, MAX_TAGS } from '@/lib/creatives/creative-tags-config'
import { money, pct, ratio, num } from '../../components/ui/ui'

export type Agg = { spend: number; revenue: number; cost: number; video3s: number; videoImpressions: number; sales: number }

export function TagChips({ tags }: { tags: string[] }) {
  if (!tags.length) return null
  return <span className="mt-1 flex flex-wrap gap-1">{tags.map((t) => <span key={t} className="rounded-full bg-brand/15 px-2 py-0.5 text-xs text-brand">{t}</span>)}</span>
}

export function TagEditor({ dashboardId, creativeKey, tags, onChange }: { dashboardId: string; creativeKey: string; tags: string[]; onChange: (tags: string[]) => void }) {
  const [custom, setCustom] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function toggle(tag: string, on: boolean) {
    if (!tag.trim() || busy) return
    setBusy(true); setError('')
    const r = await fetch('/api/creatives/tags', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dashboardId, key: creativeKey, tag, on }) }).catch(() => null)
    const j = await r?.json().catch(() => null)
    if (r?.ok && j) { onChange(j.tags); setCustom('') } else setError(j?.error || 'Não foi possível salvar a tag.')
    setBusy(false)
  }
  const options = [...PRESET_TAGS, ...tags.filter((t) => !PRESET_TAGS.includes(t))]
  return (
    <div className="mb-4 space-y-2">
      <div className="text-xs text-muted">Tags de ângulo e formato (até {MAX_TAGS})</div>
      <div className="flex flex-wrap items-center gap-2">
        {options.map((t) => { const on = tags.includes(t); return <button key={t} type="button" aria-pressed={on} disabled={busy} onClick={() => void toggle(t, !on)} className={`rounded-full border px-3 py-1 text-xs transition-colors ${on ? 'border-brand bg-brand/15 text-brand' : 'border-line text-muted hover:text-fg'}`}>{t}</button> })}
        <form onSubmit={(e) => { e.preventDefault(); void toggle(custom.trim(), true) }} className="flex gap-1">
          <input value={custom} onChange={(e) => setCustom(e.target.value)} maxLength={24} placeholder="Outra tag" aria-label="Tag personalizada" className="field h-8 w-32 text-xs" />
          <button className="btn h-8 px-3 text-xs" disabled={busy || !custom.trim()}>Adicionar</button>
        </form>
      </div>
      {error && <p role="alert" className="text-xs text-bad">{error}</p>}
    </div>
  )
}

export function TagRanking({ rows, currency }: { rows: { tag: string; creatives: number; t: Agg }[]; currency: string }) {
  if (!rows.length) return null
  return (
    <section className="card overflow-x-auto p-4 md:p-5">
      <h2 className="font-semibold">Ranking por tag</h2>
      <p className="mb-3 text-sm text-muted">Soma dos criativos com cada tag no período e na oferta filtrada.</p>
      <table className="w-full min-w-[520px] text-sm tabular-nums">
        <thead className="text-xs text-muted"><tr className="border-b border-line"><th className="py-2 text-left font-normal">Tag</th><th className="px-3 text-right font-normal">Criativos</th><th className="px-3 text-right font-normal">Gasto</th><th className="px-3 text-right font-normal">Lucro</th><th className="px-3 text-right font-normal">ROAS</th><th className="px-3 text-right font-normal">Hook rate</th></tr></thead>
        <tbody>
          {rows.map(({ tag, creatives, t }) => {
            const profit = t.revenue - t.cost - t.spend
            return (
              <tr key={tag} className="border-b border-line/60">
                <td className="py-2 font-medium">{tag}</td><td className="px-3 text-right">{num(creatives)}</td><td className="px-3 text-right">{money(t.spend, currency)}</td>
                <td className={`px-3 text-right ${profit > 0 ? 'text-good' : profit < 0 ? 'text-bad' : ''}`}>{money(profit, currency)}</td>
                <td className="px-3 text-right">{t.spend ? `${ratio(t.revenue / t.spend)}x` : '—'}</td>
                <td className="px-3 text-right">{t.videoImpressions ? pct(t.video3s / t.videoImpressions) : '—'}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </section>
  )
}
