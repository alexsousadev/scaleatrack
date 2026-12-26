import Icon from '../../../components/ui/icons'
import { Field, Switch } from '../../../components/ui/ui'
import { COUNTRIES, Choice, Group, LATAM, LOCALES, TagPicker, Toggle } from '../fields'
import { EVENTS, PLACEMENTS } from '@/lib/launch/launch'
import { PixelKit, LevelTitle, ages } from './parts'
import type { EditorCtx } from './use-editor'

export default function StepConjunto({ e }: { e: EditorCtx }) {
  const { c, id, options, setDialog, locked, set, toggle, starts, plan, adsets, groups, short } = e
  return (
    <>
      <LevelTitle icon="grid" kind="Conjunto de anúncios" text={adsets > 1 ? `${adsets} conjuntos, mesma configuração` : (plan[0]?.adsets[0]?.name || 'Conjunto')} />
      {adsets > 1 && <p className="-mt-5 text-sm text-muted">O que você muda aqui vale para todos os conjuntos desta campanha.</p>}
      <Group title="O que a Meta mede">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <label htmlFor="launch-pixel" className="block text-xs text-muted">Pixel</label>
            <div className="flex gap-2">
              <select id="launch-pixel" value={c.pixelId} disabled={!options} onChange={(e) => set({ pixelId: e.target.value })} className="field w-full min-w-0">
                <option value="">{options ? 'Escolha o pixel' : 'Carregando...'}</option>
                {c.pixelId && !options?.pixels.some((p) => p.id === c.pixelId) && <option value={c.pixelId}>Pixel {c.pixelId}</option>}
                {options?.pixels.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.id.slice(-4)})</option>)}
              </select>
              <button type="button" disabled={!options} onClick={() => setDialog('pixel')} className="btn"><Icon name="plus" /> Criar</button>
            </div>
            {/^\d+$/.test(c.pixelId) && <PixelKit id={c.pixelId} />}
          </div>
          <Field label="Otimizar para">
            <select value={c.event} onChange={(e) => set({ event: e.target.value })} className="field w-full">
              {!EVENTS.some(([k]) => k === c.event) && <option value={c.event}>{c.event}</option>}
              {EVENTS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </select>
          </Field>
        </div>
      </Group>
      <Field label="Início da veiculação" hint="Horário da operação. Sem horário, começa quando a campanha for ativada.">
        <select value={c.startAt} onChange={(e) => set({ startAt: e.target.value })} className="field w-full sm:w-64">
          <option value="">Assim que ativar</option>
          {c.startAt && !starts.some(([v]) => v === c.startAt) && <option value={c.startAt}>{new Date(c.startAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</option>}
          {starts.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
        </select>
      </Field>
      <Group title="Onde">
        <Choice label="Entregar em" value={c.worldwide} onChange={(worldwide) => set({ worldwide })} options={[[true, 'Mundo inteiro'], [false, 'Escolher países']]} />
        {!c.worldwide && (
          <>
            <TagPicker label="Países" placeholder="Digite o nome do país" value={c.countries} options={COUNTRIES} onChange={(countries) => set({ countries })} />
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => set({ countries: ['BR'], locales: [] })} className="btn">Só Brasil</button>
              <button type="button" onClick={() => set({ countries: LATAM, locales: [7, 23] })} className="btn">América Latina em espanhol</button>
            </div>
          </>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <TagPicker label="Excluir países" placeholder="Digite o nome do país" value={c.excluded} options={COUNTRIES} onChange={(excluded) => set({ excluded })} />
          <TagPicker label="Idiomas" placeholder="Digite o idioma" hint="Vazio alcança todos os idiomas." value={c.locales} options={LOCALES} onChange={(locales) => set({ locales })} />
        </div>
      </Group>
      <Group title="Quem">
        <div className="flex flex-wrap gap-4">
          <Field label="Idade mínima"><select value={c.ageMin} onChange={(e) => set({ ageMin: Number(e.target.value) })} className="field">{ages(18).map((n) => <option key={n}>{n}</option>)}</select></Field>
          <Field label="Idade máxima"><select value={c.ageMax} onChange={(e) => set({ ageMax: Number(e.target.value) })} className="field">{ages(18).map((n) => <option key={n} value={n}>{n === 65 ? '65+' : n}</option>)}</select></Field>
          <Choice label="Gênero" value={c.gender} onChange={(gender) => set({ gender })} options={[[0, 'Todos'], [2, 'Mulheres'], [1, 'Homens']]} />
        </div>
        <div className="flex items-start gap-4">
          <div className="min-w-0 flex-1"><p className="text-sm font-medium">Público Advantage+</p><p className="text-sm text-muted">{c.advantage ? 'A Meta usa idade e gênero como sugestão e pode entregar para outras pessoas.' : 'Idade e gênero viram limite: ninguém fora deles vê o anúncio.'}</p></div>
          <Switch checked={c.advantage} onChange={(advantage) => { if (!locked) set({ advantage }) }} label="Público Advantage+" />
        </div>
      </Group>
      <Group title="Posicionamentos">
        {groups.map(([key, label]) => (
          <div key={key} className="flex flex-col gap-2 sm:flex-row sm:items-start">
            <span className="w-28 shrink-0 text-sm text-muted sm:pt-2">{label}</span>
            <div className="flex flex-wrap gap-2">{PLACEMENTS.filter(([k]) => k.startsWith(`${key}:`)).map(([k, text]) => <Toggle key={k} on={c.placements.includes(k)} onChange={(on) => set({ placements: toggle(c.placements, k, on) })}>{short(text)}</Toggle>)}</div>
          </div>
        ))}
        <Choice label="Aparelhos" value={c.mobileOnly} onChange={(mobileOnly) => set({ mobileOnly })} options={[[true, 'Só celular'], [false, 'Celular e computador']]} />
      </Group>
    </>
  )
}
