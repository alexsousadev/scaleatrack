'use client'

import Link from 'next/link'
import { Empty, Loading, num } from '../../components/ui/ui'
import { useMetaTable } from './_table/use-meta-table'
import TableToolbar from './_table/toolbar'
import GridView from './_table/grid-view'
import ListView from './_table/list-view'
import TableDialogs from './_table/dialogs'

export default function MetaTable(props: { offer: string; onStatusChange?: () => void }) {
  const t = useMetaTable(props)
  const { loading, filtered, rows, view, level } = t
  return (
    <div className="space-y-4">
      <TableToolbar t={t} />

      {loading ? (
        <Loading rows={6} />
      ) : filtered.length === 0 ? (
        <Empty>{rows.length
          ? 'Nenhum resultado com esses filtros.'
          : <>Nenhum dado nesse período. Confira se as contas estão ativas em <Link href="/integracoes" className="text-brand hover:underline">Integrações</Link> e clique em Atualizar.</>}
        </Empty>
      ) : view === 'grid' && level !== 'account' ? (
        <GridView t={t} />
      ) : (
        <ListView t={t} />
      )}
      <TableDialogs t={t} />
    </div>
  )
}
