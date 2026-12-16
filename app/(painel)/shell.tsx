'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import MetaRefresh from '../components/meta-refresh'
import Logo from '../components/logo'
import Icon, { type IconName } from '../components/icons'
import { OperationSwitcher } from '../components/operations'
import SaleNotifier from '../components/sale-notifier'
import { PanelProvider, RangePicker, usePanel } from '../components/ui'

const NAV: { href: string; label: string; title?: string; hint: string; short?: string; icon: IconName }[] = [
  { href: '/dashboard', label: 'Dashboard', title: 'Dashboard geral', hint: 'Receita, investimento, lucro e as ofertas que puxam o resultado.', icon: 'dashboard' },
  { href: '/anuncios', label: 'Campanhas', short: 'Anúncios', hint: 'Desempenho por conta, campanha, conjunto e anúncio.', icon: 'campaigns' },
  { href: '/subir', label: 'Subir campanha', short: 'Subir', hint: 'Monte a estrutura aqui e envie para a Meta sem os extras automáticos.', icon: 'launch' },
  { href: '/criativos', label: 'Criativos', hint: 'Quais imagens e vídeos dão lucro em cada oferta.', icon: 'creatives' },
  { href: '/ofertas', label: 'Ofertas', hint: 'Pixel, script, checkout e anúncios de cada oferta.', icon: 'offers' },
  { href: '/pedidos', label: 'Vendas', hint: 'Pedidos recebidos das plataformas de pagamento.', icon: 'sales' },
  { href: '/utms', label: 'UTMs', hint: 'Resultado agrupado pelos parâmetros do anúncio.', icon: 'utms' },
  { href: '/rastreamento', label: 'Rastreamento', short: 'Rastreio', hint: 'Vendas identificadas, jornada e envios para a Meta.', icon: 'tracking' },
  { href: '/integracoes', label: 'Integrações', short: 'Conexões', hint: 'Contas de anúncio, pixel e webhooks.', icon: 'integrations' },
]

const SETTINGS = { href: '/configuracoes', label: 'Configurações', title: undefined, hint: 'Avisos de venda, resumo do dia e operações.' }

async function logout() {
  await fetch('/api/auth/logout', { method: 'POST' })
  window.location.href = '/login'
}

function Header({ title, hint, comPeriodo, comMeta }: { title: string; hint?: string; comPeriodo: boolean; comMeta: boolean }) {
  const { dashboardError } = usePanel()

  return (
    <header className="card mb-5">
      <div className="flex flex-wrap items-center gap-3 p-4 md:px-5">
        <div className="w-full min-w-0 sm:mr-auto sm:w-auto">
          <h1 className="text-xl font-semibold">{title}</h1>
          {hint && <p className="mt-0.5 hidden text-sm text-muted sm:block">{hint}</p>}
        </div>
        <div id="header-actions" className="contents" />
        {comMeta && <MetaRefresh />}
        <Link href="/configuracoes" aria-label="Configurações" className="btn px-2.5 md:hidden"><Icon name="settings" /></Link>
        <button onClick={logout} aria-label="Sair" className="btn px-2.5 md:hidden"><Icon name="logout" /></button>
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
  const current = [...NAV, SETTINGS].find((n) => n.href === pathname)

  return (
    <PanelProvider>
      <div className="flex min-h-dvh">
        <aside className="sticky top-0 hidden h-dvh w-56 shrink-0 flex-col border-r border-line p-3 md:flex">
          <div className="px-2 pb-5 pt-2"><Logo /></div>
          <div className="mb-4"><OperationSwitcher /></div>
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
        </aside>

        <main className="min-w-0 flex-1 p-4 pb-24 md:px-8 md:py-6">
          <div className="mx-auto max-w-[1600px]">
            <div className="mb-3 md:hidden"><OperationSwitcher /></div>
            <Header title={current?.title ?? current?.label ?? ''} hint={current?.hint} comPeriodo={pathname !== '/integracoes' && pathname !== '/subir' && pathname !== SETTINGS.href} comMeta={pathname !== SETTINGS.href && pathname !== '/subir'} />
            <div id="panel-notices" />
            {children}
          </div>
        </main>

        <SaleNotifier />

        <nav aria-label="Principal" className="fixed inset-x-0 bottom-0 z-30 flex overflow-x-auto [scrollbar-width:none] border-t border-line bg-panel pb-[env(safe-area-inset-bottom)] md:hidden">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} aria-current={pathname === n.href ? 'page' : undefined}
                  className={`flex h-14 min-w-[3.6rem] flex-1 flex-col items-center justify-center gap-1 text-[10px] ${pathname === n.href ? 'text-fg' : 'text-muted'}`}>
              <Icon name={n.icon} className={`h-5 w-5 ${pathname === n.href ? 'text-brand' : ''}`} />
              <span className="max-w-full truncate px-0.5">{n.short ?? n.label}</span>
            </Link>
          ))}
        </nav>
      </div>
    </PanelProvider>
  )
}
