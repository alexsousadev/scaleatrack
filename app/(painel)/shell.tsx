'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useRef } from 'react'
import CommandPalette from '../components/command-palette'
import MetaRefresh from '../components/meta-refresh'
import Logo from '../components/logo'
import Icon, { type IconName } from '../components/icons'
import { OperationSwitcher } from '../components/operations'
import PrivateMode, { PrivateButton } from '../components/private-mode'
import SaleNotifier from '../components/sale-notifier'
import { PanelProvider, RangePicker, usePanel } from '../components/ui'

const NAV: { href: string; label: string; hint: string; short?: string; icon: IconName }[] = [
  { href: '/dashboard', label: 'Dashboard', hint: 'Receita, investimento, lucro e as ofertas que puxam o resultado.', icon: 'dashboard' },
  { href: '/ao-vivo', label: 'Ao vivo', hint: 'Visitantes, checkouts e vendas dos últimos minutos.', icon: 'clock' },
  { href: '/anuncios', label: 'Campanhas', short: 'Anúncios', hint: 'Desempenho por conta, campanha, conjunto e anúncio.', icon: 'campaigns' },
  { href: '/subir', label: 'Subir campanha', short: 'Subir', hint: 'Monte a estrutura aqui e envie para a Meta sem os extras automáticos.', icon: 'launch' },
  { href: '/criativos', label: 'Criativos', hint: 'Quais imagens e vídeos dão lucro em cada oferta.', icon: 'creatives' },
  { href: '/testes', label: 'Testes', hint: 'Criativos das campanhas que subiram há pouco, com o veredito de cada um.', icon: 'target' },
  { href: '/comentarios', label: 'Comentários', hint: 'Oculta golpe, links e responde perguntas simples nos anúncios.', icon: 'bell' },
  { href: '/regras', label: 'Regras', hint: 'Confere vendas e gasto e age na Meta por você. Toda regra começa simulando.', icon: 'rules' },
  { href: '/ofertas', label: 'Ofertas', hint: 'Pixel, script, checkout e anúncios de cada oferta.', icon: 'offers' },
  { href: '/pedidos', label: 'Vendas', hint: 'Pedidos recebidos das plataformas de pagamento.', icon: 'sales' },
  { href: '/custos', label: 'Custos', hint: 'Despesas fixas e variáveis e custo por produto, descontados do lucro.', icon: 'money' },
  { href: '/fechamento', label: 'Fechamento', hint: 'DRE do mês, divisão entre sócios e link para compartilhar.', icon: 'chart' },
  { href: '/utms', label: 'UTMs', hint: 'Resultado agrupado pelos parâmetros do anúncio.', icon: 'utms' },
  { href: '/rastreamento', label: 'Rastreamento', short: 'Rastreio', hint: 'Vendas identificadas, jornada e envios para a Meta.', icon: 'tracking' },
  { href: '/integracoes', label: 'Integrações', short: 'Conexões', hint: 'Contas de anúncio, pixel e webhooks.', icon: 'integrations' },
  { href: '/sugestoes', label: 'Sugestões da IA', short: 'Sugestões', hint: 'Aprove ou rejeite o que a IA conectada sugeriu. Nada muda na Meta sem você.', icon: 'rules' },
  { href: '/conectar-ia', label: 'Conectar IA', short: 'IA', hint: 'Use o Claude, o ChatGPT ou outra IA para consultar o painel.', icon: 'code' },
]

const SETTINGS = { href: '/configuracoes', label: 'Configurações', hint: 'Avisos de venda, resumo do dia e operações.' }

/** Atalhos fixos no celular; o resto fica em "Mais". */
const MOBILE = ['/dashboard', '/anuncios', '/subir', '/pedidos']

async function logout() {
  await fetch('/api/auth/logout', { method: 'POST' })
  window.location.href = '/login'
}

function Header({ title, hint, comPeriodo, comMeta }: { title: string; hint?: string; comPeriodo: boolean; comMeta: boolean }) {
  const { dashboardError } = usePanel()

  return (
    <header className="card mb-5">
      <div className="flex flex-wrap items-center gap-3 p-4 md:px-5">
        <div className="mr-auto min-w-0">
          <h1 className="text-xl font-semibold">{title}</h1>
          {hint && <p className="mt-0.5 hidden text-sm text-muted sm:block">{hint}</p>}
        </div>
        <div id="header-actions" className="contents" />
        <PrivateButton />
        {comMeta && <MetaRefresh />}
      </div>
      {comPeriodo && (
        <div className="flex flex-wrap items-center gap-2 border-t border-line p-3 md:px-5">
          <RangePicker />
          <div id="header-filters" className="contents" />
        </div>
      )}
      {dashboardError && <p role="alert" className="border-t border-bad/40 bg-bad/10 px-4 py-3 text-sm text-bad">{dashboardError}</p>}
    </header>
  )
}

