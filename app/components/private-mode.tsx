'use client'

import { useEffect, useState } from 'react'
import { masker, type Alias } from '../../lib/mask-names'
import Icon from './icons'
import { usePanel } from './ui'

const KEY = 'rt_private', NAMES = 'rt_private_names', CHANGE = 'scaletrack:private'
const ATTRS = ['title', 'aria-label', 'alt', 'placeholder']
export const isPrivate = () => { try { return localStorage.getItem(KEY) === '1' } catch { return false } }

/** As notificacoes do sistema sao montadas pelo service worker, que nao le o localStorage. */
async function tellNotifications(on: boolean) {
  try {
    const cache = await caches.open('scaletrack-private')
    if (on) await cache.put('/private-mode', new Response('1'))
    else await cache.delete('/private-mode')
    await (await navigator.serviceWorker?.getRegistration('/'))?.update()
  } catch {}
}

/** O olho do cabecalho. */
export function PrivateButton() {
  const [on, setOn] = useState(false)
  useEffect(() => {
    const read = () => setOn(isPrivate())
    read()
    window.addEventListener(CHANGE, read)
    window.addEventListener('storage', read)
    return () => { window.removeEventListener(CHANGE, read); window.removeEventListener('storage', read) }
  }, [])
  const toggle = () => { try { localStorage.setItem(KEY, on ? '0' : '1') } catch {} window.dispatchEvent(new Event(CHANGE)) }
  const label = on ? 'Mostrar nomes das ofertas' : 'Esconder nomes das ofertas'
  return (
    <button type="button" onClick={toggle} aria-pressed={on} aria-label={label} title={label} className={`btn h-11 w-11 shrink-0 p-0 ${on ? 'border-brand bg-brand/15 text-brand' : ''}`}>
      <Icon name={on ? 'eyeOff' : 'eye'} className="h-5 w-5" />
    </button>
  )
}

/**
 * Troca na propria pagina: assim vale para qualquer tela, janela, lista ou dica, inclusive as futuras.
 * Muda so o conteudo de textos e atributos ja criados, sem mexer na estrutura que o React controla.
 */
function cover(mask: (t: string) => string) {
  const texts = new Map<Text, [string, string]>()
  const attrs = new Map<Element, Map<string, [string, string]>>()

  const text = (node: Text) => {
    if (texts.get(node)?.[1] === node.data || /^(SCRIPT|STYLE)$/.test(node.parentElement?.tagName ?? '')) return
    const real = node.data, out = mask(real)
    if (out === real.normalize('NFC')) { texts.delete(node); return }
    texts.set(node, [real, out])
    node.data = out
  }
  const attr = (el: Element, name: string) => {
    const real = el.getAttribute(name)
    if (!real || attrs.get(el)?.get(name)?.[1] === real) return
    const out = mask(real)
    if (out === real.normalize('NFC')) return
    if (!attrs.has(el)) attrs.set(el, new Map())
    attrs.get(el)!.set(name, [real, out])
    el.setAttribute(name, out)
  }
  // Valor digitado nao pode mudar, senao seria salvo com o apelido: so fica borrado.
  const input = (el: Element) => {
    if (el instanceof HTMLInputElement && /^(text|search|url|)$/.test(el.type)) el.toggleAttribute('data-covered', mask(el.value) !== el.value.normalize('NFC'))
  }
  const scan = (root: Node) => {
    if (root instanceof Text) return text(root)
    if (!(root instanceof Element)) return
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT)
    for (let n: Node | null = root; n; n = walk.nextNode()) {
      if (n instanceof Text) text(n)
      else { for (const a of ATTRS) attr(n as Element, a); input(n as Element) }
    }
  }
  const typed = (e: Event) => input(e.target as Element)
  const observer = new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'characterData') text(m.target as Text)
      else if (m.type === 'attributes') { if (m.attributeName === 'value') input(m.target as Element); else attr(m.target as Element, m.attributeName!) }
      else m.addedNodes.forEach(scan)
    }
    for (const t of texts.keys()) if (!t.isConnected) texts.delete(t)
    for (const el of attrs.keys()) if (!el.isConnected) attrs.delete(el)
  })
  scan(document.body)
  observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...ATTRS, 'value'] })
  document.addEventListener('input', typed, true)
  return () => {
    observer.disconnect()
    document.removeEventListener('input', typed, true)
    for (const [t, [real, out]] of texts) if (t.data === out) t.data = real
    for (const [el, map] of attrs) for (const [name, [real, out]] of map) if (el.getAttribute(name) === out) el.setAttribute(name, real)
    document.querySelectorAll('[data-covered]').forEach((el) => el.removeAttribute('data-covered'))
  }
}

export default function PrivateMode() {
  const { dashboardId } = usePanel()
  useEffect(() => {
    let stop: (() => void) | null = null
    let active = true, current = ''
    const root = document.documentElement
    const off = () => { stop?.(); stop = null; current = '' }
    const apply = (names: Alias[]) => {
      const next = JSON.stringify(names)
      if (next !== current) { off(); current = next; stop = cover(masker(names)) }
      root.dataset.private = 'on'
    }
    void tellNotifications(isPrivate())
    const onToggle = () => { void tellNotifications(isPrivate()) }
    window.addEventListener(CHANGE, onToggle)
    const load = async () => {
      if (!isPrivate()) { off(); delete root.dataset.private; return }
      // Ate saber os nomes, tudo fica borrado: melhor esperar do que mostrar.
      if (!current) root.dataset.private = 'wait'
      if (!dashboardId) return
      const key = `${NAMES}:${dashboardId}`
      if (!current) try { const saved = JSON.parse(localStorage.getItem(key) || 'null'); if (saved) apply(saved) } catch {}
      const j = await fetch(`/api/offers/names?dashboardId=${dashboardId}`).then((r) => (r.ok ? r.json() : null)).catch(() => null)
      if (!active || !j || !isPrivate()) return
      try { localStorage.setItem(key, JSON.stringify(j.names)) } catch {}
      apply(j.names)
    }
    void load()
    const timer = window.setInterval(() => { if (isPrivate() && document.visibilityState === 'visible') void load() }, 30000)
    const events = [CHANGE, 'storage', 'scaletrack:meta-sync']
    events.forEach((e) => window.addEventListener(e, load))
    return () => { active = false; off(); window.removeEventListener(CHANGE, onToggle); window.clearInterval(timer); events.forEach((e) => window.removeEventListener(e, load)) }
  }, [dashboardId])
  return null
}
