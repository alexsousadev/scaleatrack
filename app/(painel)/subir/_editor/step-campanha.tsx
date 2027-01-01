import { Field, money } from '../../../components/ui/ui'
import { Choice, Group, Tree } from '../fields'
import { LevelTitle, Money } from './parts'
import type { EditorCtx } from './use-editor'

export default function StepCampanha({ e }: { e: EditorCtx }) {
  const { c, options, base, quick, setQuick, set, currency, changeAccount, changeOffer, adsets, data } = e
  return (
    <>
      <LevelTitle icon="campaigns" kind="Campanha" text={c.name || 'Nova campanha'} />
      <Field label="Nome da campanha" hint={`Os anúncios saem como ${c.name || '16-DEZ-CM'}-CT1, ${c.name || '16-DEZ-CM'}-CT2.`}>
        <input value={c.name} onChange={(e) => set({ name: e.target.value })} maxLength={120} placeholder="Ex: 16-DEZ-CM" className="field w-full" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Conta de anúncio">
          <select value={c.accountId} onChange={(e) => changeAccount(e.target.value)} className="field w-full">
            {!data.accounts.some((a) => a.id === c.accountId) && <option value={c.accountId}>Escolha a conta</option>}
            {data.accounts.map((a) => <option key={a.id} value={a.id} disabled={!a.usable}>{a.name} ({a.currency}){a.usable ? '' : ', bloqueada'}</option>)}
          </select>
        </Field>
        <Field label="Oferta (opcional)" hint="O gasto da campanha entra nesta oferta.">
          <select value={c.offerId} onChange={(e) => changeOffer(e.target.value)} className="field w-full">
            <option value="">Sem oferta</option>
            {data.offers.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        </Field>
      </div>
      <Group title="Estrutura">
      <div role="radiogroup" aria-label="Como dividir os criativos" className="grid gap-3 sm:grid-cols-3">
        {([['campaigns', '1-1-1 por criativo', 'Uma campanha por criativo, cada um com orçamento próprio'], ['adsets', '1-X-1 · Um conjunto por criativo', 'Vários conjuntos na mesma campanha'], ['single', '1-1-X · Vários anúncios juntos', '1 campanha, 1 conjunto e vários anúncios']] as const).map(([v, title, text]) => {
          const on = c.structure === v
          return (
            <label key={v} className={`flex cursor-pointer items-center gap-3 rounded-lg border p-4 transition-colors focus-within:border-brand sm:flex-col sm:text-center ${on ? 'border-brand bg-brand/10' : 'border-line hover:border-muted'}`}>
              <input type="radio" name="structure" className="sr-only" checked={on} onChange={() => set({ structure: v })} />
              <Tree shape={v} active={on} />
              <span><span className="block text-sm font-medium">{title}</span><span className="mt-0.5 block text-xs text-muted">{text}</span></span>
            </label>
          )
        })}
      </div>
      </Group>
      <Group title="Orçamento">
        <Choice label="Onde fica" value={c.budgetLevel} onChange={(budgetLevel) => set({ budgetLevel })} options={[['campaign', 'Na campanha (CBO)'], ['adset', 'No conjunto (ABO)']]} />
        {c.budgetLevel === 'adset' && <p className="text-xs text-muted">{c.structure === 'single' ? 'ABO em 1-1-X: o orçamento fica no único conjunto, dividido entre todos os anúncios dele.' : 'ABO: cada criativo vai para o próprio conjunto, com o orçamento abaixo em cada um.'}</p>}
        <div className="flex flex-wrap items-end gap-3">
          <Money key={`b${c.accountId}${base}${quick}`} label={`Por dia, em cada ${c.budgetLevel === 'campaign' ? 'campanha' : 'conjunto'} (${currency})`} cents={c.budgetCents} onChange={(budgetCents) => set({ budgetCents })} />
          <div className="flex flex-wrap gap-1.5">
            {(currency === 'BRL' ? [1500, 2000, 3000, 5000] : [280, 400, 560, 1000]).map((v) => <button key={v} type="button" aria-pressed={c.budgetCents === v} onClick={() => { set({ budgetCents: v }); setQuick(quick + 1) }} className={`btn tabular-nums ${c.budgetCents === v ? 'border-brand bg-brand/15' : ''}`}>{money(v, currency)}</button>)}
          </div>
        </div>
        {!!options?.minBudget && <p className="text-xs text-muted">Mínimo da conta: {money(options.minBudget, currency)}</p>}
        <Choice label="Estratégia de lance" value={c.bid} onChange={(bid) => set({ bid })} options={[['volume', 'Maior volume'], ['cap', 'Custo máximo']]} />
        {c.bid === 'cap' && <Money key={`c${c.accountId}${base}`} label={`Custo máximo por resultado (${currency})`} hint="A Meta tenta manter a média abaixo deste valor. Baixo demais, a campanha não entrega." cents={c.costCapCents} onChange={(costCapCents) => set({ costCapCents })} />}
      </Group>
      {options?.warnings.map((w) => <p key={w} className="text-sm text-warn">{w}</p>)}
    </>
  )
}
