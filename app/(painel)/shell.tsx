'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import CommandPalette from '../components/features/command-palette'
import MetaRefresh from '../components/features/meta-refresh'
import Logo from '../components/ui/logo'
import Icon, { type IconName } from '../components/ui/icons'
import { OperationSwitcher } from '../components/features/operations'
import PrivateMode, { PrivateButton } from '../components/features/private-mode'
import SaleNotifier from '../components/features/sale-notifier'
import { PanelProvider, RangePicker, usePanel } from '../components/ui/ui'

type NavChild = { href: string; tab: string; title: string; hint: string; icon?: IconName }
type NavItem = { href: string; label: string; hint: string; short?: string; icon: IconName; children?: NavChild[] }

const NAV: NavItem[] = [
  {
    href: '/dashboard', label: 'Dashboard', hint: 'Receita, investimento, lucro e as ofertas que puxam o resultado.', icon: 'dashboard',
    children: [
      { href: '/dashboard', tab: 'Visão geral', title: 'Dashboard', hint: 'Receita, investimento, lucro e as ofertas que puxam o resultado.' },
      { href: '/ao-vivo', tab: 'Ao vivo', title: 'Ao vivo', hint: 'Visitantes, checkouts e vendas dos últimos minutos.', icon: 'clock' },
    ],
  },
  {
    href: '/anuncios', label: 'Campanhas', short: 'Anúncios', hint: 'Desempenho por conta, campanha, conjunto e anúncio.', icon: 'campaigns',
    children: [
      { href: '/anuncios', tab: 'Campanhas', title: 'Campanhas', hint: 'Desempenho por conta, campanha, conjunto e anúncio.' },
      { href: '/regras', tab: 'Regras', title: 'Regras', hint: 'Confere vendas e gasto e age na Meta por você. Toda regra começa simulando.', icon: 'rules' },
      { href: '/directs', tab: 'Directs', title: 'Directs automáticos', hint: 'Quem comenta ou responde com a palavra-chave recebe sua mensagem no Instagram.', icon: 'bell' },
      { href: '/comentarios', tab: 'Comentários', title: 'Comentários', hint: 'Oculta golpe, links e responde perguntas simples nos anúncios.', icon: 'bell' },
      { href: '/orcamento', tab: 'Orçamento', title: 'Orçamento diário', hint: 'Ofertas rodando e programadas, com a soma do orçamento diário de cada uma.', icon: 'money' },
    ],
  },
  { href: '/subir', label: 'Subir campanha', short: 'Subir', hint: 'Monte a estrutura aqui e envie para a Meta sem os extras automáticos.', icon: 'launch' },
  {
    href: '/criativos', label: 'Criativos', hint: 'Quais imagens e vídeos dão lucro em cada oferta.', icon: 'creatives',
    children: [
      { href: '/criativos', tab: 'Criativos', title: 'Criativos', hint: 'Quais imagens e vídeos dão lucro em cada oferta.' },
      { href: '/testes', tab: 'Testes', title: 'Testes', hint: 'Criativos das campanhas que subiram há pouco, com o veredito de cada um.', icon: 'target' },
    ],
  },
  {
    href: '/ofertas', label: 'Ofertas', hint: 'Pixel, script, checkout e anúncios de cada oferta.', icon: 'offers',
    children: [
      { href: '/ofertas', tab: 'Ofertas', title: 'Ofertas', hint: 'Pixel, script, checkout e anúncios de cada oferta.' },
      { href: '/calendario', tab: 'Calendário', title: 'Calendário de oportunidades', hint: 'Datas e tendências do ano que podem virar oferta, com quando começar a preparar.', icon: 'calendar' },
    ],
  },
  {
    href: '/pedidos', label: 'Vendas', hint: 'Pedidos recebidos das plataformas de pagamento.', icon: 'sales',
    children: [
      { href: '/pedidos', tab: 'Pedidos', title: 'Vendas', hint: 'Pedidos recebidos das plataformas de pagamento.' },
      { href: '/custos', tab: 'Custos', title: 'Custos', hint: 'Despesas fixas e variáveis e custo por produto, descontados do lucro.', icon: 'money' },
      { href: '/fechamento', tab: 'Fechamento', title: 'Fechamento', hint: 'DRE do mês, divisão entre sócios e link para compartilhar.', icon: 'chart' },
    ],
  },
  {
    href: '/rastreamento', label: 'Rastreamento', short: 'Rastreio', hint: 'Vendas identificadas, jornada e envios para a Meta.', icon: 'tracking',
    children: [
      { href: '/rastreamento', tab: 'Rastreamento', title: 'Rastreamento', hint: 'Vendas identificadas, jornada e envios para a Meta.' },
      { href: '/utms', tab: 'UTMs', title: 'UTMs', hint: 'Resultado agrupado pelos parâmetros do anúncio.', icon: 'utms' },
    ],
  },
  { href: '/organico', label: 'Orgânico', hint: 'Perfis, fila de reels e resultado do que roda sem anúncio.', icon: 'creatives' },
  { href: '/integracoes', label: 'Integrações', short: 'Conexões', hint: 'Contas de anúncio, pixel e webhooks.', icon: 'integrations' },
  {
    href: '/sugestoes', label: 'IA', short: 'IA', hint: 'Aprove ou rejeite o que a IA conectada sugeriu. Nada muda na Meta sem você.', icon: 'code',
    children: [
      { href: '/sugestoes', tab: 'Sugestões', title: 'Sugestões da IA', hint: 'Aprove ou rejeite o que a IA conectada sugeriu. Nada muda na Meta sem você.', icon: 'rules' },
      { href: '/conectar-ia', tab: 'Conectar IA', title: 'Conectar IA', hint: 'Use o Claude, o ChatGPT ou outra IA para consultar o painel.', icon: 'code' },
    ],
  },
]

