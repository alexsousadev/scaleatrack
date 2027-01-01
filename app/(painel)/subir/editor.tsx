'use client'

import Icon from '../../components/ui/icons'
import AdPreview from './preview'
import type { LaunchData, Opened } from './page'
import { PRESETS, STEPS } from '@/lib/launch/launch'
import { plural } from './_editor/parts'
import { useEditor } from './_editor/use-editor'
import EditorDialogs from './_editor/editor-dialogs'
import StepAnuncio from './_editor/step-anuncio'
import StepCampanha from './_editor/step-campanha'
import StepConjunto from './_editor/step-conjunto'
import StepRevisao from './_editor/step-revisao'
import StructureNav from './_editor/structure-nav'

export default function Editor(props: { opened: Opened; data: LaunchData; reload: () => Promise<void>; onClose: () => void }) {
  const e = useEditor(props)
  const { c, id, options, busy, notice, setDialog, base, step, seen, shown, setShown, dirty, top, noticeRef, locked, save, saveDraft, at, go, fillFrom, uploading, plan, adsets, total, page, templates, missing, onClose } = e
  return (
    <div ref={top} className="scroll-mt-4 space-y-5">
      <div className="card p-3 md:px-5 md:py-4">
        <div className="flex flex-wrap items-center gap-3">
          <button onClick={() => { if (!dirty || confirm('Sair sem salvar as mudanças?')) onClose() }} className="btn">Voltar</button>
          <p className="mr-auto min-w-0 truncate font-medium">{c.name || 'Nova campanha'}</p>
          {!locked && (
            <>
              <select aria-label="Preencher com" value={base} disabled={!options || !!busy} onChange={(e) => fillFrom(e.target.value)} className="field w-full min-w-0 sm:w-60">
                <option value="">Preencher com...</option>
                <optgroup label="Modelos prontos">{PRESETS.map((p) => <option key={p.id} value={`preset:${p.id}`}>{p.name}</option>)}</optgroup>
                {templates.length > 0 && <optgroup label="Seus modelos">{templates.map((t) => <option key={t.id} value={`mine:${t.id}`}>{t.name}</option>)}</optgroup>}
                {!!options?.recent.length && <optgroup label="Campanhas recentes">{options.recent.map((r) => <option key={r.id} value={`recent:${r.id}`}>{r.name}</option>)}</optgroup>}
              </select>
              <button onClick={saveDraft} disabled={!!busy || uploading} className="btn">{busy === 'save' ? 'Salvando...' : 'Salvar rascunho'}</button>
              {id && <button type="button" onClick={() => setDialog('duplicate')} disabled={!!busy || uploading} className="btn"><Icon name="copy" /> Duplicar</button>}
            </>
          )}
        </div>
      </div>

      <div ref={noticeRef} aria-live="polite">
        {notice && (
          <div className={`rounded-lg border px-4 py-3 text-sm ${notice.tone === 'bad' ? 'border-bad/40 bg-bad/10' : notice.tone === 'good' ? 'border-good/40 bg-good/10' : 'border-line bg-panel'}`}>
            <p className="font-medium">{notice.text}</p>
            {notice.help && <p className="mt-1 text-muted">{notice.help}</p>}
          </div>
        )}
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[18rem_minmax(0,1fr)] 2xl:grid-cols-[18rem_minmax(0,1fr)_21rem]">
        <StructureNav e={e} />
        <div className="card min-w-0">
          <fieldset key={step} disabled={(locked || !!busy) && step !== 'revisao'} className="step-in min-w-0 space-y-8 p-4 md:p-6">
            {step === 'campanha' && <StepCampanha e={e} />}
            {step === 'conjunto' && <StepConjunto e={e} />}
            {step === 'anuncio' && <StepAnuncio e={e} />}
            {step === 'revisao' && <StepRevisao e={e} />}
          </fieldset>

          {step !== 'revisao' && (
            <div className="flex flex-wrap items-center gap-3 border-t border-line px-4 py-3 md:px-6">
              {at > 0 && <button type="button" onClick={() => go(STEPS[at - 1].id)} className="btn">Voltar</button>}
              <p className="min-w-0 flex-1 text-sm text-muted">{seen.has(step) && missing.length ? missing[0].text : ''}</p>
              <button type="button" onClick={() => go(STEPS[at + 1].id)} className="btn btn-primary">{at === STEPS.length - 2 ? 'Revisar' : `Ir para ${STEPS[at + 1].label.toLowerCase()}`}</button>
            </div>
          )}
        </div>

        <aside className="space-y-4 lg:col-span-2 2xl:col-span-1 2xl:sticky 2xl:top-6">
          <AdPreview c={c} pageName={page?.name ?? ''} selected={shown} onSelect={setShown} />
          {c.ads.length > 0 && <p className="px-1 text-sm text-muted">{plural(plan.length, 'campanha', 'campanhas')}, {plural(adsets, 'conjunto', 'conjuntos')}, {plural(c.ads.length, 'anúncio', 'anúncios')}. <span className="tabular-nums text-fg">{total}</span> por dia.</p>}
        </aside>
      </div>

      <EditorDialogs e={e} />
    </div>
  )
}
