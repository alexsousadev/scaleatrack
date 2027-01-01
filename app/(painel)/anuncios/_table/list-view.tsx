import Thumb from '../../../components/features/ad-thumb'
import Icon from '../../../components/ui/icons'
import { metricClass } from '../../../../lib/metric-thresholds'
import { decimal, money, num, ratio } from '../../../components/ui/ui'
import { pct, verdict, childLevel, bidOrBudgetLabel, statusLabel, Power, Th, Td } from './helpers'
import type { TableCtx } from './use-meta-table'

export default function ListView({ t }: { t: TableCtx }) {
  const { level, sortField, sortOrder, selected, setSelected, media, filtered, handleSort, totals, current, drill, switching, setAsking, setCopying, turn, startEdit, currency, open, isCol } = t
  return (
      <div tabIndex={0} role="region" aria-label={`Tabela de ${current.title.toLowerCase()}`} className="card max-h-[75dvh] overflow-auto">
        <table className="w-full border-separate border-spacing-0 text-sm">
          <thead>
            <tr>
              <Th align="left" field="name" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>
                {current.title.slice(0, -1) || 'Nome'}
              </Th>
              {isCol('bid') && <Th field="bid" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>Orçamento / Lance</Th>}
              {isCol('spend') && <Th field="spend" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>Gasto</Th>}
              {isCol('sales') && <Th field="approvedOrders" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>Vendas</Th>}
              {isCol('pendingSales') && <Th field="pendingOrders" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>Vendas Pend.</Th>}
              {isCol('refusedSales') && <Th field="refusedOrders" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>Recusadas</Th>}
              {isCol('revenue') && <Th field="revenue" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>Faturamento</Th>}
              {isCol('profit') && <Th field="profit" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>Lucro</Th>}
              {isCol('roas') && <Th field="roas" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>ROAS</Th>}
              {isCol('margin') && <Th field="margin" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>Margem</Th>}
              {isCol('cpa') && <Th field="cpa" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>CPA</Th>}
              {isCol('arpu') && <Th field="arpu" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>ARPU</Th>}
              {isCol('costPerIc') && <Th field="costPerIc" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>Custo por IC</Th>}
              {isCol('cpc') && <Th field="cpc" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>CPC</Th>}
              {isCol('ctr') && <Th field="ctr" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>CTR</Th>}
              {isCol('cpm') && <Th field="cpm" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>CPM</Th>}
              {isCol('impressions') && <Th field="impressions" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>Impressões</Th>}
              {isCol('frequency') && <Th field="frequency" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>Frequência</Th>}
              {isCol('assisted') && <Th field="assisted" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>Assistiu</Th>}
              {isCol('clicks') && <Th field="clicks" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>Cliques no link</Th>}
              {isCol('visits') && <Th field="visits" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>Visitas</Th>}
              {isCol('ic') && <Th field="ic" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>IC</Th>}
              {isCol('connect') && <Th field="connect" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>Connect</Th>}
              {isCol('conversion') && <Th field="conversion" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>Conv.</Th>}
              {isCol('icRate') && <Th field="icRate" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>IC.Check</Th>}
              {isCol('id') && <Th field="id" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>ID</Th>}
              {isCol('campaignId') && <Th field="campaignId" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>ID Campanha</Th>}
              {isCol('adsetId') && <Th field="adsetId" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>ID Conjunto</Th>}
              {isCol('adId') && <Th field="adId" sortField={sortField} sortOrder={sortOrder} onSort={handleSort}>ID Anúncio</Th>}
              {isCol('verdict') && <Th field="verdict">Veredito</Th>}
            </tr>
          </thead>
          <tbody>
            {filtered.map((r) => {
              const v = verdict(r)
              const on = String(r.ownStatus || r.status) === 'ACTIVE'
              const live = level === 'account' || r.status === 'ACTIVE'
              return (
                <tr
                  key={r.id}
                  onClick={() => drill(r)}
                  className={`group ${childLevel(level) ? 'cursor-pointer' : ''} ${live ? '' : 'text-muted [&>td:not(:first-child)]:opacity-60'}`}
                >
                  <td className="sticky left-0 z-10 border-b border-line/60 bg-panel px-4 py-2.5 group-hover:bg-panel-2">
                    <div className="flex min-w-[220px] max-w-[260px] items-center gap-2 sm:min-w-[300px] sm:max-w-[360px] md:min-w-[420px] md:max-w-[520px] md:gap-2.5 lg:min-w-[460px] lg:max-w-[560px]">
                      {level !== 'account' && <input type="checkbox" checked={selected.has(r.id)} onClick={(e) => e.stopPropagation()} onChange={(e) => setSelected((s) => { const n = new Set(s); if (e.target.checked) n.add(r.id); else n.delete(r.id); return n })} aria-label={`Selecionar ${r.name}`} className="h-4 w-4 shrink-0" />}
                      {level === 'account' ? <span className={`h-2 w-2 shrink-0 rounded-full ${r.status === 'ACTIVE' ? 'bg-good' : 'bg-line'}`} /> : (
                        <Power on={on} live={live} busy={switching.has(r.id)} locked={['ARCHIVED', 'DELETED'].includes(r.status ?? '') || !r.ownStatus} name={r.name} onToggle={() => (on ? void turn(r, false) : setAsking(r))} />
                      )}
                      <div className="min-w-0 flex-1">
                        {childLevel(level)
                          ? <button type="button" className="block w-full whitespace-normal break-words [overflow-wrap:anywhere] text-left font-medium leading-snug hover:underline" title={r.name}>{r.name}</button>
                          : <button type="button" onClick={() => open(r)} className="block w-full whitespace-normal break-words [overflow-wrap:anywhere] text-left font-medium leading-snug hover:underline" title={r.name}>{r.name}</button>}
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs">
                          <span className={live && level !== 'account' ? 'text-good' : 'text-muted'}>{switching.has(r.id) ? 'Salvando...' : statusLabel(r.status)}</span>
                          {level !== 'account' && r.accountName && (
                            <span className="inline-flex max-w-[220px] items-center truncate rounded bg-ink/80 px-1.5 py-0.5 text-[11px] text-muted" title={`Conta: ${r.accountName}`}>
                              {r.accountName}
                            </span>
                          )}
                          {Number(r.refusedOrders || 0) > 0 && (
                            <span className="inline-flex items-center rounded bg-warn/15 px-1.5 py-0.5 text-[11px] font-medium text-warn" title={`Tentativas recusadas no checkout (${money(r.refusedRevenue, currency)}) — indica interesse no anúncio`}>
                              {num(r.refusedOrders)} {Number(r.refusedOrders) === 1 ? 'recusada' : 'recusadas'}
                            </span>
                          )}
                        </div>
                      </div>
                      {level !== 'account' && (
                        <button type="button" onClick={(e) => { e.stopPropagation(); open(r) }} aria-label={`Ver criativo de ${r.name}`} title={Number(media[r.id]?.total) > 1 ? `${media[r.id].total} anúncios. Clique para ver` : 'Ver criativo'} className="relative shrink-0">
                          <Thumb media={media[r.id] ?? null} small className="h-10 w-10 rounded-md border border-line" />
                          {Number(media[r.id]?.total) > 1 && <span className="absolute -bottom-1 -right-1.5 rounded-full bg-accent px-1.5 text-[11px] font-medium leading-4 tabular-nums text-white">{media[r.id].total}</span>}
                        </button>
                      )}
                      {level !== 'account' && (
                        <div className="hidden shrink-0 items-center gap-0.5 md:flex">
                          {(level === 'campaign' || level === 'adset') && <button type="button" onClick={(e) => { e.stopPropagation(); setCopying(r) }} aria-label={`Duplicar ${r.name}`} title="Duplicar" disabled={['ARCHIVED', 'DELETED'].includes(r.status ?? '')} className="grid h-8 w-8 place-items-center rounded-md text-muted hover:bg-ink hover:text-fg disabled:opacity-40"><Icon name="copy" /></button>}
                          <button type="button" onClick={(e) => { e.stopPropagation(); open(r) }} aria-label={`Ver anúncio de ${r.name}`} title="Ver anúncio" className="grid h-8 w-8 place-items-center rounded-md text-muted hover:bg-ink hover:text-fg"><Icon name="eye" /></button>
                        </div>
                      )}
                    </div>
                  </td>
                  {isCol('bid') && <Td muted={Number(r.bidAmount || r.budget || 0) <= 0}>{bidOrBudgetLabel(r, r.accountCurrency || currency, (level === 'campaign' || level === 'adset') && r.ownStatus ? (kind) => startEdit(r, kind) : undefined)}</Td>}
                  {isCol('spend') && <Td>{money(r.spend, currency)}</Td>}
                  {isCol('sales') && <Td>{num(r.approvedOrders)}</Td>}
                  {isCol('pendingSales') && <Td cls={r.pendingOrders > 0 ? 'text-warn' : ''}>{num(r.pendingOrders)}</Td>}
                  {isCol('refusedSales') && (
                    <td
                      className={`whitespace-nowrap border-b border-line/60 px-4 py-2.5 text-right group-hover:bg-panel-2 ${Number(r.refusedOrders || 0) > 0 ? 'font-medium text-warn' : ''}`}
                      title={Number(r.refusedOrders || 0) > 0 ? `Tentativas recusadas (${money(r.refusedRevenue, currency)}) — não entra no lucro` : undefined}
                    >
                      {num(r.refusedOrders)}
                    </td>
                  )}
                  {isCol('revenue') && <Td>{money(r.revenue, currency)}</Td>}
                  {isCol('profit') && <Td cls={r.profit >= 0 ? 'text-good' : 'text-bad'}>{money(r.profit, currency)}</Td>}
                  {isCol('roas') && <Td cls={metricClass('roas', r.roas)}>{ratio(r.roas)}</Td>}
                  {isCol('margin') && <Td cls={r.margin != null && r.margin >= 0 ? 'text-good' : 'text-bad'}>{pct(r.margin)}</Td>}
                  {isCol('cpa') && <Td>{r.cpa == null ? '-' : money(r.cpa, currency)}</Td>}
                  {isCol('arpu') && <Td>{r.arpu == null ? '-' : money(r.arpu, currency)}</Td>}
                  {isCol('costPerIc') && <Td>{r.costPerIc == null ? '-' : money(r.costPerIc, currency)}</Td>}
                  {isCol('cpc') && <Td cls={metricClass('cpc', r.cpc)}>{r.cpc == null ? '-' : money(r.cpc, currency)}</Td>}
                  {isCol('ctr') && <Td cls={metricClass('ctr', r.ctr)}>{pct(r.ctr)}</Td>}
                  {isCol('cpm') && <Td>{r.cpm == null ? '-' : money(r.cpm, currency)}</Td>}
                  {isCol('impressions') && <Td>{num(r.impressions)}</Td>}
                  {isCol('frequency') && <Td cls={(r.frequency ?? 0) > 2.5 ? 'font-semibold text-bad' : ''}>{r.frequency == null ? '-' : decimal(r.frequency, 2)}</Td>}
                  {isCol('assisted') && <Td muted={!r.assisted}>{num(r.assisted)}</Td>}
                  {isCol('clicks') && <Td>{num(r.clicks)}</Td>}
                  {isCol('visits') && <Td>{num(r.visits)}</Td>}
                  {isCol('ic') && <Td>{num(r.ic)}</Td>}
                  {isCol('connect') && <Td cls={metricClass('connect', r.connect)}>{pct(r.connect)}</Td>}
                  {isCol('conversion') && <Td cls={metricClass('conversion', r.conversion)}>{pct(r.conversion)}</Td>}
                  {isCol('icRate') && <Td cls={metricClass('icRate', r.icRate)}>{pct(r.icRate)}</Td>}
                  {isCol('id') && <Td muted><span className="font-mono text-xs">{r.id}</span></Td>}
                  {isCol('campaignId') && <Td muted><span className="font-mono text-xs">{r.campaignId || '-'}</span></Td>}
                  {isCol('adsetId') && <Td muted><span className="font-mono text-xs">{r.adsetId || '-'}</span></Td>}
                  {isCol('adId') && <Td muted><span className="font-mono text-xs">{r.adId || '-'}</span></Td>}
                  {isCol('verdict') && <Td cls={v.cls}>{v.label}</Td>}
                </tr>
              )
            })}
          </tbody>
          <tfoot className="sticky bottom-0 z-20 font-semibold">
            <tr className="[&>td]:border-b-0 [&>td]:border-t [&>td]:border-line [&>td]:bg-panel-2">
              <td className="sticky left-0 z-10 px-4 py-2.5">Total</td>
              {isCol('bid') && <Td muted>-</Td>}
              {isCol('spend') && <Td>{money(totals.spend, currency)}</Td>}
              {isCol('sales') && <Td>{num(totals.sales)}</Td>}
              {isCol('pendingSales') && <Td>{num(totals.pending)}</Td>}
              {isCol('refusedSales') && <Td cls={totals.refused > 0 ? 'text-warn' : ''}>{num(totals.refused)}</Td>}
              {isCol('revenue') && <Td>{money(totals.revenue, currency)}</Td>}
              {isCol('profit') && <Td cls={totals.profit >= 0 ? 'text-good' : 'text-bad'}>{money(totals.profit, currency)}</Td>}
              {isCol('roas') && <Td cls={metricClass('roas', totals.spend > 0 ? totals.revenue / totals.spend : null)}>{totals.spend > 0 ? ratio(totals.revenue / totals.spend) : '-'}</Td>}
              {isCol('margin') && <Td>{totals.revenue > 0 ? pct(totals.profit / totals.revenue) : '-'}</Td>}
              {isCol('cpa') && <Td>{totals.sales > 0 ? money(Math.round(totals.spend / totals.sales), currency) : '-'}</Td>}
              {isCol('arpu') && <Td>{totals.visits > 0 ? money(Math.round(totals.revenue / totals.visits), currency) : totals.sales > 0 ? money(Math.round(totals.revenue / totals.sales), currency) : '-'}</Td>}
              {isCol('costPerIc') && <Td>{totals.ic > 0 ? money(Math.round(totals.spend / totals.ic), currency) : '-'}</Td>}
              {isCol('cpc') && <Td cls={metricClass('cpc', totals.clicks > 0 ? Math.round(totals.spend / totals.clicks) : null)}>{totals.clicks > 0 ? money(Math.round(totals.spend / totals.clicks), currency) : '-'}</Td>}
              {isCol('ctr') && <Td cls={metricClass('ctr', totals.impressions > 0 ? totals.clicks / totals.impressions : null)}>{totals.impressions > 0 ? pct(totals.clicks / totals.impressions) : '-'}</Td>}
              {isCol('cpm') && <Td>{totals.impressions > 0 ? money(Math.round((totals.spend / totals.impressions) * 1000), currency) : '-'}</Td>}
              {isCol('impressions') && <Td>{num(totals.impressions)}</Td>}
              {isCol('frequency') && <Td cls={totals.reach > 0 && totals.impressions / totals.reach > 2.5 ? 'font-semibold text-bad' : ''}>{totals.reach > 0 ? decimal(totals.impressions / totals.reach, 2) : '-'}</Td>}
              {isCol('assisted') && <Td>{num(totals.assisted)}</Td>}
              {isCol('clicks') && <Td>{num(totals.clicks)}</Td>}
              {isCol('visits') && <Td>{num(totals.visits)}</Td>}
              {isCol('ic') && <Td>{num(totals.ic)}</Td>}
              {isCol('connect') && <Td cls={metricClass('connect', totals.clicks > 0 ? totals.visits / totals.clicks : null)}>{totals.clicks > 0 ? pct(totals.visits / totals.clicks) : '-'}</Td>}
              {isCol('conversion') && <Td cls={metricClass('conversion', totals.ic > 0 ? totals.sales / totals.ic : null)}>{totals.ic > 0 ? pct(totals.sales / totals.ic) : '-'}</Td>}
              {isCol('icRate') && <Td cls={metricClass('icRate', totals.visits > 0 ? totals.ic / totals.visits : null)}>{totals.visits > 0 ? pct(totals.ic / totals.visits) : '-'}</Td>}
              {isCol('id') && <Td muted>-</Td>}
              {isCol('campaignId') && <Td muted>-</Td>}
              {isCol('adsetId') && <Td muted>-</Td>}
              {isCol('adId') && <Td muted>-</Td>}
              {isCol('verdict') && <Td muted>-</Td>}
            </tr>
          </tfoot>
        </table>
      </div>
  )
}
