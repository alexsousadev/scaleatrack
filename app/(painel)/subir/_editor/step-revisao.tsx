import Icon from '../../../components/ui/icons'
import { money } from '../../../components/ui/ui'
import { COUNTRIES, LOCALES } from '../fields'
import type { StepId } from '@/lib/launch/launch'
import { Node, list, Title, plural } from './parts'
import type { EditorCtx } from './use-editor'

export default function StepRevisao({ e }: { e: EditorCtx }) {
  const { c, status, result, options, busy, setDialog, locked, currency, run, send, issues, go, plan, adsets, budgetCount, total, created, canSend, extrasOn, page, headlineSummary, messageSummary, short, data } = e
  return (
    <>
      <Title text={locked ? 'O que foi enviado' : 'Confira antes de enviar'} />
      <dl className="divide-y divide-line border-y border-line text-sm">
        {([
          ['campanha', 'Campanha', [data.accounts.find((a) => a.id === c.accountId)?.name, `${plural(plan.length, 'campanha', 'campanhas')}, ${plural(adsets, 'conjunto', 'conjuntos')}, ${plural(c.ads.length, 'anúncio', 'anúncios')}`, `${c.budgetLevel === 'campaign' ? 'CBO' : 'ABO'} de ${money(c.budgetCents, currency)}`, c.bid === 'cap' ? `custo máximo de ${money(c.costCapCents, currency)}` : 'maior volume']],
          ['conjunto', 'Conjunto', [options?.pixels.find((p) => p.id === c.pixelId)?.name && `pixel ${options.pixels.find((p) => p.id === c.pixelId)!.name}`, c.startAt && `início em ${new Date(c.startAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}`, c.worldwide ? 'Mundo inteiro' : list(c.countries, COUNTRIES), c.excluded.length > 0 && `menos ${list(c.excluded, COUNTRIES)}`, c.locales.length > 0 && list(c.locales, LOCALES), `${c.ageMin} a ${c.ageMax === 65 ? '65+' : c.ageMax} anos`, c.gender ? (c.gender === 2 ? 'mulheres' : 'homens') : '', c.advantage && 'Advantage+', c.mobileOnly && 'só celular']],
          ['anuncio', 'Anúncio', [page?.name, c.link, messageSummary, headlineSummary, extrasOn ? `${extrasOn} extras da Meta ligados` : 'extras da Meta desligados']],
        ] as [StepId, string, (string | false | undefined)[]][]).map(([id2, label, parts]) => (
          <div key={id2} className="flex items-start gap-3 py-3">
            <dt className="w-20 shrink-0 text-muted">{label}</dt>
            <dd className="min-w-0 flex-1 break-words">{parts.filter(Boolean).join(', ')}
              {issues.filter((i) => i.step === id2).map((i) => <span key={i.text} className="mt-1 block text-warn">{i.text}</span>)}
            </dd>
            {!locked && <button type="button" onClick={() => go(id2)} className="shrink-0 text-brand hover:underline">Editar<span className="sr-only"> {label}</span></button>}
          </div>
        ))}
      </dl>
      {c.ads.length > 0 && (
        <ul className="max-h-72 space-y-2 overflow-y-auto text-sm" aria-label="Estrutura">
          {plan.map((p) => (
            <li key={p.key}>
              <Node name={p.name} done={!!result?.ids?.[p.key]} />
              <ul className="mt-1 space-y-1 pl-4">
                {p.adsets.map((s) => (
                  <li key={s.key}><Node name={s.name} done={!!result?.ids?.[s.key]} muted />
                    <ul className="mt-1 space-y-1 pl-4">{s.ads.map((a) => <li key={a.key}><Node name={a.name} done={!!result?.ids?.[a.key]} muted /></li>)}</ul>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
      <div>
        <p className="text-sm text-muted">Gasto por dia quando ativa</p>
        <p className="text-2xl font-semibold tabular-nums">{total}</p>
        {budgetCount > 1 && <p className="text-sm text-muted">{budgetCount} x {money(c.budgetCents, currency)}</p>}
      </div>
      {result?.warnings?.map((w) => <p key={w} className="text-sm text-warn">{w}</p>)}
      {status === 'done' ? (
        <a href={`https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=${c.accountId}`} target="_blank" rel="noreferrer" className="btn">Abrir no Gerenciador de Anúncios</a>
      ) : locked ? (
        <div className="space-y-3">
          <p className="text-sm text-muted">O envio parou no meio, com {plural(created, 'item criado', 'itens criados')}. A campanha está pausada. Continuar cria só o que falta.</p>
          <button type="button" onClick={() => setDialog('publish')} disabled={!!busy} className="btn btn-primary">{busy ? 'Enviando...' : 'Continuar envio'}</button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setDialog('publish')} disabled={!canSend} className="btn btn-primary"><Icon name="launch" /> {busy === 'send' ? 'Enviando...' : 'Publicar na Meta'}</button>
          <button type="button" onClick={() => run('send', () => send(false, false))} disabled={!canSend} className="btn" title="Cria campanha, conjuntos e anúncios pausados. Não gasta nada.">{busy === 'send' ? 'Criando...' : 'Criar na Meta como rascunho (pausada)'}</button>
          <button type="button" onClick={() => run('check', () => send(false, true))} disabled={!canSend} className="btn">{busy === 'check' ? 'Conferindo...' : 'Conferir sem criar'}</button>
          <button type="button" onClick={() => setDialog('template')} disabled={!!busy} className="btn">Salvar como modelo</button>
        </div>
      )}
    </>
  )
}
