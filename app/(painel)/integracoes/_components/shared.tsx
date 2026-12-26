import { useState } from 'react'

export function Panel({ title, actions, children, footer }: { title: string; actions?: React.ReactNode; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 md:px-5 border-b border-line">
        <h2 className="text-sm font-semibold">{title}</h2>
        {actions}
      </div>
      {children}
      {footer && <div className="border-t border-line px-4 md:px-4 py-2.5 text-xs text-muted">{footer}</div>}
    </section>
  )
}

export function CopyButton({ text, label = 'Copiar' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false)
  return (
    <button
      onClick={() => {
        navigator.clipboard.writeText(text)
        setDone(true)
        setTimeout(() => setDone(false), 1400)
      }}
      className="btn"
    >
      {done ? 'Copiado' : label}
    </button>
  )
}

export function Badge({ children, muted }: { children: React.ReactNode; muted?: boolean }) {
  return <span className={`tag ${muted ? 'bg-panel-2 text-muted' : 'bg-good/15 text-good'}`}>{children}</span>
}

export function UrlBox({ label, url }: { label: string; url: string }) {
  return (
    <div>
      <div className="mb-1.5 text-xs text-muted">{label.replace('padrao', 'do webhook').replace('recorrencia', 'recorrência')}</div>
      <div className="flex items-center gap-2 rounded-lg border border-line bg-ink p-2 pl-3">
        <code className="min-w-0 flex-1 truncate text-xs" title={url}>{url}</code><CopyButton text={url} />
      </div>
    </div>
  )
}

export function Tile({ children, className }: { children: React.ReactNode; className: string }) {
  return <span aria-hidden="true" className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl font-semibold ${className}`}>{children}</span>
}

export function Info({ label, value }: { label: string; value: string }) {
  return <div><div className="mb-2 text-xs text-muted">{label}</div><div className="text-sm text-fg">{value}</div></div>
}

/** O banco grava "AAAA-MM-DD HH:MM:SS" em UTC, sem o Z. */

export function formatDateTime(value: string) {
  const date = new Date(value.includes('T') ? value : `${value.replace(' ', 'T')}Z`)
  return date.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
}
