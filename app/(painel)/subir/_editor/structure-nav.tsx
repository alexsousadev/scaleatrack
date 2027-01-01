import Icon from '../../../components/ui/icons'
import { money } from '../../../components/ui/ui'
import { Group } from '../fields'
import { TreeRow, AddInto, Drop } from './parts'
import type { EditorCtx } from './use-editor'

export default function StructureNav({ e }: { e: EditorCtx }) {
  const { c, options, uploads, busy, openMenu, setOpenMenu, step, setShown, top, locked, currency, addFiles, addCarousel, duplicateCampaign, removeCampaign, removeAd, issues, go, plan, adsets, current, data } = e
  return (
  <nav aria-label="Estrutura da campanha" className="card min-w-0 space-y-4 p-3 lg:sticky lg:top-6">
<fieldset disabled={!!busy} className="min-w-0 space-y-4">
      <Group title={c.structure === 'single' ? '1-1-X · Anúncios do conjunto' : c.structure === 'adsets' ? 'Conjuntos (um por criativo)' : 'Campanhas (uma por criativo)'}
             hint={c.structure === 'single' ? 'Todos os anúncios ficam no mesmo conjunto desta campanha.' : 'Cada arquivo novo abre um conjunto. Para pôr mais de um criativo no mesmo conjunto, use "+ Criativo" na linha dele. Público e posicionamentos valem para todos.'}>
        {c.ads.length === 0 && (
          <div className="overflow-hidden rounded-lg border border-line text-sm">
            <TreeRow depth={0} icon="campaigns" name={c.name || 'Nova campanha'} active={step === 'campanha'} onClick={() => go('campanha')} strong />
            <TreeRow depth={1} icon="grid" name="Conjunto de anúncios" active={step === 'conjunto'} onClick={() => go('conjunto')} />
            <TreeRow depth={2} icon="creatives" name="Anúncio" active={step === 'anuncio'} onClick={() => go('anuncio')} />
          </div>
        )}
        {c.ads.length > 0 && (
          <div className="rounded-lg border border-line text-sm">
            {plan.map((p) => (
              <div key={p.key}>
                <TreeRow
                  depth={0}
                  icon="campaigns"
                  name={p.name}
                  active={step === 'campanha'}
                  onClick={() => { if (p.adsets[0]?.ads[0]) setShown(p.adsets[0].ads[0].ad.id); go('campanha') }}
                  meta={c.budgetLevel === 'campaign' ? `${money(c.budgetCents, currency)}/dia` : undefined}
                  strong
                  action={!locked ? (
                    <div data-campaign-menu className="relative shrink-0">
                      <button
                        type="button"
                        aria-label={`Ações da campanha ${p.name}`}
                        aria-haspopup="menu"
                        aria-expanded={openMenu === p.key}
                        onClick={() => setOpenMenu(openMenu === p.key ? null : p.key)}
                        className="grid h-7 w-7 place-items-center rounded-md text-muted hover:bg-panel-2 hover:text-fg"
                      >
                        <Icon name="more" className="h-4 w-4" />
                      </button>
                      {openMenu === p.key && (
                        <div role="menu" className="absolute right-0 top-full z-30 mt-1 w-48 rounded-lg border border-line bg-panel p-1 shadow-xl">
                          {c.structure !== 'adsets' && (
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => { setOpenMenu(null); duplicateCampaign(p.key) }}
                              className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm text-fg hover:bg-panel-2"
                            >
                              <Icon name="copy" className="h-4 w-4 text-muted" /> Duplicar campanha
                            </button>
                          )}
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => { setOpenMenu(null); removeCampaign(p.key) }}
                            className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm text-bad hover:bg-bad/10"
                          >
                            <Icon name="close" className="h-4 w-4" /> Apagar campanha
                          </button>
                        </div>
                      )}
                    </div>
                  ) : undefined}
                />
                {p.adsets.map((s) => {
                  const group = s.key.slice(2)
                  return (
                    <div key={s.key}>
                      <TreeRow depth={1} icon="grid" name={s.name} active={step === 'conjunto'} onClick={() => { if (s.ads[0]) setShown(s.ads[0].ad.id); go('conjunto') }} meta={c.budgetLevel === 'adset' ? `${money(c.budgetCents, currency)}/dia` : undefined}
                               action={c.structure !== 'single' && !locked && options ? <AddInto onFiles={(f) => addFiles(f, { group })} /> : undefined} />
                      {s.ads.map(({ key, name, ad }) => (
                        <TreeRow key={key} depth={2} active={step === 'anuncio' && current?.id === ad.id} onClick={() => { setShown(ad.id); go('anuncio') }} thumb={ad.thumb} icon={ad.kind === 'video' ? 'play' : 'creatives'} name={name}
                                 meta={ad.kind === 'video' ? 'Vídeo' : ad.kind === 'carousel' ? `Carrossel · ${ad.cards?.length}` : 'Imagem'}
                                 action={!locked ? <button type="button" onClick={() => removeAd(ad.id)} aria-label={`Remover ${name}`} className="grid h-7 w-7 place-items-center rounded-md text-muted hover:bg-panel-2 hover:text-bad"><Icon name="close" className="h-3.5 w-3.5" /></button> : undefined} />
                      ))}
                    </div>
                  )
                })}
              </div>
            ))}
          </div>
        )}
        {uploads.length > 0 && <p className="text-sm text-muted">Enviando {uploads.filter((u) => !u.error).length} arquivo(s)...</p>}
        <div className="grid gap-2">
          <Drop disabled={!options || locked} onFiles={(f) => addFiles(f)} title={c.ads.length ? (c.structure === 'single' ? 'Adicionar mais criativos' : c.structure === 'adsets' ? 'Novo conjunto (um por arquivo)' : 'Nova campanha (uma por arquivo)') : 'Adicione os criativos'} text="Pode escolher vários de uma vez. JPG, PNG, MP4 ou MOV" />
          <Drop disabled={!options || locked} onFiles={(f) => addCarousel(f)} title="Novo carrossel" text="2 a 10 arquivos viram um criativo só" />
        </div>
        {!options && <p className="text-xs text-muted">Escolha a conta de anúncio no nível da campanha para poder subir arquivos.</p>}
      </Group>
</fieldset>
<button type="button" onClick={() => go('revisao')} aria-current={step === 'revisao' ? 'step' : undefined} className={`btn w-full justify-center ${step === 'revisao' ? 'btn-primary' : ''}`}>
  {issues.length ? <><Icon name="alert" className="h-4 w-4 text-warn" /> Revisar ({issues.length} pendente{issues.length > 1 ? 's' : ''})</> : <><Icon name="check" className="h-4 w-4" /> Revisar e publicar</>}
</button>
  </nav>
  )
}
