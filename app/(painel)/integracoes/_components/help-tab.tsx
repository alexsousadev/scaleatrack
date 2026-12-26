import { Panel } from './shared'

export function HelpTab() {
  const items = [
    ['Como o rastreamento funciona?', 'O script captura UTMs e click ids, grava a visita e repassa os parâmetros para o checkout.'],
    ['Preciso instalar outro pixel?', 'Não. O pixel de rastreio desta tela envia os eventos pelo servidor, pela API de Conversões da Meta.'],
    ['Quando o gasto atualiza?', 'A sincronização vem da Meta, pelas contas ligadas na aba Meta Ads.'],
    ['Dá para usar como aplicativo?', 'Sim. No Chrome, abra o menu do navegador, escolha Salvar e compartilhar e depois Instalar página como app.'],
  ]
  return <Panel title="Dúvidas"><div className="divide-y divide-line">{items.map(([q, a]) => <div key={q} className="px-4 py-4 md:px-5"><h3 className="font-semibold">{q}</h3><p className="mt-2 text-sm text-muted">{a}</p></div>)}</div></Panel>
}
