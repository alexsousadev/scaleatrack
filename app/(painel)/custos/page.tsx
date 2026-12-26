'use client'

import { useEffect, useState } from 'react'
import { errMessage } from '@/lib/errors'
import Icon from '../../components/ui/icons'
import { Card, CardGroup, Empty, Field, Loading, Modal, Table, money, usePanel, useQuery } from '../../components/ui/ui'

const CATEGORIES: [string, string][] = [['ferramentas', 'Ferramentas'], ['proxy', 'Proxy / contingência'], ['dominio', 'Domínio'], ['equipe', 'Equipe'], ['iof', 'IOF'], ['outros', 'Outros']]
const KINDS: [string, string][] = [['monthly', 'Mensal (rateio diário)'], ['one_time', 'Avulsa (uma vez)'], ['fixed', 'Fixa por dia']]
const label = (list: [string, string][], v: string) => list.find(([id]) => id === v)?.[1] ?? v

const toCents = (v: string) => Math.round(Number(v.replace(/\./g, '').replace(',', '.')) * 100)
const fromCents = (c: number) => (c / 100).toFixed(2).replace('.', ',')
const day = (d: string | null) => (d ? d.split('-').reverse().join('/') : '—')

async function send(method: string, url: string, body: object) {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
  const j = await res?.json().catch(() => null)
  if (!res?.ok) throw new Error(j?.error || 'Não foi possível salvar. Tente novamente.')
  return j
}

export default function CostsPage() {
  const { dashboardId, currency } = usePanel()
  const query = useQuery()
  const [data, setData] = useState<any>(null)
  const [error, setError] = useState('')
  const [form, setForm] = useState<any>(null)

  const load = () => {
    if (!query) return
    fetch(`/api/expenses?${query}`).then(async (r) => {
      const j = await r.json()
      if (!r.ok) throw new Error(j.error)
      setData(j); setError('')
    }).catch((e) => setError(e.message))
  }
  useEffect(load, [query])

  if (!data) return error ? <p role="alert" className="card p-4 text-sm text-bad">{error}</p> : <Loading />
  const byCategory = CATEGORIES.map(([id, name]) => ({ name, total: data.expenses.filter((e: any) => e.category === id).reduce((s: number, e: any) => s + e.inPeriod, 0) })).filter((c) => c.total > 0)

  return (
    <div className="space-y-5">
      <CardGroup className="grid-cols-2 xl:grid-cols-4">
        <Card label="Despesas no período" value={money(data.total, currency)} hint="Já descontadas do lucro" tone="bad" />
        {byCategory.slice(0, 3).map((c) => <Card key={c.name} label={c.name} value={money(c.total, currency)} />)}
      </CardGroup>

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-semibold">Despesas</h2>
          <button onClick={() => setForm({ name: '', amount: '', kind: 'monthly', category: 'ferramentas', date: '', endDate: '' })} className="btn btn-primary"><Icon name="plus" /> Nova despesa</button>
        </div>
        {error && <p role="alert" className="text-sm text-bad">{error}</p>}
        <Table rows={data.expenses} empty="Nenhuma despesa cadastrada." columns={[
          { key: 'name', label: 'Nome' },
          { key: 'category', label: 'Categoria', render: (r: any) => label(CATEGORIES, r.category) },
          { key: 'kind', label: 'Tipo', render: (r: any) => label(KINDS, r.kind) },
          { key: 'date', label: 'Início / data', render: (r: any) => day(r.date) },
          { key: 'amountCents', label: 'Valor', align: 'right', render: (r: any) => money(r.amountCents, currency) },
          { key: 'inPeriod', label: 'No período', align: 'right', render: (r: any) => money(r.inPeriod, currency) },
          { key: 'actions', label: '', align: 'right', render: (r: any) => (
            <span className="inline-flex gap-1">
              <button aria-label="Editar" onClick={() => setForm({ id: r.id, name: r.name, amount: fromCents(r.amountCents), kind: r.kind, category: r.category, date: r.date ?? '', endDate: r.endDate ?? '' })} className="btn px-2.5"><Icon name="edit" /></button>
              <button aria-label="Excluir" onClick={() => send('DELETE', '/api/expenses', { dashboardId, id: r.id }).then(load).catch((e) => setError(e.message))} className="btn px-2.5"><Icon name="close" /></button>
            </span>
          ) },
        ]} />
      </section>

      <ProductCosts />
      {form && <ExpenseForm initial={form} onClose={() => setForm(null)} onSaved={() => { setForm(null); load() }} />}
    </div>
  )
}

