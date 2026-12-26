import Icon, { type IconName } from '../../../components/ui/icons'
import { Field } from '../../../components/ui/ui'
import { useState } from 'react'

/** Codigo base do Meta Pixel: so muda o ID. */
export const pixelCode = (id: string) => `<!-- Meta Pixel Code -->
<script>
!function(f,b,e,v,n,t,s)
{if(f.fbq)return;n=f.fbq=function(){n.callMethod?
n.callMethod.apply(n,arguments):n.queue.push(arguments)};
if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
n.queue=[];t=b.createElement(e);t.async=!0;
t.src=v;s=b.getElementsByTagName(e)[0];
s.parentNode.insertBefore(t,s)}(window, document,'script',
'https://connect.facebook.net/en_US/fbevents.js');
fbq('init', '${id}');
fbq('track', 'PageView');
</script>
<noscript><img height="1" width="1" style="display:none"
src="https://www.facebook.com/tr?id=${id}&ev=PageView&noscript=1"/></noscript>
<!-- End Meta Pixel Code -->`

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false)
  return (
    <button type="button" onClick={() => { void navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1400) }}
            className={`btn h-8 shrink-0 px-2.5 text-xs transition-colors ${done ? 'border-good/50 text-good' : ''}`}>
      <Icon name={done ? 'check' : 'copy'} className="h-3.5 w-3.5" />{done ? 'Copiado' : label}
    </button>
  )
}