export default function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const current = [...NAV, SETTINGS].find((n) => n.href === pathname) ?? [...NAV, SETTINGS].find((n) => pathname.startsWith(n.href + '/'))

  return (
    <PanelProvider>
      <div className="flex min-h-dvh">
        <aside className="sticky top-0 hidden h-dvh w-56 shrink-0 flex-col border-r border-line p-3 md:flex">
          <div className="px-2 pb-5 pt-2"><Logo /></div>
          <div className="mb-4"><OperationSwitcher /></div>
          <div className="-mx-3 flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-3">
          <nav aria-label="Principal" className="space-y-0.5">
            {NAV.map((n) => (
              <Link key={n.href} href={n.href} aria-current={pathname === n.href ? 'page' : undefined}
                    className={`flex h-10 items-center gap-3 rounded-lg px-3 text-sm transition-colors ${pathname === n.href ? 'bg-accent font-medium text-white' : 'text-muted hover:bg-panel hover:text-fg'}`}>
                <Icon name={n.icon} className="h-[18px] w-[18px]" />
                {n.label}
              </Link>
            ))}
          </nav>
          <Link href={SETTINGS.href} aria-current={pathname === SETTINGS.href ? 'page' : undefined}
                className={`mt-auto flex h-10 items-center gap-3 rounded-lg px-3 text-sm transition-colors ${pathname === SETTINGS.href ? 'bg-accent font-medium text-white' : 'text-muted hover:bg-panel hover:text-fg'}`}>
            <Icon name="settings" className="h-[18px] w-[18px]" /> {SETTINGS.label}
          </Link>
          <button onClick={logout} className="flex h-10 items-center gap-3 rounded-lg px-3 text-sm text-muted transition-colors hover:bg-panel hover:text-fg">
            <Icon name="logout" className="h-[18px] w-[18px]" /> Sair
          </button>
          </div>
        </aside>

        <main className="min-w-0 flex-1 p-4 pb-24 md:px-8 md:py-6">
          <div className="mx-auto max-w-[1600px]">
            <div className="mb-3 md:hidden"><OperationSwitcher /></div>
            <Header title={current?.label ?? ''} hint={current?.hint} comPeriodo={pathname !== '/integracoes' && pathname !== '/conectar-ia' && pathname !== '/testes' && pathname !== '/subir' && pathname !== '/regras' && pathname !== '/sugestoes' && pathname !== '/comentarios' && pathname !== '/ao-vivo' && pathname !== '/fechamento' && pathname !== SETTINGS.href} comMeta={pathname !== SETTINGS.href && pathname !== '/comentarios' && pathname !== '/subir' && pathname !== '/conectar-ia'} />
            <div id="panel-notices" />
            {children}
          </div>
        </main>

        <CommandPalette links={[...NAV, SETTINGS].map((n) => ({ href: n.href, label: n.label }))} />
        <SaleNotifier />
        <PrivateMode />

        <MobileNav pathname={pathname} />
      </div>
    </PanelProvider>
  )
}

function MobileNav({ pathname }: { pathname: string }) {
  const sheet = useRef<HTMLDialogElement>(null)
  const close = () => sheet.current?.close()
  const fixed = NAV.filter((n) => MOBILE.includes(n.href))
  const rest = [...NAV.filter((n) => !MOBILE.includes(n.href)), { ...SETTINGS, icon: 'settings' as IconName }]
  const inRest = rest.some((n) => n.href === pathname)
  const item = (active: boolean) => `flex h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 text-xs ${active ? 'font-medium text-fg' : 'text-muted'}`
  const row = 'flex h-12 w-full items-center gap-3 rounded-lg px-3 text-base'

  return (
    <>
      <nav aria-label="Principal" className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-panel pb-[env(safe-area-inset-bottom)] md:hidden">
        {fixed.map((n) => (
          <Link key={n.href} href={n.href} aria-current={pathname === n.href ? 'page' : undefined} className={item(pathname === n.href)}>
            <Icon name={n.icon} className={`h-5 w-5 ${pathname === n.href ? 'text-brand' : ''}`} />
            <span className="max-w-full truncate px-0.5">{n.href === '/subir' ? n.short : n.label}</span>
          </Link>
        ))}
        <button type="button" aria-haspopup="dialog" onClick={() => sheet.current?.showModal()} className={item(inRest)}>
          <Icon name="list" className={`h-5 w-5 ${inRest ? 'text-brand' : ''}`} />
          <span>Mais</span>
        </button>
      </nav>
      <dialog ref={sheet} aria-label="Mais telas" onClick={(e) => { if (e.target === e.currentTarget) close() }}
              className="sheet mx-0 mb-0 mt-auto w-full max-w-none rounded-t-2xl border-t border-line bg-panel p-0 text-fg md:hidden">
        <div className="space-y-0.5 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          <div className="flex items-center justify-between pb-1 pl-3">
            <h2 className="font-semibold">Mais telas</h2>
            <button type="button" onClick={close} aria-label="Fechar" className="grid h-11 w-11 place-items-center rounded-lg text-muted"><Icon name="close" /></button>
          </div>
          {rest.map((n) => (
            <Link key={n.href} href={n.href} onClick={close} aria-current={pathname === n.href ? 'page' : undefined}
                  className={`${row} ${pathname === n.href ? 'bg-accent font-medium text-white' : 'active:bg-panel-2'}`}>
              <Icon name={n.icon} className={`h-5 w-5 ${pathname === n.href ? '' : 'text-muted'}`} />{n.label}
            </Link>
          ))}
          <button type="button" onClick={logout} className={`${row} text-muted active:bg-panel-2`}><Icon name="logout" className="h-5 w-5" />Sair</button>
        </div>
      </dialog>
    </>
  )
}
