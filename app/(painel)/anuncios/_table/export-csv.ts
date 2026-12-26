import type { AdRow } from './types'
import { toCsv } from '@/lib/csv'
import { LevelId, ColumnKey } from './columns'
import { verdict } from './helpers'

export function exportCsvFile(level: LevelId, visibleColumns: ColumnKey[], filtered: AdRow[]) {
    const headers = ['nome', ...(level !== 'account' ? ['conta'] : []), 'status', ...visibleColumns]
    const body = filtered.map((r) => {
      const line: (string | number)[] = [r.name, ...(level !== 'account' ? [r.accountName || ''] : []), r.status || '']
      visibleColumns.forEach((k) => {
        switch (k) {
          case 'bid':
            line.push(r.bidAmount ? (r.bidAmount / 100).toFixed(2) : (Number(r.budget || 0) / 100).toFixed(2))
            break
          case 'spend':
            line.push((Number(r.spend || 0) / 100).toFixed(2))
            break
          case 'sales':
            line.push(r.approvedOrders || 0)
            break
          case 'pendingSales':
            line.push(r.pendingOrders || 0)
            break
          case 'refusedSales':
            line.push(r.refusedOrders || 0)
            break
          case 'revenue':
            line.push((Number(r.revenue || 0) / 100).toFixed(2))
            break
          case 'profit':
            line.push((Number(r.profit || 0) / 100).toFixed(2))
            break
          case 'roas':
            line.push(r.roas == null ? '' : r.roas.toFixed(2))
            break
          case 'margin':
            line.push(r.margin == null ? '' : (r.margin * 100).toFixed(2))
            break
          case 'cpa':
            line.push(r.cpa == null ? '' : (Number(r.cpa) / 100).toFixed(2))
            break
          case 'arpu':
            line.push(r.arpu == null ? '' : (Number(r.arpu) / 100).toFixed(2))
            break
          case 'costPerIc':
            line.push(r.costPerIc == null ? '' : (Number(r.costPerIc) / 100).toFixed(2))
            break
          case 'cpc':
            line.push(r.cpc == null ? '' : (Number(r.cpc) / 100).toFixed(2))
            break
          case 'ctr':
            line.push(r.ctr == null ? '' : (r.ctr * 100).toFixed(2))
            break
          case 'cpm':
            line.push(r.cpm == null ? '' : (Number(r.cpm) / 100).toFixed(2))
            break
          case 'frequency':
            line.push(r.frequency == null ? '' : r.frequency.toFixed(2))
            break
          case 'assisted':
            line.push(r.assisted || 0)
            break
          case 'impressions':
            line.push(r.impressions || 0)
            break
          case 'clicks':
            line.push(r.clicks || 0)
            break
          case 'visits':
            line.push(r.visits || 0)
            break
          case 'ic':
            line.push(r.ic || 0)
            break
          case 'connect':
          case 'conversion':
          case 'icRate':
            line.push(r[k] == null ? '' : (r[k] * 100).toFixed(2))
            break
          case 'id':
            line.push(r.id || '')
            break
          case 'campaignId':
            line.push(r.campaignId || '')
            break
          case 'adsetId':
            line.push(r.adsetId || '')
            break
          case 'adId':
            line.push(r.adId || '')
            break
          case 'verdict':
            line.push(verdict(r).label)
            break
          default:
            line.push('')
        }
      })
      return line
    })
    const csv = toCsv([headers, ...body])
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${level}.csv`
    a.click()
    URL.revokeObjectURL(url)
}
