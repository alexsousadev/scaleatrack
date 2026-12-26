import Icon from '../../../components/ui/icons'
import MetricGuide from '../../../components/ui/metric-guide'
import { num } from '../../../components/ui/ui'
import { ColumnKey, LEVELS, STATUS_OPTIONS } from './columns'
import type { TableCtx } from './use-meta-table'

export default function TableToolbar({ t }: { t: TableCtx }) {
  const { level, trail, status, setStatus, search, setSearch, setMetricFilter, rows, selected, setSelected, filtered, current, parent, goToLevel, backTo, resetToCampaigns, picked, notice, setNotice, setPausing, turn, view, pickView, setVisibleColumns, openCustomizeModal, exportCsv } = t
  const undo = notice?.undo
  return (
        <>
          <div className="tabs" role="tablist" aria-label="Nível">
            {LEVELS.map((l) => (
              <button key={l.id} role="tab" aria-selected={level === l.id} onClick={() => goToLevel(l.id)} className="tab">
                {l.label}
              </button>
            ))}
          </div>

          {(trail.length > 0 || level !== 'campaign') && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <button onClick={resetToCampaigns} className="text-muted hover:text-fg">
                Campanhas
              </button>
              {trail.map((item, index) => (
                <span key={`${item.level}:${item.id}`} className="flex items-center gap-2">
                  <span className="text-muted">/</span>
                  <button onClick={() => backTo(index)} className="text-muted hover:text-fg max-w-md truncate" title={item.name}>
                    {item.name}
                  </button>
                </span>
              ))}
              <span className="text-muted">/</span>
              <span className="text-fg">{current.title}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-72">
              <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
              <input type="search" aria-label="Buscar" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Nome, conta, oferta ou ID" className="field w-full pl-9" />
            </div>
            <button onClick={openCustomizeModal} className="btn"><Icon name="columns" /> Colunas</button>
            <button onClick={exportCsv} className="btn"><Icon name="download" /> Exportar</button>
            {level !== 'account' && (
              <div className="segmented" role="radiogroup" aria-label="Visualização">
                <button role="radio" aria-checked={view === 'list'} onClick={() => pickView('list')} className="segment"><Icon name="list" className="h-4 w-4" /> Lista</button>
                <button role="radio" aria-checked={view === 'grid'} onClick={() => pickView('grid')} className="segment"><Icon name="grid" className="h-4 w-4" /> Grade</button>
              </div>
            )}
            <p role="status" className="text-sm text-muted sm:ml-auto">
              {filtered.length === rows.length ? num(rows.length) : `${num(filtered.length)} de ${num(rows.length)}`} {current.title.toLowerCase()}{parent ? ` em ${parent.name}` : ''}
            </p>
          </div>

          <div role="radiogroup" aria-label="Status" className="scroll-fade -mx-4 flex gap-2 overflow-x-auto px-4 py-0.5 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0">
            {STATUS_OPTIONS.map((o) => (
              <button key={o.id} role="radio" aria-checked={status === o.id} onClick={() => setStatus(o.id)}
                      className={`h-9 shrink-0 rounded-full border px-3 text-sm transition-colors md:h-8 ${status === o.id ? 'border-brand bg-brand/15 text-fg' : 'border-line text-muted hover:text-fg'}`}>{o.label}</button>
            ))}
          </div>

          {notice && (
            <div role={notice.bad ? 'alert' : 'status'} className={`flex flex-wrap items-center gap-3 rounded-lg border px-4 py-2.5 text-sm ${notice.bad ? 'border-bad/40 bg-bad/10 text-bad' : 'border-line bg-panel-2'}`}>
              <span className="min-w-0 flex-1">{notice.text}</span>
              {undo && <button type="button" onClick={() => turn(undo, true)} className="btn">Desfazer</button>}
              <button type="button" onClick={() => setNotice(null)} aria-label="Fechar aviso" className="rounded-md p-1 text-muted hover:text-fg"><Icon name="close" className="h-4 w-4" /></button>
            </div>
          )}
          {picked.length > 0 && (
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-panel-2 px-4 py-2.5 text-sm">
              <span className="min-w-0 flex-1">{picked.length} {picked.length === 1 ? 'ligado selecionado' : 'ligados selecionados'}</span>
              <button type="button" onClick={() => setSelected(new Set())} className="btn">Limpar</button>
              <button type="button" onClick={() => setPausing(true)} disabled={picked.length > 50} title={picked.length > 50 ? 'Máximo de 50 por vez' : undefined} className="btn btn-danger">Pausar selecionados</button>
            </div>
          )}
          <MetricGuide onApply={(filter) => {
            setMetricFilter(filter)
            setVisibleColumns((cols) => Array.from(new Set([...cols, 'ctr', 'cpc', 'connect', 'icRate', 'conversion', 'roas'])) as ColumnKey[])
          }} />

        </>
  )
}
