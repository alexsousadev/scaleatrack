'use client'

import { useId, useState } from 'react'
import Icon from '../../components/ui/icons'

export function Group({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4">
      <div><h3 className="font-medium">{title}</h3>{hint && <p className="mt-0.5 text-sm text-muted">{hint}</p>}</div>
      {children}
    </section>
  )
}

/** Liga e desliga em forma de botao. */
export function Toggle({ on, onChange, children }: { on: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={() => onChange(!on)}
            className={`inline-flex min-h-9 items-center gap-2 rounded-full border px-3.5 py-1.5 text-left text-sm transition-colors ${on ? 'border-brand bg-brand/15 text-fg' : 'border-line text-muted hover:border-muted hover:text-fg'}`}>
      <Icon name={on ? 'check' : 'plus'} className={`h-3.5 w-3.5 ${on ? 'text-brand' : ''}`} />{children}
    </button>
  )
}

/** Desenho da arvore: campanha > conjunto > anuncios. */
export function Tree({ shape, active }: { shape: 'single' | 'adsets' | 'campaigns'; active: boolean }) {
  const x = [16, 48, 80]
  const tops = shape === 'campaigns' ? x : [48]
  const mids = shape === 'single' ? [48] : x
  const line = (x1: number, y1: number, x2: number, y2: number) => <path key={`${x1}-${y1}-${x2}`} d={`M${x1} ${y1}V${(y1 + y2) / 2}H${x2}V${y2}`} />
  return (
    <svg viewBox="0 0 96 68" aria-hidden="true" className={`h-16 w-24 ${active ? 'text-brand' : 'text-muted'}`}>
      <g fill="none" stroke="currentColor" strokeWidth="1.5" opacity="0.55">
        {mids.map((m) => line(tops.length === 1 ? 48 : m, 16, m, 28))}
        {x.map((a) => line(mids.length === 1 ? 48 : a, 38, a, 52))}
      </g>
      <g fill="currentColor">
        {tops.map((t) => <rect key={t} x={t - 11} y="6" width="22" height="10" rx="3" />)}
        {mids.map((m) => <rect key={m} x={m - 9} y="28" width="18" height="10" rx="3" opacity="0.7" />)}
        {x.map((a) => <rect key={a} x={a - 7} y="52" width="14" height="12" rx="2.5" opacity="0.4" />)}
      </g>
    </svg>
  )
}

/** Escolha unica em botoes. */
export function Choice<T extends string | number | boolean>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="space-y-2">
      <span className="block text-xs text-muted">{label}</span>
      <div role="group" aria-label={label} className="flex w-fit max-w-full flex-wrap gap-0.5 rounded-lg border border-line bg-ink p-0.5">
        {options.map(([v, text]) => <button key={String(v)} type="button" aria-pressed={v === value} onClick={() => onChange(v)} className="chip">{text}</button>)}
      </div>
    </div>
  )
}

/** Digita, escolhe da lista e vira etiqueta. */
export function TagPicker<T extends string | number>({ label, hint, placeholder, value, options, onChange }: {
  label: string; hint?: string; placeholder: string; value: T[]; options: [T, string][]; onChange: (v: T[]) => void
}) {
  const id = useId()
  const [text, setText] = useState('')
  const nameOf = new Map(options)
  const add = (raw: string) => {
    const typed = raw.trim().toLowerCase()
    const hit = options.find(([k, name]) => name.toLowerCase() === typed || String(k).toLowerCase() === typed)
    if (!hit) return false
    if (!value.includes(hit[0])) onChange([...value, hit[0]])
    setText('')
    return true
  }
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="block text-xs text-muted">{label}</label>
      <input id={id} list={`${id}-list`} value={text} placeholder={placeholder} autoComplete="off" className="field w-full"
             onChange={(e) => { const v = e.target.value; setText(v); if (options.some(([, name]) => name.toLowerCase() === v.trim().toLowerCase())) add(v) }}
             onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(text) } }} onBlur={() => { if (text && !add(text)) setText('') }} />
      <datalist id={`${id}-list`}>{options.filter(([k]) => !value.includes(k)).map(([k, name]) => <option key={k} value={name} />)}</datalist>
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {value.map((v) => (
            <li key={v}><button type="button" onClick={() => onChange(value.filter((x) => x !== v))} aria-label={`Remover ${nameOf.get(v) ?? v}`} className="tag h-7 bg-panel-2 hover:text-bad">{nameOf.get(v) ?? v}<Icon name="close" className="h-3 w-3" /></button></li>
          ))}
        </ul>
      )}
      {hint && <span className="block text-xs text-muted">{hint}</span>}
    </div>
  )
}

// Codigos ISO que a Meta aceita como pais de entrega. Ficam de fora os que ela nao atende (CU, IR, KP, SY).
const ISO = 'AD AE AF AG AI AL AM AO AR AT AU AW AZ BA BB BD BE BF BG BH BI BJ BM BN BO BR BS BT BW BY BZ CA CD CF CG CH CI CL CM CN CO CR CV CW CY CZ DE DJ DK DM DO DZ EC EE EG ES ET FI FJ FR GA GB GD GE GF GH GM GN GP GQ GR GT GU GW GY HK HN HR HT HU ID IE IL IN IQ IS IT JM JO JP KE KG KH KM KN KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MG MK ML MM MN MO MQ MR MT MU MV MW MX MY MZ NA NC NE NG NI NL NO NP NZ OM PA PE PF PG PH PK PL PR PS PT PY QA RE RO RS RU RW SA SB SC SE SG SI SK SL SM SN SO SR ST SV SZ TD TG TH TJ TL TM TN TO TR TT TW TZ UA UG US UY UZ VC VE VG VI VN VU WS YE ZA ZM ZW'.split(' ')
const regions = new Intl.DisplayNames(['pt-BR'], { type: 'region' })
export const COUNTRIES = ISO.map((c): [string, string] => [c, regions.of(c) ?? c]).sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'))
export const LATAM = ['AR', 'BO', 'CL', 'CO', 'CR', 'DO', 'EC', 'GT', 'HN', 'MX', 'NI', 'PA', 'PE', 'PY', 'SV', 'UY', 'VE']

/** Codigos de idioma da Meta (search?type=adlocale). */
export const LOCALES: [number, string][] = [
  [16, 'Português (Brasil)'], [31, 'Português (Portugal)'], [23, 'Espanhol'], [7, 'Espanhol (Espanha)'], [1002, 'Espanhol (todas)'], [6, 'Inglês (EUA)'], [24, 'Inglês (Reino Unido)'],
  [1001, 'Inglês (todos)'], [9, 'Francês (França)'], [44, 'Francês (Canadá)'], [1003, 'Francês (todos)'], [10, 'Italiano'], [5, 'Alemão'], [14, 'Holandês'], [15, 'Polonês'], [32, 'Romeno'], [19, 'Turco'], [28, 'Árabe'],
]