const SETTINGS = { href: '/configuracoes', label: 'Configurações', hint: 'Avisos de venda, resumo do dia e operações.' }
// /anuncios desenha o periodo perto do funil, na propria pagina.
const NO_PERIOD = new Set(['/anuncios', '/calendario', '/integracoes', '/conectar-ia', '/testes', '/subir', '/regras', '/sugestoes', '/comentarios', '/directs', '/orcamento', '/ao-vivo', '/fechamento', '/configuracoes'])
const NO_META = new Set(['/organico', '/calendario', '/configuracoes', '/comentarios', '/directs', '/orcamento', '/subir', '/conectar-ia'])

/** Atalhos fixos no celular; o resto fica em "Mais". */
const MOBILE = ['/dashboard', '/anuncios', '/subir', '/pedidos']

const matchesPath = (pathname: string, href: string) => pathname === href || pathname.startsWith(href + '/')

const ALL_PALETTE_LINKS = Array.from(
  new Map(
    [
      ...NAV.flatMap((g) => (g.children ? g.children.map((c) => ({ href: c.href, label: c.title })) : [{ href: g.href, label: g.label }])),
      { href: SETTINGS.href, label: SETTINGS.label },
    ].map((item) => [item.href, item]),
  ).values(),
)

async function logout() {
  await fetch('/api/auth/logout', { method: 'POST' })
  window.location.href = '/login'
}

function Header({ pathname, title, hint, subtabs, comMeta }: { pathname: string; title: string; hint?: string; subtabs?: NavChild[]; comMeta: boolean }) {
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
      {subtabs && subtabs.length > 1 && (
        <nav aria-label="Subtelas" className="scroll-fade flex gap-5 overflow-x-auto border-t border-line px-4 md:px-5 [scrollbar-width:none]">
          {subtabs.map((s) => {
            const active = matchesPath(pathname, s.href)
            return (
              <Link key={s.href} href={s.href} aria-current={active ? 'page' : undefined}
                    className={`shrink-0 border-b-2 py-2.5 text-sm transition-colors ${active ? 'border-brand font-medium text-fg' : 'border-transparent text-muted hover:text-fg'}`}>
                {s.tab}
              </Link>
            )
          })}
        </nav>
      )}
      {dashboardError && <p role="alert" className="border-t border-bad/40 bg-bad/10 px-4 py-3 text-sm text-bad">{dashboardError}</p>}
    </header>
  )
}

