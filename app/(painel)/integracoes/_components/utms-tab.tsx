import { Panel, CopyButton } from './shared'

export const URL_TEMPLATE =
  'utm_source=FB&utm_campaign={{campaign.name}}|{{campaign.id}}&utm_medium={{adset.name}}|{{adset.id}}&utm_content={{ad.name}}|{{ad.id}}&utm_term={{placement}}&src={{site_source_name}}'

export function UtmsTab() {
  const rows = [
    ['utm_source', 'FB', 'Identifica que o tráfego vem do Facebook'],
    ['utm_campaign', '{{campaign.name}}|{{campaign.id}}', 'Nome e ID da campanha'],
    ['utm_medium', '{{adset.name}}|{{adset.id}}', 'Nome e ID do conjunto de anúncios'],
    ['utm_content', '{{ad.name}}|{{ad.id}}', 'Nome e ID do anúncio'],
    ['utm_term', '{{placement}}', 'Posicionamento'],
  ]
  return (
    <Panel title="UTMs para Facebook Ads">
      <div className="space-y-7 px-4 py-4 md:px-5">
        <div><h3 className="font-semibold">O que são UTMs?</h3><p className="mt-3 text-sm text-muted">UTMs são parâmetros adicionados à URL do anúncio que permitem identificar exatamente de qual campanha, conjunto e anúncio veio cada clique e venda.</p></div>
        <div><h3 className="font-semibold">Como configurar</h3><ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-muted"><li>No Gerenciador de Anúncios, edite ou crie um anúncio</li><li>Role até a seção Rastreamento</li><li>No campo Parâmetros de URL, cole o valor abaixo</li><li>Publique normalmente</li></ol></div>
        <div><h3 className="font-semibold">Parâmetros de URL</h3><div className="mt-3 flex items-center gap-2 rounded-md border border-line bg-ink p-3"><code className="flex-1 break-all text-xs">{URL_TEMPLATE}</code><CopyButton text={URL_TEMPLATE} /></div></div>
        <div className="rounded-md border border-line p-5"><h3 className="font-semibold">Entenda cada parâmetro</h3><table className="mt-5 w-full text-sm"><thead><tr className="text-left text-xs text-muted [&>th]:font-medium"><th className="py-3">Parâmetro</th><th>Valor</th><th>O que captura</th></tr></thead><tbody>{rows.map((r) => <tr key={r[0]} className="border-t border-line"><td className="py-4 font-mono">{r[0]}</td><td className="font-mono">{r[1]}</td><td>{r[2]}</td></tr>)}</tbody></table></div>
        <div className="rounded-md bg-panel-2 px-4 py-3 text-sm"><b>Importante:</b> os valores entre {'{{ }}'} sao macros dinâmicas do Facebook. Não altere os nomes dentro das chaves.</div>
      </div>
    </Panel>
  )
}
