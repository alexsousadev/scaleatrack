import type { AdRow } from './types'
import { useEffect, useState } from 'react'
import type { PreviewTarget } from '../preview'
import { usePanel } from '../../../components/ui/ui'
import { ColumnKey, STORAGE_KEY, getInitialColumns } from './columns'
import { exportCsvFile } from './export-csv'
import { useTableData } from './use-table-data'
import { useTableActions } from './use-table-actions'

export function useMetaTable({ offer, onStatusChange }: { offer: string; onStatusChange?: () => void }) {
  const { currency, dashboardId } = usePanel()
  const d = useTableData({ offer, dashboardId })
  const { level, filtered, setChanged, setSelected, picked } = d
  const a = useTableActions({ dashboardId, currency, setChanged, setSelected, picked, onStatusChange })
  // Lista ou grade (cards com o criativo grande). Lembra a escolha.
  const [view, setView] = useState<'list' | 'grid'>('list')
  useEffect(() => { if (localStorage.getItem('scaletrack:meta-view') === 'grid') setView('grid') }, [])
  const pickView = (v: 'list' | 'grid') => { setView(v); try { localStorage.setItem('scaletrack:meta-view', v) } catch {} }

  // Personalizacao de colunas
  const [visibleColumns, setVisibleColumns] = useState<ColumnKey[]>(getInitialColumns)
  const [modalOpen, setModalOpen] = useState(false)
  const [preview, setPreview] = useState<PreviewTarget | null>(null)
  const [tempColumns, setTempColumns] = useState<ColumnKey[]>(visibleColumns)

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(visibleColumns))
    } catch {}
  }, [visibleColumns])

  const open = (row: AdRow) => { if (level !== 'account') setPreview({ id: String(row.id), level, name: row.name }) }

  function openCustomizeModal() {
    setTempColumns([...visibleColumns])
    setModalOpen(true)
  }

  function toggleColumnTemp(key: ColumnKey) {
    setTempColumns((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]))
  }

  function saveCustomColumns() {
    setVisibleColumns(tempColumns)
    setModalOpen(false)
  }

  const isCol = (key: ColumnKey) => visibleColumns.includes(key)
  const exportCsv = () => exportCsvFile(level, visibleColumns, filtered)
  return { ...d, ...a, currency, dashboardId, offer, view, pickView, visibleColumns, setVisibleColumns, modalOpen, setModalOpen, preview, setPreview, tempColumns, setTempColumns, open, openCustomizeModal, toggleColumnTemp, saveCustomColumns, exportCsv, isCol }
}
export type TableCtx = ReturnType<typeof useMetaTable>
