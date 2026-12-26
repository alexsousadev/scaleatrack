'use client'

import { useEffect, useState } from 'react'
import Icon from '../../components/ui/icons'
import ShareModal from '../../components/features/share-modal'
import { Card, CardGroup, Field, Loading, money, usePanel } from '../../components/ui/ui'
import { toCsv } from '@/lib/csv'

const toCents = (v: string) => Math.round(Number(v.replace(/\./g, '').replace(',', '.')) * 100) || 0
const fromCents = (c: number) => (c ? (c / 100).toFixed(2).replace('.', ',') : '')

type Row = { label: string; cents: number; sign?: '-' | '+'; strong?: boolean; note?: string }

export default function ClosingPage() {
  const { dashboardId, currency, to } = usePanel()
  const [month, setMonth] = useState(to.slice(0, 7))
  const [data, setData] = useState<any>(null)
  const [error, setError] = useState('')
  const [sharing, setSharing] = useState(false)
  const [partners, setPartners] = useState<{ name: string; percent: string }[]>([])
  const [pro, setPro] = useState('')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState('')

  const load = () => {
    if (!dashboardId || !/^\d{4}-\d{2}$/.test(month)) return
    fetch(`/api/dre?dashboardId=${dashboardId}&month=${month}`).then(async (r) => {
      const j = await r.json()
      if (!r.ok) throw new Error(j.error)
      setData(j); setError('')
      setPartners(j.settings.partners.map((p: any) => ({ name: p.name, percent: String(p.percent).replace('.', ',') })))
      setPro(fromCents(j.settings.proLaboreCents))
    }).catch((e) => setError(e.message))
  }
  useEffect(load, [dashboardId, month])

  if (!data) return error ? <p role="alert" className="card p-4 text-sm text-bad">{error}</p> : <Loading />
  const d = data.dre
  const rows: Row[] = [
    { label: 'Faturamento bruto', cents: d.gross },
    { label: 'Taxas de gateway', cents: d.gatewayFees, sign: '-' },
    { label: 'Comissões e outros descontos', cents: d.otherDeductions, sign: '-', note: 'Afiliados, coprodução e diferenças entre bruto e líquido' },
    { label: 'Receita líquida', cents: d.net, strong: true },
    { label: 'Anúncios', cents: d.ads, sign: '-' },
    { label: 'Impostos', cents: d.tax, sign: '-' },
    { label: 'Custos de produto', cents: d.productCost, sign: '-' },
    { label: 'Despesas (rateio mensal)', cents: d.expenses, sign: '-' },
    { label: 'Lucro final', cents: d.profit, strong: true },
  ]
  const sum = partners.reduce((s, p) => s + (Number(p.percent.replace(',', '.')) || 0), 0)
  const split = data.split

  async function savePartners() {
    setSaving(true); setSaved(''); setError('')
    const res = await fetch(`/api/dre?dashboardId=${dashboardId}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ partners: partners.map((p) => ({ name: p.name, percent: Number(p.percent.replace(',', '.')) })), proLaboreCents: toCents(pro) }),
    }).catch(() => null)
    const j = await res?.json().catch(() => ({}))
    setSaving(false)
    if (!res?.ok) return setError(j?.error || 'Não foi possível salvar.')
    setSaved('Salvo.'); load()
  }

  function exportCsv() {
    const f = (c: number) => (c / 100).toFixed(2).replace('.', ',')
    const lines: unknown[][] = [['Fechamento', month], ['Linha', `Valor (${currency})`], ...rows.map((r) => [r.label, f(r.sign === '-' ? -r.cents : r.cents)]),
      ['Reembolsos e chargebacks (já fora do bruto)', f(d.refunds)], ['Vendas', d.sales]]
    if (split.shares.length) lines.push([], ['Pró-labore', f(split.proLaboreCents)], ['Distribuível', f(split.distributable)], ...split.shares.map((s: any) => [`${s.name} (${s.percent}%)`, f(s.cents)]))
    const url = URL.createObjectURL(new Blob(['﻿' + toCsv(lines)], { type: 'text/csv;charset=utf-8' }))
    const a = Object.assign(document.createElement('a'), { href: url, download: `fechamento-${month}.csv` })
    a.click(); URL.revokeObjectURL(url)
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Mês"><input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} className="field" /></Field>
        <div className="ml-auto flex gap-2">
          <button onClick={exportCsv} className="btn"><Icon name="download" /> Exportar CSV</button>
          <button onClick={() => setSharing(true)} className="btn"><Icon name="external" /> Compartilhar</button>
        </div>
      </div>
      {error && <p role="alert" className="text-sm text-bad">{error}</p>}

      <CardGroup className="grid-cols-2 xl:grid-cols-4">
        <Card label="Receita líquida" value={money(d.net, currency)} />
        <Card label="Anúncios" value={money(d.ads, currency)} />
        <Card label="Lucro final" value={money(d.profit, currency)} tone={d.profit >= 0 ? 'good' : 'bad'} />
        <Card label="Vendas" value={String(d.sales)} hint={`Reembolsos e chargebacks: ${money(d.refunds, currency)}`} />
      </CardGroup>

      <section className="card divide-y divide-line">
        {rows.map((r) => (
          <div key={r.label} className={`flex items-center justify-between gap-4 px-4 py-3 text-sm ${r.strong ? 'font-semibold' : ''}`} title={r.note}>
            <span className={r.strong ? '' : 'text-muted'}>{r.label}</span>
            <span className={`tabular-nums ${r.label === 'Lucro final' ? (r.cents >= 0 ? 'text-good' : 'text-bad') : ''}`}>{r.sign === '-' && r.cents ? '− ' : ''}{money(r.cents, currency)}</span>
          </div>
        ))}
        <p className="px-4 py-3 text-xs text-muted">Reembolsos e chargebacks do mês ({money(d.refunds, currency)}) já ficam fora do bruto: só vendas pagas entram.</p>
      </section>

      <section className="card space-y-4 p-4 md:p-5">
        <div>
          <h2 className="font-semibold">Sócios e pró-labore</h2>
          <p className="text-sm text-muted">Dividimos o lucro final, depois do pró-labore. Os percentuais precisam somar 100%.</p>
        </div>
        {partners.map((p, i) => (
          <div key={i} className="flex flex-wrap items-end gap-2">
            <Field label="Nome"><input value={p.name} maxLength={60} onChange={(e) => setPartners(partners.map((x, k) => (k === i ? { ...x, name: e.target.value } : x)))} className="field" /></Field>
            <Field label="%"><input inputMode="decimal" value={p.percent} onChange={(e) => setPartners(partners.map((x, k) => (k === i ? { ...x, percent: e.target.value } : x)))} className="field w-24" /></Field>
            <button onClick={() => setPartners(partners.filter((_, k) => k !== i))} className="btn btn-danger" aria-label="Remover sócio"><Icon name="close" /></button>
          </div>
        ))}
        <div className="flex flex-wrap items-end gap-2">
          <button onClick={() => setPartners([...partners, { name: '', percent: '' }])} disabled={partners.length >= 10} className="btn"><Icon name="plus" /> Sócio</button>
          <Field label={`Pró-labore mensal (${currency}, opcional)`}><input inputMode="decimal" value={pro} onChange={(e) => setPro(e.target.value)} className="field w-44" placeholder="0,00" /></Field>
          <span className={`text-sm ${partners.length && Math.abs(sum - 100) > 0.001 ? 'text-bad' : 'text-muted'}`}>Soma: {String(Math.round(sum * 100) / 100).replace('.', ',')}%</span>
          <button onClick={savePartners} disabled={saving} className="btn btn-primary ml-auto">Salvar</button>
          {saved && <span className="text-sm text-good">{saved}</span>}
        </div>

        {split.shares.length > 0 && (
          <div className="divide-y divide-line border-t border-line text-sm">
            {split.proLaboreCents > 0 && <div className="flex justify-between py-2"><span className="text-muted">Pró-labore</span><span className="tabular-nums">{money(split.proLaboreCents, currency)}</span></div>}
            <div className="flex justify-between py-2"><span className="text-muted">Distribuível</span><span className="tabular-nums">{money(split.distributable, currency)}</span></div>
            {split.shares.map((s: any) => <div key={s.name} className="flex justify-between py-2"><span>{s.name} ({String(s.percent).replace('.', ',')}%)</span><span className="tabular-nums font-medium">{money(s.cents, currency)}</span></div>)}
          </div>
        )}
      </section>

      {sharing && <ShareModal kind="dre" month={month} onClose={() => setSharing(false)} />}
    </div>
  )
}
