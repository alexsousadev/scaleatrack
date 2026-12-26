import Thumb from '../../../components/features/ad-thumb'
import { metricClass } from '../../../../lib/metric-thresholds'
import { money, num, ratio } from '../../../components/ui/ui'
import { pct, childLevel, statusLabel, Power } from './helpers'
import type { TableCtx } from './use-meta-table'

export default function GridView({ t }: { t: TableCtx }) {
  const { level, media, filtered, drill, switching, setAsking, turn, currency, open } = t
  return (
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
        {filtered.map((r) => {
          const on = String(r.ownStatus || r.status) === 'ACTIVE'
          const live = r.status === 'ACTIVE'
          const m = media[r.id] ?? null
          const stat = (label: string, value: React.ReactNode, cls = '') => <div className="min-w-0"><div className="text-[11px] text-muted">{label}</div><div className={`truncate font-semibold tabular-nums ${cls}`}>{value}</div></div>
          return (
            <li key={r.id} className={`card flex flex-col overflow-hidden ${live ? '' : 'opacity-70'}`}>
              <button type="button" onClick={() => open(r)} aria-label={`Ver criativo de ${r.name}`} className="relative block aspect-square w-full bg-ink">
                <Thumb media={m} className="h-full w-full object-contain" />
                {Number(m?.total) > 1 && <span className="absolute right-2 top-2 rounded-full bg-accent px-2 text-xs font-medium leading-5 text-white">{m!.total} anúncios</span>}
              </button>
              <div className="flex flex-1 flex-col gap-3 p-3">
                <div className="flex items-start gap-2">
                  <Power on={on} live={live} busy={switching.has(r.id)} locked={['ARCHIVED', 'DELETED'].includes(r.status ?? '') || !r.ownStatus} name={r.name} onToggle={() => (on ? void turn(r, false) : setAsking(r))} />
                  <div className="min-w-0 flex-1">
                    <button type="button" onClick={() => (childLevel(level) ? drill(r) : open(r))} className="block w-full break-words text-left text-sm font-medium leading-snug hover:underline" title={r.name}>{r.name}</button>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs">
                      <span className={live ? 'text-good' : 'text-muted'}>{switching.has(r.id) ? 'Salvando...' : statusLabel(r.status)}</span>
                      {r.accountName && <span className="truncate rounded bg-ink/80 px-1.5 py-0.5 text-[11px] text-muted">{r.accountName}</span>}
                      {Number(r.refusedOrders || 0) > 0 && <span className="rounded bg-warn/15 px-1.5 py-0.5 text-[11px] font-medium text-warn">{num(r.refusedOrders)} {Number(r.refusedOrders) === 1 ? 'recusada' : 'recusadas'}</span>}
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-x-3 gap-y-2 text-sm">
                  {stat('Gasto', money(r.spend, currency))}
                  {stat('Vendas', num(r.approvedOrders))}
                  {stat('Lucro', money(r.profit, currency), r.profit >= 0 ? 'text-good' : 'text-bad')}
                  {stat('Faturamento', money(r.revenue, currency))}
                  {stat('ROAS', ratio(r.roas), metricClass('roas', r.roas))}
                  {stat('CPA', r.cpa == null ? '-' : money(r.cpa, currency))}
                  {stat('CTR', pct(r.ctr), metricClass('ctr', r.ctr))}
                  {stat('CPC', r.cpc == null ? '-' : money(r.cpc, currency), metricClass('cpc', r.cpc))}
                  {stat('IC', num(r.ic))}
                </div>
              </div>
            </li>
          )
        })}
      </ul>
  )
}
