/** Os indicadores de tráfego usam cliques no link, como na tabela da Meta.
 * Cliques totais (reações, expansão de foto etc.) ficam disponíveis separadamente.
 */
export function adClickMetrics(row: { clicks?: unknown; link_clicks?: unknown; impressions?: unknown; spend?: unknown } | null | undefined) {
  const clicks = Number(row?.link_clicks) || 0
  const impressions = Number(row?.impressions) || 0
  const spend = Number(row?.spend) || 0
  return {
    clicks,
    totalClicks: Number(row?.clicks) || 0,
    cpc: clicks > 0 ? Math.round(spend / clicks) : null,
    ctr: impressions > 0 ? clicks / impressions : null,
  }
}