/** ID, codigo do <head> e token da API de Conversoes do pixel escolhido. */
export function PixelKit({ id }: { id: string }) {
  const [open, setOpen] = useState(false)
  const code = pixelCode(id)
  return (
    <div className="divide-y divide-line rounded-lg border border-line bg-ink/40 text-sm">
      <div className="flex items-center gap-3 px-3 py-2.5">
        <span className="min-w-0 flex-1"><span className="block text-xs text-muted">ID do pixel · no checkout, desligue o evento de compra (a compra vai pela API)</span><span className="block truncate font-mono tabular-nums">{id}</span></span>
        <CopyButton text={id} label="Copiar ID" />
      </div>
      <div className="px-3 py-2.5">
        <div className="flex items-center gap-3">
          <span className="min-w-0 flex-1"><span className="block text-xs text-muted">Código do pixel · vai no &lt;head&gt; da página</span>
            <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="text-xs text-brand hover:underline">{open ? 'Esconder código' : 'Ver código'}</button></span>
          <CopyButton text={code} label="Copiar código" />
        </div>
        <div className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${open ? 'mt-2 grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}>
          <pre className="overflow-hidden rounded-md border border-line bg-ink p-3 font-mono text-[11px] leading-relaxed text-fg"><code className="block max-h-56 overflow-auto">{code}</code></pre>
        </div>
      </div>
      <div className="flex items-center gap-3 px-3 py-2.5">
        <span className="min-w-0 flex-1"><span className="block text-xs text-muted">Token da API de Conversões</span><span className="block text-xs">Gerado no Gerenciador de Eventos. Depois, cadastre em Ofertas.</span></span>
        <a href={`https://business.facebook.com/events_manager2/list/dataset/${id}/settings`} target="_blank" rel="noreferrer" className="btn h-8 shrink-0 px-2.5 text-xs">Gerar token</a>
      </div>
    </div>
  )
}

export function TreeRow({ depth, icon, thumb, name, meta, action, strong, active, onClick }: { depth: 0 | 1 | 2; icon: IconName; thumb?: string; name: string; meta?: string; action?: React.ReactNode; strong?: boolean; active?: boolean; onClick?: () => void }) {
  return (
    <div onClick={onClick} className={`group relative flex min-h-10 items-center gap-2 border-b border-line py-1.5 pr-2 transition-colors last:border-b-0 ${onClick ? 'cursor-pointer' : ''} ${active ? 'bg-brand/15 before:absolute before:inset-y-0 before:left-0 before:w-0.5 before:bg-brand' : 'hover:bg-panel-2/60'}`} style={{ paddingLeft: 10 + depth * 18 }}>
      {thumb ? <img src={thumb} alt="" className="h-7 w-7 shrink-0 rounded object-cover" /> : <Icon name={icon} className={`h-4 w-4 shrink-0 ${depth === 0 ? 'text-brand' : 'text-muted'}`} />}
      {onClick ? <button type="button" onClick={(e) => { e.stopPropagation(); onClick() }} aria-current={active ? 'true' : undefined} className={`min-w-0 flex-1 truncate text-left ${strong ? 'font-medium' : ''}`} title={name}>{name}</button>
               : <span className={`min-w-0 flex-1 truncate ${strong ? 'font-medium' : ''}`} title={name}>{name}</span>}
      {meta && <span className="shrink-0 text-xs tabular-nums text-muted">{meta}</span>}
      {/* Remover / + Criativo nao podem abrir a etapa da linha. */}
      {action && <span className="contents" onClick={(e) => e.stopPropagation()}>{action}</span>}
    </div>
  )
}

/** "+ Criativo" num conjunto: os arquivos escolhidos entram nele. */
export function AddInto({ onFiles }: { onFiles: (files: File[]) => void }) {
  return (
    <label className="btn h-7 shrink-0 cursor-pointer px-2 text-xs focus-within:border-brand">
      <Icon name="plus" className="h-3.5 w-3.5" /> Criativo
      <input type="file" multiple accept="image/*,video/*" className="sr-only" onChange={(e) => { onFiles([...(e.target.files ?? [])]); e.target.value = '' }} />
    </label>
  )
}

export const ages = (from: number) => Array.from({ length: 66 - from }, (_, i) => from + i)

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

export function Node({ name, done, muted }: { name: string; done: boolean; muted?: boolean }) {
  return <span className={`flex items-center gap-1.5 ${muted ? 'text-muted' : 'font-medium'}`}><span className="truncate" title={name}>{name || 'Sem nome'}</span>{done && <><Icon name="check" className="h-3.5 w-3.5 text-good" /><span className="sr-only">criado</span></>}</span>
}

export const list = <T,>(keys: T[], names: [T, string][]) => { const all = keys.map((k) => names.find(([x]) => x === k)?.[1] ?? String(k)); return all.length > 4 ? `${all.slice(0, 3).join(', ')} e mais ${all.length - 3}` : all.join(', ') }

export const LevelTitle = ({ icon, kind, text }: { icon: IconName; kind: string; text: string }) => (
  <div className="flex items-center gap-3">
    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-brand/15 text-brand"><Icon name={icon} className="h-[18px] w-[18px]" /></span>
    <span className="min-w-0"><span className="block text-xs uppercase tracking-wide text-muted">{kind}</span><span className="block truncate text-lg font-semibold">{text}</span></span>
  </div>
)

export const Title = ({ text }: { text: string }) => <h2 className="text-lg font-semibold">{text}</h2>

export function Money({ label, hint, cents, onChange }: { label: string; hint?: string; cents: number; onChange: (cents: number) => void }) {
  const [text, setText] = useState(cents ? (cents / 100).toFixed(2).replace('.', ',') : '')
  return (
    <Field label={label} hint={hint}>
      <input inputMode="decimal" value={text} placeholder="0,00" className="field w-full tabular-nums sm:w-44"
             onChange={(e) => { const v = e.target.value.replace(/[^\d.,]/g, ''); setText(v); onChange(Math.round(Number(v.includes(',') ? v.replace(/\./g, '').replace(',', '.') : v) * 100) || 0) }} />
    </Field>
  )
}

export function Drop({ disabled, onFiles, title = 'Arraste imagens e vídeos ou clique para escolher', text = 'JPG, PNG, MP4 ou MOV' }: { disabled: boolean; onFiles: (files: File[]) => void; title?: string; text?: string }) {
  const [over, setOver] = useState(false)
  return (
    <label onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
           onDrop={(e) => { e.preventDefault(); setOver(false); if (!disabled) onFiles([...e.dataTransfer.files]) }}
           className={`flex min-h-24 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed px-4 py-5 text-center text-sm transition-colors focus-within:border-brand ${over ? 'border-brand bg-brand/10' : 'border-line bg-ink hover:border-muted'} ${disabled ? 'pointer-events-none opacity-50' : ''}`}>
      <Icon name="launch" className="h-5 w-5 text-brand" />
      <span className="font-medium">{title}</span>
      <span className="text-muted">{text}</span>
      <input type="file" multiple accept="image/*,video/*" disabled={disabled} className="sr-only" onChange={(e) => { onFiles([...(e.target.files ?? [])]); e.target.value = '' }} />
    </label>
  )
}
