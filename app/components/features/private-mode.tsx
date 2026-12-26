'use client'

import { useEffect, useState } from 'react'
import { finder } from '../../../lib/mask-names'
import Icon from '../ui/icons'
import { usePanel } from '../ui/ui'

const KEY = 'rt_private', NAMES = 'rt_private_list', CHANGE = 'scaletrack:private'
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
 * Borra so o trecho do texto que e o nome, em qualquer tela ou janela, inclusive as futuras.
 * Usa o realce do navegador (CSS Highlight): o texto da pagina nao muda.
 */
function cover(find: (t: string) => [number, number][]) {
  const highlight = typeof Highlight === 'function' && CSS.highlights ? new Highlight() : null
  const ranges = new Map<Text, Range[]>()
  const marked = new Map<Text, Element>()
  const options = new Map<Text, [string, string]>()
  const titles = new Map<Element, string>()
  const hits = (t: string | null) => (t ? find(t).length > 0 : false)

  const clear = (node: Text) => {
    ranges.get(node)?.forEach((r) => highlight?.delete(r))
    ranges.delete(node)
    marked.get(node)?.removeAttribute('data-covered')
    marked.delete(node)
  }
  const text = (node: Text) => {
    const parent = node.parentElement
    if (!parent || /^(SCRIPT|STYLE)$/.test(parent.tagName)) return
    if (parent.tagName === 'OPTION') {
      // A lista aberta e desenhada pelo sistema e nao aceita borrao: o nome vira pontos.
      if (options.get(node)?.[1] === node.data) return
      const real = node.data
      let out = real
      for (const [a, b] of find(real).reverse()) out = out.slice(0, a) + '•'.repeat(Math.min(24, b - a)) + out.slice(b)
      if (out === real) { options.delete(node); return }
      options.set(node, [real, out])
      if (!parent.hasAttribute('value')) return // Sem value, o texto e o proprio valor enviado.
      node.data = out
      return
    }
    clear(node)
    const found = find(node.data)
    if (!found.length) return
    if (!highlight) { parent.setAttribute('data-covered', ''); marked.set(node, parent); return }
    ranges.set(node, found.map(([a, b]) => { const r = new Range(); r.setStart(node, a); r.setEnd(node, b); highlight.add(r); return r }))
  }
  // A dica que aparece ao parar o mouse tambem nao aceita borrao: some enquanto o olho esta ligado.
  const title = (el: Element) => { const t = el.getAttribute('title'); if (hits(t)) { titles.set(el, t!); el.setAttribute('title', '') } }
  const input = (el: Element) => {
    if (el instanceof HTMLInputElement && /^(text|search|url|)$/.test(el.type)) el.toggleAttribute('data-covered', hits(el.value) || (!el.value && hits(el.placeholder)))
  }
  const scan = (root: Node) => {
    if (root instanceof Text) return text(root)
    if (!(root instanceof Element)) return
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT)
    for (let n: Node | null = root; n; n = walk.nextNode()) {
      if (n instanceof Text) text(n)
      else { title(n as Element); input(n as Element) }
    }
  }
  const typed = (e: Event) => input(e.target as Element)
  const observer = new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'characterData') text(m.target as Text)
      else if (m.type === 'attributes') { if (m.attributeName === 'title') title(m.target as Element); else input(m.target as Element) }
      else m.addedNodes.forEach(scan)
    }
    for (const t of ranges.keys()) if (!t.isConnected) clear(t)
    for (const t of marked.keys()) if (!t.isConnected) clear(t)
    for (const t of options.keys()) if (!t.isConnected) options.delete(t)
    for (const el of titles.keys()) if (!el.isConnected) titles.delete(el)
  })
  if (highlight) CSS.highlights.set('private-name', highlight)
  scan(document.body)
  observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['title', 'value', 'placeholder'] })
  document.addEventListener('input', typed, true)
  return () => {
    observer.disconnect()
    document.removeEventListener('input', typed, true)
    if (highlight) CSS.highlights.delete('private-name')
    for (const [t, [real, out]] of options) if (t.data === out) t.data = real
    for (const [el, real] of titles) if (el.getAttribute('title') === '') el.setAttribute('title', real)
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
    const apply = (names: string[]) => {
      const next = JSON.stringify(names)
      if (next !== current) { off(); current = next; stop = cover(finder(names)) }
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
