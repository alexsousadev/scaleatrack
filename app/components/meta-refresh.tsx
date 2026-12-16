'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Icon from './icons'
import { usePanel } from './ui'

const lastRunKey = (dashboardId: string) => `scaletrack_meta_sync_${dashboardId}`
function readLastRun(dashboardId: string) {
  try { return Number(localStorage.getItem(lastRunKey(dashboardId))) || 0 } catch { return 0 }
}

export default function MetaRefresh() {
  const { dashboardId, from, to } = usePanel()
  const [minutes, setMinutes] = useState(15)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [attention, setAttention] = useState(false)
  /** Avisos que pedem acao aparecem abaixo do cabecalho, com espaco pra ler. */
  const [notice, setNotice] = useState('')
  const [lastSync, setLastSync] = useState('')
  const running = useRef(false)
  const generation = useRef(0)

  useEffect(() => {
    generation.current += 1
    setMessage('')
    const last = readLastRun(dashboardId)
    setLastSync(last ? `Meta às ${new Date(last).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : '')
  }, [dashboardId])

  const refresh = useCallback(async () => {
    if (!dashboardId || running.current) return
    running.current = true
    try { localStorage.setItem(lastRunKey(dashboardId), String(Date.now())) } catch {}
    setBusy(true)
    setMessage('')
    const current = generation.current
    try {
      const today = Date.now()
      const start = Math.min(Date.parse(from) || today, Date.parse(to) || today)
      const days = Math.min(90, Math.max(3, Math.ceil((today - start) / 864e5) + 1))
      const res = await fetch('/api/integrations/sync-meta', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dashboardId, days }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Falha ao sincronizar. Tente novamente.')
      if (current !== generation.current) return
      window.dispatchEvent(new Event('scaletrack:meta-sync'))
      const failures = (data.results || []).filter((r: any) => r.error || r.balanceError)
      const time = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
      const parts: string[] = []
      if (!data.accounts) parts.push('Nenhuma conta ativa. Ative as contas em Integrações.')
      if (failures.length) {
        parts.push(`${failures.length} conta(s) com falha: ${failures.map((r: any) => `${r.name || r.account}: ${r.error || r.balanceError}`).join(' • ')}.`)
      }
      const inactive = data.inactiveAccounts || []
      if (inactive.length) {
        parts.push(`Contas desativadas com campanhas rodando: ${inactive.map((a: any) => `${a.name || a.account} (${a.activeCampaigns})`).join(', ')}. Ative em Integrações para acompanhar.`)
      }
      if (data.warnings?.length) parts.push(`Avisos da Meta: ${data.warnings.join(' • ')}`)
      setNotice(parts.join(' '))
      setAttention(failures.length > 0)
      setMessage(failures.length ? `Parcial às ${time}` : `Meta às ${time}`)
    } catch (error) {
      if (current === generation.current) {
        setAttention(true)
        setMessage('Falhou')
        setNotice(error instanceof Error ? error.message : 'Falha ao sincronizar. Tente novamente.')
      }
    } finally {
      running.current = false
      setBusy(false)
    }
  }, [dashboardId, from, to])

  // Sincroniza ao abrir o painel e ao voltar pra aba, sem esperar o primeiro intervalo.
  // O horario fica no navegador: recarregar a pagina ou abrir outra aba nao gasta o limite de consultas da Meta.
  useEffect(() => {
    if (!minutes || !dashboardId) return
    const refreshIfDue = () => {
      if (document.visibilityState === 'visible' && Date.now() - readLastRun(dashboardId) >= minutes * 60000) void refresh()
    }
    refreshIfDue()
    const timer = window.setInterval(refreshIfDue, 15000)
    document.addEventListener('visibilitychange', refreshIfDue)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refreshIfDue)
    }
  }, [minutes, refresh, dashboardId])

  return (
    <div className="flex items-center gap-2">
      <select aria-label="Atualização automática" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} className="field hidden lg:block">
        <option value={0}>Manual</option>
        <option value={5}>A cada 5 min</option>
        <option value={15}>A cada 15 min</option>
        <option value={30}>A cada 30 min</option>
      </select>
      <button onClick={() => void refresh()} disabled={busy || !dashboardId} className="btn h-11 md:h-11" title="Busca campanhas e gastos na Meta">
        <Icon name="refresh" className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} />
        <span className="text-left leading-tight">
          Atualizar
          <span role="status" className={`block text-xs font-normal ${attention && !busy ? 'text-warn' : 'text-muted'}`}>{busy ? 'Buscando...' : message || lastSync || 'Meta Ads'}</span>
        </span>
      </button>
      {notice && createPortal(
        <div role="alert" className="mb-5 flex items-start gap-3 rounded-lg border border-warn/40 bg-warn/10 px-4 py-3 text-sm">
          <Icon name="alert" className="mt-0.5 h-4 w-4 text-warn" />
          <p className="min-w-0 flex-1 break-words">{notice}</p>
          <button onClick={() => setNotice('')} aria-label="Dispensar aviso" className="-m-2 p-2 text-muted hover:text-fg"><Icon name="close" /></button>
        </div>, document.getElementById('panel-notices')!)}
    </div>
  )
}
