import DuplicateDraftModal from '../duplicate-modal'
import { call } from './api'
import { plural } from './parts'
import { PixelDialog, PublishDialog, TemplateDialog } from './dialogs'
import type { EditorCtx } from './use-editor'

export default function EditorDialogs({ e }: { e: EditorCtx }) {
  const { dashboardId, c, setC, id, setId, setStatus, setResult, options, setOptions, setNotice, dialog, setDialog, setDirty, account, set, run, send, plan, adsets, total, created, data, reload, onClose } = e
  return (
  <>
    {dialog === 'publish' && (
      <PublishDialog summary={`${plural(plan.length, 'campanha', 'campanhas')}, ${plural(adsets, 'conjunto', 'conjuntos')} e ${plural(c.ads.length, 'anúncio', 'anúncios')} na conta ${data.accounts.find((a) => a.id === c.accountId)?.name ?? c.accountId}.`} total={total}
                     onClose={() => setDialog(null)} onConfirm={(activate) => { setDialog(null); void run('send', () => send(activate, false)) }} />
    )}
    {dialog === 'pixel' && options && (
      <PixelDialog business={options.business?.name ?? ''} account={data.accounts.find((a) => a.id === c.accountId)?.name ?? ''} suggestion={data.offers.find((o) => o.id === c.offerId)?.name ?? ''} onClose={() => setDialog(null)}
                   onCreate={async (name) => {
                     const p = await call('/api/launch/pixel', { dashboardId, accountId: c.accountId, name })
                     setOptions((o) => o && { ...o, pixels: [{ id: p.id, name: p.name }, ...o.pixels] })
                     set({ pixelId: p.id })
                     setDialog(null)
                     setNotice(p.warning ? { tone: 'bad', text: p.warning } : { tone: 'good', text: `Pixel "${p.name}" criado e escolhido nesta campanha. ID: ${p.id}`, help: 'O ID aparece embaixo do campo Pixel, com botão de copiar. O token da API de Conversões só sai pelo Gerenciador de Eventos: use o link "Gerar token" ali e cadastre ID e token em Ofertas.' })
                   }} />
    )}
    {dialog === 'template' && <TemplateDialog onClose={() => setDialog(null)} onSave={async (name) => { await call('/api/launch', { dashboardId, template: true, name, config: c }); await reload(); setDialog(null); setNotice({ tone: 'good', text: `Modelo "${name}" salvo. Ele aparece no começo desta tela.` }) }} />}
    {dialog === 'duplicate' && id && (
      <DuplicateDraftModal
        dashboardId={dashboardId}
        source={{ id, name: c.name || 'Sem nome' }}
        existingNames={data.launches.filter((l) => l.status !== 'template').map((l) => l.name)}
        onClose={() => setDialog(null)}
        onCreated={async (created, openFirst) => {
          if (openFirst && created[0]) {
            const full = await fetch(`/api/launch?${new URLSearchParams({ dashboardId, id: created[0].id })}`).then((r) => (r.ok ? r.json() : null)).catch(() => null)
            if (full) {
              setId(full.id)
              setStatus('draft')
              setResult(undefined)
              setC(full.config)
              setDirty(false)
              setNotice({ tone: 'good', text: `Cópia “${full.name}” criada e aberta para edição.` })
            }
          } else {
            setNotice({ tone: 'good', text: `${created.length} ${created.length === 1 ? 'rascunho criado' : 'rascunhos criados'} na lista. Você pode publicar em lote na tela anterior.` })
          }
          await reload()
        }}
      />
    )}
  </>
  )
}
