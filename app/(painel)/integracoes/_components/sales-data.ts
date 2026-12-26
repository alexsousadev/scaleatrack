export type HookEvent = { platform: string; event: string; result: string; total: number; last_at: string; sample?: string | null }

export const RESULT: Record<string, string> = { paid: 'venda paga', waiting_payment: 'pendente', refunded: 'reembolso', chargedback: 'chargeback', refused: 'recusada ou expirada', ignored: 'não usado pelo painel', error: 'falhou ao ler', secret_error: 'segredo inválido (401)' }

export type Connection = { id: string; kind: 'token' | 'webhook'; name: string; platform: string; currency: string; urls: { title: string; url: string }[]; lastUsed?: string }

/** So plataformas com leitor de webhook em lib/adapters. Listar outras faria a venda se perder. */

export const SALES_PLATFORMS = [
  { id: 'kiwify', name: 'Kiwify', short: 'Kw', tile: 'bg-[#19a861] text-white', about: 'Vendas, Pix e boleto gerados, reembolsos e chargebacks', where: 'Na Kiwify: Apps -> Webhooks -> Criar webhook.' },
  { id: 'hotmart', name: 'Hotmart', short: 'H', tile: 'bg-[#f04e23] text-white', about: 'Vendas, pendentes, reembolsos e chargebacks', where: 'Na Hotmart: Ferramentas, depois Webhook.', tip: 'Marque o produto principal e todos os order bumps. O que ficar desmarcado não chega ao painel, e o faturamento aparece menor que o real.' },
  { id: 'wiapy', name: 'Wiapy', short: 'W', tile: 'bg-[#2f9e58] text-white', about: 'Pagamentos aprovados, pendentes e estornos', where: 'Na Wiapy: configurações de webhook do produto.' },
  { id: 'lowify', name: 'Lowify', short: 'Lo', tile: 'bg-[#5aa845] text-white', about: 'Vendas pagas, pendentes e reembolsadas', where: 'Na Lowify: configurações de webhook, campo “URL para enviar (POST)”.' },
  { id: 'kirvano', name: 'Kirvano', short: 'K', tile: 'bg-white text-[#14141c]', about: 'Vendas, Pix e boleto gerados, reembolsos', where: 'Na Kirvano: configurações de webhook.' },
  { id: 'cakto', name: 'Cakto', short: 'C', tile: 'bg-[#1f7a3f] text-white', about: 'Vendas, pendências e reembolsos', where: 'Na Cakto: configurações de webhook.' },
  { id: 'xpag', name: 'XPag', short: 'X', tile: 'bg-[#111] text-white', about: 'Vendas pagas e estornos do Checkout XPag', where: 'Na XPag: Checkout -> Criar webhook, campo “Endereço”. Marque Venda paga e Venda estornada.', tip: 'Cole no campo Segredo o mesmo segredo do webhook da XPag para conferir a assinatura (X-Webhook-Signature).' },
  { id: 'generic', name: 'Outra plataforma', short: '+', tile: 'bg-panel-2 text-muted', about: 'Webhook genérico para quem não está na lista', where: 'No campo de URL do webhook (POST) da sua plataforma.', tip: 'Faça uma venda de teste e confira em Vendas: cada plataforma envia os dados de um jeito, e algum campo pode não ser reconhecido.' },
]