export default function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const activeGroup = NAV.find((g) => matchesPath(pathname, g.href) || g.children?.some((c) => matchesPath(pathname, c.href)))
  const activeChild = activeGroup?.children?.find((c) => matchesPath(pathname, c.href))
  const current = activeChild
    ? { title: activeChild.title, hint: activeChild.hint }
    : activeGroup
      ? { title: activeGroup.label, hint: activeGroup.hint }
      : matchesPath(pathname, SETTINGS.href)
        ? { title: SETTINGS.label, hint: SETTINGS.hint }
        : { title: '', hint: undefined }

  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({})
  useEffect(() => {
    if (activeGroup?.children && activeGroup.children.length > 1) {
      setOpenGroups((prev) => (prev[activeGroup.href] ? prev : { ...prev, [activeGroup.href]: true }))
    }
  }, [activeGroup?.href, activeGroup?.children])

  const toggleGroup = (href: string, isOpen: boolean) => {
    setOpenGroups((prev) => ({ ...prev, [href]: !isOpen }))
  }

  return (
    <PanelProvider>
      <div className="flex min-h-dvh">
        <aside className="sticky top-0 hidden h-dvh w-56 shrink-0 flex-col border-r border-line p-3 md:flex">
          <div className="px-2 pb-5 pt-2"><Logo /></div>
          <div className="mb-4"><OperationSwitcher /></div>
          <div className="-mx-3 flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-3">
          <nav aria-label="Principal" className="space-y-0.5">
            {NAV.map((g) => {
              const hasSub = Boolean(g.children && g.children.length > 1)
              const primaryActive = matchesPath(pathname, g.href)
              const isGroupActive = activeGroup?.href === g.href
              const secondaryActive = hasSub && isGroupActive && !primaryActive
              const isOpen = hasSub && (openGroups[g.href] ?? isGroupActive)
              const secondary = hasSub ? g.children!.slice(1) : []
              return (
                <div key={g.href}>
                  <div className={`flex h-10 items-center rounded-lg transition-colors ${primaryActive ? 'bg-accent font-medium text-white' : secondaryActive ? 'bg-panel-2/80 font-medium text-fg' : 'text-muted hover:bg-panel hover:text-fg'}`}>
                    <Link href={g.href} aria-current={primaryActive ? 'page' : undefined} className="flex h-full min-w-0 flex-1 items-center gap-3 px-3 text-sm">
                      <Icon name={g.icon} className="h-[18px] w-[18px]" />
                      <span className="truncate">{g.label}</span>
                    </Link>
                    {hasSub && (
                      <button type="button" aria-expanded={isOpen} aria-label={`${isOpen ? 'Recolher' : 'Expandir'} subtelas de ${g.label}`} onClick={() => toggleGroup(g.href, isOpen)}
                              className="grid h-8 w-8 shrink-0 place-items-center rounded-md opacity-75 transition-opacity hover:opacity-100">
                        <Icon name="chevron" className={`h-4 w-4 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                      </button>
                    )}
                  </div>
                  {hasSub && isOpen && (
                    <div className="ml-4 mt-0.5 space-y-0.5 border-l border-line pl-3">
                      {secondary.map((c) => {
                        const active = matchesPath(pathname, c.href)
                        return (
                          <Link key={c.href} href={c.href} aria-current={active ? 'page' : undefined}
                                className={`flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm transition-colors ${active ? 'bg-accent/15 font-medium text-brand' : 'text-muted hover:bg-panel hover:text-fg'}`}>
                            {c.icon && <Icon name={c.icon} className="h-4 w-4" />}
                            <span className="truncate">{c.tab}</span>
                          </Link>
                        )
                      })}
                    </div>
                  )}
                </div>
              )
            })}
          </nav>
          <Link href={SETTINGS.href} aria-current={matchesPath(pathname, SETTINGS.href) ? 'page' : undefined}
                className={`mt-auto flex h-10 items-center gap-3 rounded-lg px-3 text-sm transition-colors ${matchesPath(pathname, SETTINGS.href) ? 'bg-accent font-medium text-white' : 'text-muted hover:bg-panel hover:text-fg'}`}>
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
            <Header pathname={pathname} title={current.title} hint={current.hint} subtabs={activeGroup?.children} comMeta={!NO_META.has(pathname)} />
            {!NO_PERIOD.has(pathname) && (
              <div className="card sticky top-2 z-20 mb-5 flex flex-wrap items-center gap-2 bg-panel/95 p-3 shadow-sm backdrop-blur md:px-5">
                <RangePicker />
                <div id="header-filters" className="contents" />
              </div>
            )}
            <div id="panel-notices" />
            {children}
          </div>
        </main>

        <CommandPalette links={ALL_PALETTE_LINKS} />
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
  const groupMatches = (g: NavItem) => matchesPath(pathname, g.href) || Boolean(g.children?.some((c) => matchesPath(pathname, c.href)))
  const fixed = NAV.filter((n) => MOBILE.includes(n.href))
  const rest = NAV.filter((n) => !MOBILE.includes(n.href))
  const inRest = rest.some(groupMatches) || matchesPath(pathname, SETTINGS.href)
  const item = (active: boolean) => `flex h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 text-xs ${active ? 'font-medium text-fg' : 'text-muted'}`
  const row = 'flex h-12 w-full items-center gap-3 rounded-lg px-3 text-base'

  return (
    <>
      <nav aria-label="Principal" className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-panel pb-[env(safe-area-inset-bottom)] md:hidden">
        {fixed.map((n) => {
          const active = groupMatches(n)
          return (
            <Link key={n.href} href={n.href} aria-current={active ? 'page' : undefined} className={item(active)}>
              <Icon name={n.icon} className={`h-5 w-5 ${active ? 'text-brand' : ''}`} />
              <span className="max-w-full truncate px-0.5">{n.href === '/subir' ? n.short : n.label}</span>
            </Link>
          )
        })}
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
          {rest.map((g) => {
            const primaryActive = matchesPath(pathname, g.href)
            const secondary = g.children && g.children.length > 1 ? g.children.slice(1) : []
            return (
              <div key={g.href}>
                <Link href={g.href} onClick={close} aria-current={primaryActive ? 'page' : undefined}
                      className={`${row} ${primaryActive ? 'bg-accent font-medium text-white' : 'active:bg-panel-2'}`}>
                  <Icon name={g.icon} className={`h-5 w-5 ${primaryActive ? '' : 'text-muted'}`} />{g.label}
                </Link>
                {secondary.length > 0 && (
                  <div className="ml-5 mt-0.5 space-y-0.5 border-l border-line pl-3">
                    {secondary.map((c) => {
                      const active = matchesPath(pathname, c.href)
                      return (
                        <Link key={c.href} href={c.href} onClick={close} aria-current={active ? 'page' : undefined}
                              className={`flex h-11 w-full items-center gap-3 rounded-lg px-3 text-sm ${active ? 'bg-accent/15 font-medium text-brand' : 'text-muted active:bg-panel-2'}`}>
                          {c.icon && <Icon name={c.icon} className="h-4 w-4" />}{c.tab}
                        </Link>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })}
          <Link href={SETTINGS.href} onClick={close} aria-current={matchesPath(pathname, SETTINGS.href) ? 'page' : undefined}
                className={`${row} ${matchesPath(pathname, SETTINGS.href) ? 'bg-accent font-medium text-white' : 'active:bg-panel-2'}`}>
            <Icon name="settings" className={`h-5 w-5 ${matchesPath(pathname, SETTINGS.href) ? '' : 'text-muted'}`} />{SETTINGS.label}
          </Link>
          <button type="button" onClick={logout} className={`${row} text-muted active:bg-panel-2`}><Icon name="logout" className="h-5 w-5" />Sair</button>
        </div>
      </dialog>
    </>
  )
}