function ExpenseForm({ initial, onClose, onSaved }: { initial: any; onClose: () => void; onSaved: () => void }) {
  const { dashboardId } = usePanel()
  const [f, setF] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (patch: object) => setF({ ...f, ...patch })

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setError('')
    try {
      await send(f.id ? 'PATCH' : 'POST', '/api/expenses', { dashboardId, id: f.id, name: f.name, amountCents: toCents(f.amount), kind: f.kind, category: f.category, date: f.date || null, endDate: f.endDate || null })
      onSaved()
    } catch (err) { setError(errMessage(err)); setBusy(false) }
  }

  return (
    <Modal title={f.id ? 'Editar despesa' : 'Nova despesa'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Nome"><input value={f.name} onChange={(e) => set({ name: e.target.value })} className="field w-full" placeholder="Ex.: Assinatura do espelhamento" required /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Categoria"><select value={f.category} onChange={(e) => set({ category: e.target.value })} className="field w-full">{CATEGORIES.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></Field>
          <Field label="Tipo"><select value={f.kind} onChange={(e) => set({ kind: e.target.value })} className="field w-full">{KINDS.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></Field>
          <Field label={f.kind === 'one_time' ? 'Valor' : f.kind === 'fixed' ? 'Valor por dia' : 'Valor por mês'}><input inputMode="decimal" value={f.amount} onChange={(e) => set({ amount: e.target.value })} className="field w-full" placeholder="0,00" required /></Field>
          <Field label={f.kind === 'one_time' ? 'Data' : 'Começa em'}><input type="date" value={f.date} onChange={(e) => set({ date: e.target.value })} className="field w-full" required={f.kind === 'one_time'} /></Field>
        </div>
        {f.kind !== 'one_time' && <Field label="Termina em (opcional)" hint="Vazio vale até você excluir."><input type="date" value={f.endDate} onChange={(e) => set({ endDate: e.target.value })} className="field w-full" /></Field>}
        {error && <p role="alert" className="text-sm text-bad">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn">Cancelar</button>
          <button disabled={busy} className="btn btn-primary">{busy ? 'Salvando...' : 'Salvar'}</button>
        </div>
      </form>
    </Modal>
  )
}

function ProductCosts() {
  const { dashboardId, currency } = usePanel()
  const [data, setData] = useState<{ costs: any[]; products: string[] } | null>(null)
  const [edit, setEdit] = useState<{ name: string; cost: string; tax: string; apply: boolean } | null>(null)
  const [error, setError] = useState('')
  const load = () => { if (dashboardId) fetch(`/api/integrations/costs?dashboardId=${dashboardId}`).then((r) => r.json()).then(setData).catch(() => setError('Não foi possível carregar os custos.')) }
  useEffect(load, [dashboardId])

  if (!data) return error ? <p role="alert" className="text-sm text-bad">{error}</p> : <Loading rows={2} />
  const rows = data.products.map((p) => { const c = data.costs.find((x) => x.product_name === p); return { id: p, name: p, cost: Number(c?.cost_cents || 0), tax: Number(c?.tax_percent || 0) } })

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!edit) return
    const cost = toCents(edit.cost || '0'), tax = Number(edit.tax.replace(',', '.') || 0)
    if (!Number.isFinite(cost) || cost < 0 || !Number.isFinite(tax) || tax < 0 || tax > 100) { setError('Confira o custo e o imposto (0 a 100%).'); return }
    try {
      await send('POST', '/api/integrations/costs', { dashboardId, productName: edit.name, costCents: cost, taxPercent: tax, applyToExisting: edit.apply })
      setEdit(null); setError(''); load()
    } catch (err) { setError(errMessage(err)) }
  }

  return (
    <section className="space-y-3">
      <div>
        <h2 className="font-semibold">Custo e imposto por produto</h2>
        <p className="text-sm text-muted">Descontados de cada venda aprovada no cálculo do lucro.</p>
      </div>
      {error && <p role="alert" className="text-sm text-bad">{error}</p>}
      {rows.length === 0 ? <Empty>Os produtos aparecem aqui depois da primeira venda.</Empty> : (
        <Table rows={rows} columns={[
          { key: 'name', label: 'Produto' },
          { key: 'cost', label: 'Custo por venda', align: 'right', render: (r: any) => money(r.cost, currency) },
          { key: 'tax', label: 'Imposto', align: 'right', render: (r: any) => `${r.tax}%` },
          { key: 'a', label: '', align: 'right', render: (r: any) => <button aria-label="Editar" onClick={() => setEdit({ name: r.name, cost: fromCents(r.cost), tax: String(r.tax).replace('.', ','), apply: true })} className="btn px-2.5"><Icon name="edit" /></button> },
        ]} />
      )}
      {edit && (
        <Modal title="Custo do produto" description={edit.name} onClose={() => setEdit(null)}>
          <form onSubmit={save} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Custo por venda"><input inputMode="decimal" value={edit.cost} onChange={(e) => setEdit({ ...edit, cost: e.target.value })} className="field w-full" /></Field>
              <Field label="Imposto (%)"><input inputMode="decimal" value={edit.tax} onChange={(e) => setEdit({ ...edit, tax: e.target.value })} className="field w-full" /></Field>
            </div>
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={edit.apply} onChange={(e) => setEdit({ ...edit, apply: e.target.checked })} /><span>Aplicar também às vendas já recebidas</span></label>
            <div className="flex justify-end gap-2"><button type="button" onClick={() => setEdit(null)} className="btn">Cancelar</button><button className="btn btn-primary">Salvar</button></div>
          </form>
        </Modal>
      )}
    </section>
  )
}
