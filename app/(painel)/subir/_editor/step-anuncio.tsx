import Icon from '../../../components/ui/icons'
import { Field } from '../../../components/ui/ui'
import { Group, Toggle } from '../fields'
import PagePicker from '../page-picker'
import { CTAS, EXTRAS, adHeadline, adMessage } from '@/lib/launch/launch'
import { LevelTitle, Drop } from './parts'
import type { EditorCtx } from './use-editor'

export default function StepAnuncio({ e }: { e: EditorCtx }) {
  const { c, options, refreshingOptions, uploads, setUploads, setShown, copiedAll, top, locked, set, toggle, refreshOptions, savePersonalPage, removePersonalPage, editAd, applyCopyToAll, addFiles, addCarousel, removeAd, editCard, current, activeGroup, activeLead, visibleAds, extrasOn, data } = e
  return (
    <>
      <LevelTitle icon="creatives" kind="Anúncio" text={current ? `${c.name.trim() || 'Campanha'}-${current.name}` : 'Anúncios'} />
      <Group title="Quem anuncia">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <span className="block text-xs text-muted">Página do Facebook</span>
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <PagePicker
                  value={c.pageId}
                  pages={options?.pages ?? []}
                  disabled={!options || locked}
                  loading={!options && !!c.accountId}
                  onChange={(pageId, instagramId) => set({ pageId, instagramId })}
                  onSavePage={savePersonalPage}
                  onRemoveSavedPage={removePersonalPage}
                />
              </div>
              <button
                type="button"
                onClick={() => void refreshOptions()}
                disabled={!c.accountId || refreshingOptions || locked}
                title="Recarregar páginas e pixels da Meta"
                aria-label="Atualizar lista de páginas"
                className="btn shrink-0 px-2.5"
              >
                <Icon name="refresh" className={`h-4 w-4 ${refreshingOptions ? 'animate-spin' : ''}`} />
              </button>
            </div>
            {/^\d+$/.test(c.pageId) && (
              <div className="flex items-center gap-2 text-xs text-muted">
                <a href={`https://www.facebook.com/${c.pageId}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-brand hover:underline">
                  <Icon name="external" className="h-3.5 w-3.5" /> Abrir no Facebook
                </a>
                <span className="font-mono tabular-nums">ID {c.pageId}</span>
              </div>
            )}
            {options?.pageDiagnostics &&
              options.pageDiagnostics.personalCount === 0 &&
              (options.pageDiagnostics.isSystemUser ||
                options.pageDiagnostics.missingPermissions.includes('pages_show_list') ||
                options.pageDiagnostics.errors.length > 0) && (
                <p className="rounded-md border border-line bg-ink/40 px-3 py-2 text-xs text-muted">
                  {options.pageDiagnostics.isSystemUser
                    ? 'Páginas pessoais não vêm automaticamente porque este token é de Usuário do Sistema (BM). Você pode salvar qualquer página pessoal pelo ID no seletor acima ou conectar um token de usuário com pages_show_list em Integrações.'
                    : options.pageDiagnostics.missingPermissions.includes('pages_show_list')
                      ? 'Páginas pessoais não apareceram porque o token da Meta está sem a permissão pages_show_list. Gere um novo token marcando pages_show_list e pages_read_engagement em Integrações, ou salve a página pessoal pelo ID no seletor acima.'
                      : 'A Meta não retornou páginas pessoais para este token. Você pode salvar qualquer página pessoal pelo ID no seletor acima.'}
                </p>
              )}
          </div>
          <Field label="ID do Instagram" hint={c.instagramId ? undefined : 'Sem ele, o anúncio aparece no Instagram com o nome da página.'}>
            <input inputMode="numeric" value={c.instagramId} onChange={(e) => set({ instagramId: e.target.value.replace(/\D/g, '') })} placeholder="Opcional" className="field w-full" />
          </Field>
        </div>
      </Group>
      <Group title="Arquivos" hint={activeLead ? `Os arquivos enviados aqui entram no mesmo conjunto (${c.name.trim() ? `${c.name.trim()}-${activeLead.name}` : activeLead.name}), montando 1-1-X. Para criar outra campanha, use ⋮ ou "Nova campanha" na barra lateral.` : 'Os arquivos enviados aqui ficam juntos no mesmo conjunto (1-1-X). Tudo sobe na hora para a biblioteca de mídia da conta, sem criar anúncio.'}>
        <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
          <Drop disabled={!options || locked} onFiles={(f) => addFiles(f, { group: activeGroup, sameGroup: true })} title={activeLead ? `Arraste imagens e vídeos para ${activeLead.name}` : 'Arraste imagens e vídeos ou clique para escolher'} />
          <Drop disabled={!options || locked} onFiles={(f) => addCarousel(f, activeGroup)} title="Novo carrossel neste conjunto" text="De 2 a 10 arquivos, na ordem dos cartões" />
        </div>
        {uploads.length > 0 && (
          <ul className="space-y-2">
            {uploads.map((u) => (
              <li key={u.id} className="flex items-center gap-3 text-sm">
                <span className="min-w-0 flex-1"><span className="block truncate">{u.name}</span>{u.error ? <span className="text-bad">{u.error}</span> : <progress value={u.progress || undefined} aria-label={`Enviando ${u.name}`} className="h-1.5 w-full accent-brand" />}</span>
                {u.error && <button type="button" onClick={() => setUploads((x) => x.filter((y) => y.id !== u.id))} aria-label={`Dispensar ${u.name}`} className="btn px-2"><Icon name="close" /></button>}
              </li>
            ))}
          </ul>
        )}
        {visibleAds.length > 0 && (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
            {visibleAds.map((a) => {
              const on = current?.id === a.id
              return (
                <li key={a.id} className={`overflow-hidden rounded-lg border transition-colors ${on ? 'border-brand' : 'border-line'}`}>
                  <div className="relative">
                    <button type="button" onClick={() => setShown(a.id)} aria-pressed={on} aria-label={`Ver e editar ${a.name}`} className="block aspect-[4/5] w-full bg-panel-2 text-muted">
                      {a.thumb ? <img src={a.thumb} alt="" className="h-full w-full object-cover" /> : <span className="grid h-full place-items-center"><Icon name={a.kind === 'video' ? 'play' : 'creatives'} className="h-7 w-7" /></span>}
                    </button>
                    {a.kind === 'video' && <span className="tag pointer-events-none absolute bottom-1.5 left-1.5 bg-black/70 text-white"><Icon name="play" className="h-3 w-3" /> Vídeo</span>}
                    {a.kind === 'carousel' && <span className="tag pointer-events-none absolute bottom-1.5 left-1.5 bg-black/70 text-white">Carrossel · {a.cards?.length}</span>}
                    <button type="button" onClick={() => removeAd(a.id)} aria-label={`Remover ${a.name}`} className="absolute right-1.5 top-1.5 grid h-10 w-10 place-items-center rounded-md bg-black/70 md:h-8 md:w-8 text-white hover:text-bad"><Icon name="close" /></button>
                  </div>
                  <input aria-label="Nome do anúncio" value={a.name} maxLength={100} onFocus={() => setShown(a.id)} onChange={(e) => editAd(a.id, { name: e.target.value })} className="field w-full rounded-none border-0 bg-transparent" />
                </li>
              )
            })}
          </ul>
        )}
      </Group>
      <Field label="Link da página de vendas"><input type="url" value={c.link} onChange={(e) => set({ link: e.target.value.trim() })} placeholder="https://seusite.com/oferta" className="field w-full" /></Field>
      <Group title={current ? `Texto de ${current.name}` : 'Texto'} hint={current && c.ads.length > 1 ? 'Texto principal e título ficam separados por criativo. Troque de criativo abaixo ou na lista à esquerda.' : undefined}>
        {current && c.ads.length > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Escolher criativo para editar o texto">
              {c.ads.map((a) => {
                const hasText = !!adMessage(c, a).trim()
                return (
                  <button key={a.id} type="button" aria-pressed={a.id === current.id} onClick={() => setShown(a.id)} className="chip h-8 gap-1.5 px-2.5 text-xs">
                    <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${hasText ? 'bg-good' : 'bg-warn'}`} />
                    {a.name}
                  </button>
                )
              })}
            </div>
            {!locked && (
              <button type="button" onClick={applyCopyToAll} disabled={!adMessage(c, current).trim() && !adHeadline(c, current).trim()} className={`btn h-8 shrink-0 px-2.5 text-xs ${copiedAll ? 'border-good/50 text-good' : ''}`}>
                <Icon name={copiedAll ? 'check' : 'copy'} className="h-3.5 w-3.5" />
                {copiedAll ? 'Aplicado em todos' : 'Aplicar texto em todos'}
              </button>
            )}
          </div>
        )}
        <Field label={current && c.ads.length > 1 ? `Texto principal (${current.name})` : 'Texto principal'}>
          <textarea value={current ? adMessage(c, current) : c.message} onChange={(e) => (current ? editAd(current.id, { message: e.target.value }) : set({ message: e.target.value }))} rows={6} className="field h-auto w-full py-2 leading-relaxed" />
        </Field>
        <Field label={current && c.ads.length > 1 ? `Título (${current.name})` : 'Título'}>
          <input value={current ? adHeadline(c, current) : c.headline} onChange={(e) => (current ? editAd(current.id, { headline: e.target.value }) : set({ headline: e.target.value }))} className="field w-full" />
        </Field>
        {current?.kind === 'carousel' && (
          <div className="space-y-2">
            <p className="text-sm font-medium">Cartões de {current.name}</p>
            <ul className="space-y-2">
              {current.cards!.map((card, i) => (
                <li key={card.id} className="flex items-center gap-3">
                  <span className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-md bg-panel-2 text-muted">{card.thumb ? <img src={card.thumb} alt="" className="h-full w-full object-cover" /> : <Icon name={card.kind === 'video' ? 'play' : 'creatives'} />}</span>
                  <input aria-label={`Título do cartão ${i + 1}`} value={card.headline ?? ''} onChange={(e) => editCard(current.id, card.id, { headline: e.target.value })} placeholder={`Cartão ${i + 1}: vazio usa o título de ${current.name}`} className="field min-w-0 flex-1" />
                </li>
              ))}
            </ul>
          </div>
        )}
        {c.ads.length > 1 && <p className="text-xs text-muted">Botão, descrição e link de exibição valem para todos os anúncios.</p>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Botão"><select value={c.cta} onChange={(e) => set({ cta: e.target.value })} className="field w-full">{CTAS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select></Field>
          <Field label="Descrição (opcional)"><input value={c.description} onChange={(e) => set({ description: e.target.value })} className="field w-full" /></Field>
          <Field label="Link de exibição (opcional)"><input value={c.displayLink} onChange={(e) => set({ displayLink: e.target.value })} placeholder="seusite.com" className="field w-full" /></Field>
        </div>
      </Group>
      <details>
        <summary className="cursor-pointer text-sm"><span className="font-medium">Extras da Meta</span> <span className="text-muted">{extrasOn ? `${extrasOn} ligado${extrasOn > 1 ? 's' : ''}` : 'todos desligados'}</span></summary>
        <div className="mt-3 flex flex-wrap gap-2">
          {EXTRAS.map((e) => <Toggle key={e.key} on={c.extras.includes(e.key)} onChange={(on) => set({ extras: toggle(c.extras, e.key, on) })}>{e.label}</Toggle>)}
          <Toggle on={c.multiAdvertiser} onChange={(multiAdvertiser) => set({ multiAdvertiser })}>Aparecer junto de outros anunciantes</Toggle>
        </div>
      </details>
      <details>
        <summary className="cursor-pointer text-sm"><span className="font-medium">Parâmetros de URL (UTMs)</span> <span className="text-muted">{c.urlTags === data.urlTags ? 'padrão do painel' : c.urlTags ? 'personalizados' : 'vazios'}</span></summary>
        <div className="mt-3 space-y-3">
          <Field label="Ligam a venda ao anúncio"><textarea value={c.urlTags} onChange={(e) => set({ urlTags: e.target.value.trim() })} rows={3} spellCheck={false} className="field h-auto w-full break-all py-2 font-mono text-xs leading-relaxed" /></Field>
          {c.urlTags !== data.urlTags && <button type="button" onClick={() => set({ urlTags: data.urlTags })} className="btn">Usar as UTMs padrão do painel</button>}
        </div>
      </details>
    </>
  )
}
