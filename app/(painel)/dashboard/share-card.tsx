'use client'

import { createPortal } from 'react-dom'
import Icon from '../../components/ui/icons'
import { money, ratio } from '../../components/ui/ui'

const fmtDay = (d: string) => (d && d.length >= 10 ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : '')

function draw(data: any, from: string, to: string, currency: string) {
  const W = 1080, H = 1080
  const canvas = document.createElement('canvas')
  canvas.width = W; canvas.height = H
  const c = canvas.getContext('2d')!
  const font = 'system-ui, -apple-system, "Segoe UI", sans-serif'
  c.fillStyle = '#0b0d12'; c.fillRect(0, 0, W, H)
  c.fillStyle = '#12151c'; c.beginPath(); c.roundRect(40, 40, W - 80, H - 80, 32); c.fill()

  c.fillStyle = '#9aa3b2'; c.font = `500 30px ${font}`; c.textAlign = 'left'
  c.fillText(`Resultado · ${fmtDay(from)} a ${fmtDay(to)}`, 90, 120)

  const profit = Number(data.profit) || 0
  const cells: [string, string, string][] = [
    ['Faturamento', money(data.revenue, currency), '#e8ecf3'],
    ['Lucro', money(profit, currency), profit >= 0 ? '#3ddc97' : '#ff6b6b'],
    ['ROAS', data.roas == null ? '—' : `${ratio(data.roas)}x`, '#e8ecf3'],
    ['Vendas', String(data.ordersCount?.approved || 0), '#e8ecf3'],
  ]
  cells.forEach(([label, value, color], i) => {
    const x = 90 + (i % 2) * 470, y = 190 + Math.floor(i / 2) * 170
    c.fillStyle = '#9aa3b2'; c.font = `500 28px ${font}`; c.fillText(label, x, y)
    c.fillStyle = color; c.font = `700 62px ${font}`; c.fillText(value, x, y + 74, 440)
  })

  const rows: { day: string; revenue: number }[] = (data.byDay || []).map((r: any) => ({ day: String(r.day), revenue: Number(r.revenue) || 0 }))
  const box = { x: 90, y: 560, w: W - 180, h: 360 }
  if (rows.length > 1 && rows.some((r) => r.revenue > 0)) {
    const max = Math.max(...rows.map((r) => r.revenue)) || 1
    const px = (i: number) => box.x + (i / (rows.length - 1)) * box.w
    const py = (v: number) => box.y + box.h - (v / max) * box.h
    c.strokeStyle = '#242a36'; c.lineWidth = 2
    for (let g = 0; g <= 3; g++) { const y = box.y + (g / 3) * box.h; c.beginPath(); c.moveTo(box.x, y); c.lineTo(box.x + box.w, y); c.stroke() }
    const area = new Path2D()
    area.moveTo(px(0), box.y + box.h); rows.forEach((r, i) => area.lineTo(px(i), py(r.revenue))); area.lineTo(px(rows.length - 1), box.y + box.h); area.closePath()
    const grad = c.createLinearGradient(0, box.y, 0, box.y + box.h)
    grad.addColorStop(0, 'rgba(99,102,241,0.35)'); grad.addColorStop(1, 'rgba(99,102,241,0)')
    c.fillStyle = grad; c.fill(area)
    c.strokeStyle = '#818cf8'; c.lineWidth = 5; c.lineJoin = 'round'; c.beginPath()
    rows.forEach((r, i) => (i ? c.lineTo(px(i), py(r.revenue)) : c.moveTo(px(i), py(r.revenue)))); c.stroke()
    c.fillStyle = '#9aa3b2'; c.font = `500 24px ${font}`
    c.textAlign = 'left'; c.fillText(fmtDay(rows[0].day), box.x, box.y + box.h + 40)
    c.textAlign = 'right'; c.fillText(fmtDay(rows[rows.length - 1].day), box.x + box.w, box.y + box.h + 40)
  } else {
    c.fillStyle = '#9aa3b2'; c.font = `500 28px ${font}`; c.textAlign = 'center'
    c.fillText('Faturamento por dia disponível a partir de 2 dias', W / 2, box.y + box.h / 2)
  }
  c.textAlign = 'left'; c.fillStyle = '#9aa3b2'; c.font = `500 26px ${font}`; c.fillText('Faturamento por dia', 90, 535)
  return canvas.toDataURL('image/png')
}

export default function ShareCard({ data, from, to, currency }: { data: any; from: string; to: string; currency: string }) {
  const host = typeof document === 'undefined' ? null : document.getElementById('header-actions')
  if (!host || !data || data.error) return null
  const save = () => {
    const a = document.createElement('a')
    a.href = draw(data, from, to, currency)
    a.download = `resultado-${from}-${to}.png`
    a.click()
  }
  return createPortal(<button onClick={save} className="btn h-11 md:h-11" aria-label="Baixar cartão PNG"><Icon name="download" /><span className="hidden sm:inline">Cartão PNG</span></button>, host)
}
