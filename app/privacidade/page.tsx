import type { Metadata } from 'next'

export const metadata: Metadata = { title: 'Política de Privacidade · ScaleTrack' }

const SECTIONS: [string, string[]][] = [
  ['Quem somos', [
    'O ScaleTrack é um painel interno de gestão de anúncios e vendas. Ele é usado apenas pelo próprio dono das contas de anúncio conectadas, para criar campanhas, acompanhar resultados e medir conversões.',
  ]],
  ['Quais dados usamos', [
    'Dados das contas de anúncio da Meta conectadas pelo próprio usuário: campanhas, conjuntos, anúncios, criativos, métricas de desempenho, páginas e pixels.',
    'Dados de vendas recebidos das plataformas de pagamento do usuário (por exemplo, valor, produto, status do pedido e dados de contato do comprador), usados para calcular resultados e enviar eventos de conversão.',
    'Eventos de navegação nas páginas de venda do usuário (visualização de página, início de checkout e compra), coletados pelo pixel para medir o desempenho dos anúncios.',
  ]],
  ['Como usamos', [
    'Para criar e gerenciar campanhas nas contas de anúncio do próprio usuário, a pedido dele.',
    'Para mostrar relatórios de gasto, vendas e retorno.',
    'Para enviar eventos de conversão à Meta pela API de Conversões. Dados pessoais enviados nesses eventos, como e-mail e telefone, são criptografados (hash SHA-256) antes do envio.',
  ]],
  ['Compartilhamento', [
    'Não vendemos nem alugamos dados. Os dados só são enviados à Meta, para as finalidades acima, e aos provedores de infraestrutura que hospedam o painel e o banco de dados.',
  ]],
  ['Armazenamento e segurança', [
    'Os dados ficam em servidores com acesso restrito e conexão criptografada (HTTPS). Tokens de acesso são guardados no servidor e nunca exibidos no navegador.',
    'Os dados são mantidos enquanto a conta estiver conectada e apagados quando a conexão é removida ou mediante pedido.',
  ]],
  ['Seus direitos e exclusão de dados', [
    'Nos termos da LGPD (Lei 13.709/2018), você pode pedir acesso, correção ou exclusão dos seus dados a qualquer momento.',
    'Para excluir os dados ligados ao Facebook, remova o aplicativo em Configurações do Facebook > Segurança e login > Aplicativos e sites, ou peça a exclusão pelo e-mail de contato informado na página do aplicativo na Meta. A exclusão é feita em até 30 dias.',
  ]],
  ['Alterações', [
    'Esta política pode ser atualizada. A data da última versão fica no topo desta página.',
  ]],
]

export default function Privacidade() {
  return (
    <main className="mx-auto max-w-2xl px-5 py-12 leading-relaxed">
      <h1 className="text-2xl font-semibold">Política de Privacidade</h1>
      <p className="mt-1 text-sm text-muted">Última atualização: 18 de dezembro de 2026</p>
      {SECTIONS.map(([title, items]) => (
        <section key={title} className="mt-8">
          <h2 className="text-lg font-semibold">{title}</h2>
          {items.map((t) => <p key={t} className="mt-2 text-sm text-muted">{t}</p>)}
        </section>
      ))}
    </main>
  )
}
