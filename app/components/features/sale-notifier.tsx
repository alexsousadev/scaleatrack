'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { DEFAULT_SETTINGS, type NotificationSettings } from '@/lib/notifications/notification-settings'
import { playSound, unlockAudio } from '@/lib/notifications/sale-sound'
import Icon from '../ui/icons'
import { isPrivate } from './private-mode'
import { usePanel } from '../ui/ui'

type Notice = { id: number; dashboard_id: string; kind: string; title: string; body: string; silent?: boolean }

export function NoticeCard({ notice, onClose }: { notice: Pick<Notice, 'kind' | 'title' | 'body'>; onClose?: () => void }) {
  const bad = notice.kind === 'refund'
  return (
    <div className="flex items-start gap-3 rounded-lg border border-line bg-panel-2 p-3 text-sm">
      <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full ${bad ? 'bg-bad/15 text-bad' : notice.kind === 'sale' ? 'bg-good/15 text-good' : 'bg-brand/15 text-brand'}`}>
        <Icon name={bad ? 'down' : notice.kind === 'summary' ? 'chart' : notice.kind === 'rule' ? 'rules' : 'money'} className="h-[18px] w-[18px]" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{notice.title}</p>
        {notice.body && <p className="break-words text-muted">{notice.body}</p>}
      </div>
      {onClose && <button onClick={onClose} aria-label="Fechar aviso" className="-m-1 p-2 text-muted hover:text-fg"><Icon name="close" /></button>}
    </div>
  )
}

/** Consulta os avisos de todas as operacoes a cada 30s (so a aba lider, visivel) enquanto o painel estiver aberto. */
export default function SaleNotifier() {
  const { setDashboardId } = usePanel()
  const [notices, setNotices] = useState<Notice[]>([])
  const settings = useRef<NotificationSettings>(DEFAULT_SETTINGS)
  const cursor = useRef<number | null>(null)

  useEffect(() => {
    const timers = new Set<number>()
    let busy = false
    let lead = false
    let last = 0
    let release: (() => void) | null = null
    let abort: AbortController | null = null
    const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('scaletrack-notices')
    const visible = () => document.visibilityState === 'visible'
    const loadSettings = () => fetch('/api/notifications/settings').then((r) => r.json()).then((j) => { if (j.settings) settings.current = j.settings }).catch(() => {})

    // Mostra os avisos (da consulta desta aba ou repassados pela aba lider).
    const show = (all: Notice[]) => {
      // Aviso silencioso (horario de silencio, push desligado) nao aparece nem toca, mas atualiza as telas.
      if (all.some((n) => n.kind === 'sale' || n.kind === 'refund')) window.dispatchEvent(new Event('scaletrack:sale'))
      if (all.some((n) => n.kind === 'rule')) window.dispatchEvent(new Event('scaletrack:meta-sync'))
      // Produto novo ainda nao esta na lista de nomes: com o olho ligado, o aviso mostra so o valor.
      const items = all.filter((n) => !n.silent).map((n) => (isPrivate() && n.kind !== 'summary' ? { ...n, body: '' } : n))
      if (!items.length) return
      setNotices((list) => [...list, ...items].slice(-4))
      const timer = window.setTimeout(() => {
        timers.delete(timer)
        setNotices((list) => list.filter((n) => !items.some((i) => i.id === n.id)))
      }, 12000)
      timers.add(timer)
      if (items.some((n) => n.kind === 'sale')) soundOnce(items[items.length - 1].id, settings.current)
    }

    const check = async () => {
      if (busy || !lead || !visible()) return
      busy = true
      last = Date.now()
      try {
        const res = await fetch(`/api/notifications${cursor.current == null ? '' : `?after=${cursor.current}`}`)
        if (!res.ok) return
        const j = await res.json()
        cursor.current = j.cursor
        const items: Notice[] = j.items || []
        if (items.length) channel?.postMessage({ cursor: j.cursor, items })
        show(items)
      } catch {} finally {
        busy = false
      }
    }

    // So a aba lider (visivel, dona do lock) consulta; as outras recebem pelo canal.
    const claim = () => {
      if (abort || !visible()) return
      if (!navigator.locks) { lead = true; void check(); return }
      const controller = new AbortController()
      abort = controller
      navigator.locks.request('scaletrack-notifier-leader', { signal: controller.signal }, () => new Promise<void>((resolve) => {
        lead = true
        release = resolve
        void check()
      })).catch(() => {})
    }
    const yieldLead = () => {
      lead = false
      abort?.abort()
      abort = null
      release?.()
      release = null
    }
    const onVisibility = () => { if (visible()) claim(); else yieldLead() }
    const onFocus = () => { if (lead && Date.now() - last > 5000) void check() }
    const onMessage = (e: MessageEvent) => {
      if (lead) return
      cursor.current = e.data.cursor
      show(e.data.items)
    }

    loadSettings()
    claim()
    const poll = window.setInterval(() => { void check() }, 30000)
    const onChange = () => { loadSettings() }
    channel?.addEventListener('message', onMessage)
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('scaletrack:notification-settings', onChange)
    window.addEventListener('focus', onFocus)
    window.addEventListener('pointerdown', unlockAudio)
    window.addEventListener('keydown', unlockAudio)
    return () => {
      yieldLead()
      window.clearInterval(poll)
      timers.forEach((t) => window.clearTimeout(t))
      channel?.removeEventListener('message', onMessage)
      channel?.close()
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('scaletrack:notification-settings', onChange)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('pointerdown', unlockAudio)
      window.removeEventListener('keydown', unlockAudio)
    }
  }, [])

  return (
    <div aria-live="polite" className="fixed inset-x-4 bottom-20 z-40 space-y-2 sm:left-auto sm:w-96 md:bottom-6 md:right-6">
      {notices.map((n) => (
        <div key={n.id} className="relative rounded-lg shadow-[0_12px_32px_rgba(0,0,0,0.45)]">
          <NoticeCard notice={n} onClose={() => setNotices((list) => list.filter((x) => x.id !== n.id))} />
          <Link href={n.kind === 'summary' ? '/dashboard' : n.kind === 'rule' ? '/regras' : '/pedidos'} onClick={() => setDashboardId(n.dashboard_id)} aria-label={`Abrir: ${n.title}`} className="absolute inset-y-0 left-0 right-12 rounded-lg" />
        </div>
      ))}
    </div>
  )
}

/** Com o painel aberto em varias abas, so uma toca. */
async function soundOnce(id: number, s: NotificationSettings) {
  const play = async () => {
    if (Number(localStorage.getItem('scaletrack_sound')) >= id) return
    localStorage.setItem('scaletrack_sound', String(id))
    await playSound(s.sound, s.volume)
  }
  if (navigator.locks) await navigator.locks.request('scaletrack-sound', play)
  else await play()
}
