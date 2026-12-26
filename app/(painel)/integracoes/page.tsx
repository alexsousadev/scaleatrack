'use client'

import { useState } from 'react'
import Icon, { type IconName } from '../../components/ui/icons'
import { Loading, usePanel } from '../../components/ui/ui'
import { MetaTab } from './_components/meta-tab'
import { PixelsTab } from './_components/pixels-tab'
import { UtmsTab } from './_components/utms-tab'
import { SalesTab } from './_components/sales-tab'
import { HelpTab } from './_components/help-tab'

const TABS: readonly (readonly [string, string, IconName])[] = [
  ['vendas', 'Plataformas de venda', 'cart'],
  ['meta', 'Meta Ads', 'campaigns'],
  ['pixels', 'Pixel geral', 'code'],
  ['utms', 'UTMs', 'utms'],
  ['ajuda', 'Ajuda', 'help'],
]

export default function IntegracoesPage() {
  const { dashboardId } = usePanel()
  const [tab, setTab] = useState('vendas')

  if (!dashboardId) return <Loading rows={3} />

  return (
    <div className="space-y-5">
      <div className="segmented" role="tablist" aria-label="Integrações">
        {TABS.map(([id, label, icon]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className="segment"><Icon name={icon} /> {label}</button>
        ))}
      </div>

      {tab === 'vendas' && <SalesTab dashboardId={dashboardId} />}
      {tab === 'meta' && <MetaTab dashboardId={dashboardId} />}
      {tab === 'pixels' && <PixelsTab dashboardId={dashboardId} />}
      {tab === 'utms' && <UtmsTab />}
      {tab === 'ajuda' && <HelpTab />}
    </div>
  )
}
