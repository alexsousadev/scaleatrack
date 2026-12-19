/*!
 * Script de tracking.
 *
 * Uso na landing / pagina de vendas:
 *   <script src="https://SEU-DOMINIO/t.js" data-id="ID_DO_DASHBOARD" defer></script>
 *
 * O que ele faz, em ordem:
 *   1. le as UTMs e os click ids (fbclid/gclid/ttclid) da URL;
 *   2. guarda em localStorage + cookie no dominio raiz, com janela de atribuicao;
 *   3. carimba TODOS os links da pagina com essas UTMs, pra elas atravessarem
 *      ate o checkout (e voltarem pra gente no webhook do gateway);
 *   4. manda page_view e initiate_checkout pro coletor, e dispara o pixel da Meta
 *      no navegador com o mesmo event_id, pra ela nao contar em dobro.
 *
 * Consentimento (LGPD): com data-consent="required" nada e lido, gravado ou enviado
 * ate a pagina chamar Tracker.grantConsent() (ex.: no botao "Aceitar" do aviso).
 */
(function () {
  'use strict'
  if (window.__tracker__) return
  window.__tracker__ = true

  var tag =
    document.currentScript ||
    (function () {
      var s = document.querySelectorAll('script[data-id]')
      return s[s.length - 1]
    })()
  if (!tag) return

  var DASHBOARD = tag.getAttribute('data-id')
  if (!DASHBOARD) return
  // Com a oferta, os eventos vao pro pixel dela e o clique usa os links de checkout cadastrados.
  var OFFER = tag.getAttribute('data-offer')

  var CONSENT = '_rt_consent'
  if (tag.getAttribute('data-consent') === 'required') {
    var granted = null
    try { granted = localStorage.getItem(CONSENT) } catch (e) {}
    if (granted !== '1') {
      window.Tracker = {
        grantConsent: function () {
          window.Tracker.grantConsent = function () {}
          try { localStorage.setItem(CONSENT, '1') } catch (e) {}
          start()
        },
      }
      return
    }
  }
  start()

  function start() {
  var ENDPOINT = tag.getAttribute('data-endpoint') || new URL(tag.src, location.href).origin
  var WINDOW_DAYS = parseInt(tag.getAttribute('data-window') || '30', 10)
  var MODEL = tag.getAttribute('data-model') || 'last' // last | first
  var STORE = '_rt_attr'
  var VISITOR = '_rt_vid'
  var SESSION = '_rt_sid'
  var UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'src', 'sck']
  var CLICK_KEYS = ['fbclid', 'gclid', 'ttclid']

  /* ---------------- utilidades ---------------- */

  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID()
    return 'xxxxxxxxxxxx4xxxyxxxxxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = (Math.random() * 16) | 0
      return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
    })
  }

  /** Dominio raiz, pra o cookie valer em www., checkout., pay. etc. */
  function rootDomain() {
    var parts = location.hostname.split('.')
    if (parts.length <= 2) return location.hostname
    // co.uk, com.br: mantem 3 rotulos
    var twoLevel = /^(com|net|org|gov|edu|co)\.[a-z]{2}$/i
    return twoLevel.test(parts.slice(-2).join('.')) ? parts.slice(-3).join('.') : parts.slice(-2).join('.')
  }

  function setCookie(name, value, days) {
    var d = new Date()
    d.setTime(d.getTime() + days * 864e5)
    var base = name + '=' + encodeURIComponent(value) + ';expires=' + d.toUTCString() + ';path=/;SameSite=Lax'
    // Um cookie so, no dominio raiz: o de host antigo mascarava o valor novo entre lp. e checkout.
    document.cookie = name + '=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/'
    document.cookie = base + ';domain=.' + rootDomain()
    // localhost, *.vercel.app e afins recusam o dominio raiz: ai fica no host.
    if (getCookie(name) !== String(value)) document.cookie = base
  }

  function getCookie(name) {
    var m = document.cookie.match('(^|;)\\s*' + name + '\\s*=\\s*([^;]+)')
    if (!m) return null
    var v = m.pop()
    try { return decodeURIComponent(v) } catch (e) { return v }
  }

  function lsGet(k) {
    try {
      return localStorage.getItem(k)
    } catch (e) {
      return null
    }
  }
  function lsSet(k, v) {
    try {
      localStorage.setItem(k, v)
    } catch (e) {}
  }

  function readStore() {
    var raw = lsGet(STORE) || getCookie(STORE)
    if (!raw) return null
    try {
      var obj = JSON.parse(raw)
      if (!obj || !obj.ts) return null
      if (Date.now() - obj.ts > WINDOW_DAYS * 864e5) return null // expirou a janela
      return obj
    } catch (e) {
      return null
    }
  }

  function writeStore(obj) {
    var raw = JSON.stringify(obj)
    lsSet(STORE, raw)
    setCookie(STORE, raw, WINDOW_DAYS)
  }

  /* ---------------- identidade ---------------- */

  var visitorId = lsGet(VISITOR) || getCookie(VISITOR)
  if (!visitorId) {
    visitorId = uuid()
    lsSet(VISITOR, visitorId)
  }
  setCookie(VISITOR, visitorId, 365)

  var sessionId = null
  try { sessionId = sessionStorage.getItem(SESSION) } catch (e) {}
  if (!sessionId) {
    sessionId = uuid()
    try {
      sessionStorage.setItem(SESSION, sessionId)
    } catch (e) {}
  }

  /* ---------------- captura de atribuicao ---------------- */

  var url = new URL(location.href)
  var incoming = {}
  var hasIncoming = false

  UTM_KEYS.concat(CLICK_KEYS).forEach(function (k) {
    var v = url.searchParams.get(k)
    if (v) {
      incoming[k] = v
      hasIncoming = true
    }
  })

  var stored = readStore()
  var attr

  if (hasIncoming && (MODEL === 'last' || !stored)) {
    // Clique novo: sobrescreve (last click) ou grava o primeiro (first click).
    attr = incoming
    attr.ts = Date.now()
    attr.landing = location.href
    attr.referrer = document.referrer || null
    writeStore(attr)
  } else if (stored) {
    attr = stored
  } else {
    attr = { ts: Date.now(), landing: location.href, referrer: document.referrer || null }
    writeStore(attr)
  }

  /* _fbc / _fbp: o pixel da Meta cria, mas aqui eles precisam existir antes do
     primeiro envio. O pixel reaproveita os cookies que ja encontra. */
  if (!getCookie('_fbp')) setCookie('_fbp', 'fb.1.' + Date.now() + '.' + Math.floor(Math.random() * 1e10), 90)
  var storedFbc = getCookie('_fbc')
  if (attr.fbclid && (!storedFbc || (incoming.fbclid && storedFbc.split('.').slice(3).join('.') !== incoming.fbclid))) {
    setCookie('_fbc', 'fb.1.' + (attr.ts || Date.now()) + '.' + attr.fbclid, 90)
  }

  /* ---------------- carimbo nos links ---------------- */

  function paramsToAppend() {
    var out = {}
    UTM_KEYS.forEach(function (k) {
      if (attr[k]) out[k] = attr[k]
    })
    CLICK_KEYS.forEach(function (k) {
      if (attr[k]) out[k] = attr[k]
    })
    out.rt_vid = visitorId
    return out
  }

  /** "nome|123", "nome|123::sufixo" ou "123" -> "123" */
  function adId(v) {
    var m = String(v || '').split('::')[0].match(/(?:^|\|)(\d{6,})$/)
    return m ? m[1] : '0'
  }

  /** Codigo curto que a Hotmart devolve no webhook. Formato em lib/attribution.ts. */
  function trackingCode() {
    var source = String(attr.utm_source || (attr.fbclid ? 'fb' : '')).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12)
    return ['rt1', visitorId.replace(/-/g, ''), adId(attr.utm_campaign), adId(attr.utm_medium), adId(attr.utm_content), source].join('-')
  }

  /** Cada checkout devolve campos diferentes: o codigo do visitante vai no que ele preserva. */
  function addCheckoutCode(u) {
    if (!/^[0-9a-f-]{32,36}$/i.test(visitorId)) return
    var host = u.hostname.toLowerCase()
    if (/(^|\.)hotmart\.com$/.test(host)) {
      // Nao sobrescreve: outro rastreador da pagina pode ja ter preenchido.
      if (!u.searchParams.get('sck')) u.searchParams.set('sck', trackingCode())
      if (!u.searchParams.get('xcod')) u.searchParams.set('xcod', trackingCode())
    } else if (/wiap|lowify|kirvano|cakto/.test(host)) {
      var term = u.searchParams.get('utm_term') || ''
      if (term.indexOf('::') === -1) u.searchParams.set('utm_term', term + '::rt-' + visitorId.replace(/-/g, ''))
    }
  }

  function decorate(href) {
    if (!href) return href
    if (/^(mailto:|tel:|javascript:|#)/i.test(href)) return href
    var u
    try {
      u = new URL(href, location.href)
    } catch (e) {
      return href
    }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return href

    var add = paramsToAppend()
    Object.keys(add).forEach(function (k) {
      // nao sobrescreve o que ja foi posto na mao no link
      if (!u.searchParams.get(k)) u.searchParams.set(k, add[k])
    })
    addCheckoutCode(u)
    return u.toString()
  }

  function decorateAll(root) {
    var links = (root || document).querySelectorAll('a[href]')
    for (var i = 0; i < links.length; i++) {
      var a = links[i]
      var next = decorate(a.getAttribute('href'))
      // so grava se mudou, pra nao disparar outros observadores a toa
      if (next && next !== a.getAttribute('href')) a.setAttribute('href', next)
    }
  }

  function ready(fn) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn)
    else fn()
  }

  ready(function () {
    decorateAll(document)
    // paginas com conteudo dinamico (React, popups de checkout) inserem links depois
    if (window.MutationObserver) {
      new MutationObserver(function (muts) {
        for (var i = 0; i < muts.length; i++) {
          var added = muts[i].addedNodes
          for (var j = 0; j < added.length; j++) {
            if (added[j].nodeType !== 1) continue
            if (added[j].matches && added[j].matches('a[href]')) decorateAll(added[j].parentNode)
            else decorateAll(added[j])
          }
        }
      }).observe(document.documentElement, { childList: true, subtree: true })
    }
  })

  /* ---------------- envio de eventos ---------------- */

  var FB_EVENTS = { page_view: 'PageView', initiate_checkout: 'InitiateCheckout', lead: 'Lead', add_to_cart: 'AddToCart', view_content: 'ViewContent' }
  var lastSent = {}

  function send(type, extra) {
    // Instalacao antiga (data-id = ID do pixel): so da pra enviar depois que a config troca pelo painel.
    if (legacyId && !configLoaded) { waiting.push([type, extra]); return }
    // clique duplo no botao nao vira dois checkouts
    if (type !== 'page_view' && lastSent[type] && Date.now() - lastSent[type] < 10000) return
    lastSent[type] = Date.now()
    var body = {
      dashboardId: DASHBOARD,
      offerId: OFFER || null,
      type: type,
      visitorId: visitorId,
      sessionId: sessionId,
      url: location.href,
      referrer: document.referrer || null,
      landing: attr.landing || null,
      eventId: uuid(),
      fbp: getCookie('_fbp'),
      fbc: getCookie('_fbc'),
      utms: {
        src: attr.src || null,
        sck: attr.sck || null,
        utm_source: attr.utm_source || null,
        utm_medium: attr.utm_medium || null,
        utm_campaign: attr.utm_campaign || null,
        utm_content: attr.utm_content || null,
        utm_term: attr.utm_term || null,
      },
      clickIds: { fbclid: attr.fbclid || null, gclid: attr.gclid || null, ttclid: attr.ttclid || null },
      screen: screen.width + 'x' + screen.height,
      lang: navigator.language,
    }
    if (extra) for (var k in extra) body[k] = extra[k]

    // Antes da config, um fbq na pagina so pode ser o pixel proprio dela: o PageView dela ja vale.
    if (type === 'page_view' && (pagePixel || (!configLoaded && window.fbq))) body.skipCapi = true
    else firePixel(type, body.eventId)

    var json = JSON.stringify(body)
    var endpoint = ENDPOINT + '/api/collect'
    try {
      if (navigator.sendBeacon) {
        // text/plain evita o preflight de CORS, que o navegador recusa no sendBeacon com JSON.
        // sendBeacon devolve false quando recusa o envio: ai segue pro fetch
        if (navigator.sendBeacon(endpoint, new Blob([json], { type: 'text/plain' }))) return
      }
    } catch (e) {}
    fetch(endpoint, { method: 'POST', body: json, headers: { 'Content-Type': 'text/plain' }, keepalive: true, mode: 'cors' }).catch(
      function () {}
    )
  }

  /* ---------------- pixel da Meta no navegador ---------------- */

  var pixels = []
  /** true quando a pagina ja tinha o proprio pixel: o PageView dela vale, o nosso sairia em dobro. */
  var pagePixel = false

  function setupPixel() {
    var ids = []
    pixels.forEach(function (p) {
      if (p.browser) (p.metaIds || []).forEach(function (id) { if (ids.indexOf(id) === -1) ids.push(id) })
    })
    var known = []
    if (window.fbq) {
      try {
        if (window.fbq.getState) known = window.fbq.getState().pixels.map(function (p) { return String(p.id) })
      } catch (e) {}
      ;(window.fbq.queue || []).forEach(function (c) { if (c && c[0] === 'init') known.push(String(c[1])) })
    }
    var configured = []
    pixels.forEach(function (p) { configured = configured.concat(p.metaIds || []) })
    pagePixel = configured.some(function (id) { return known.indexOf(id) !== -1 })
    if (!ids.length) return
    if (!window.fbq) {
      var n = (window.fbq = function () {
        n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments)
      })
      if (!window._fbq) window._fbq = n
      n.push = n
      n.loaded = true
      n.version = '2.0'
      n.queue = []
      var js = document.createElement('script')
      js.async = true
      js.src = 'https://connect.facebook.net/en_US/fbevents.js'
      document.head.appendChild(js)
    }
    ids.forEach(function (id) {
      if (known.indexOf(id) === -1) window.fbq('init', id, { external_id: visitorId.replace(/-/g, '') })
    })
  }

  function firePixel(type, eventId) {
    if (!window.fbq || !FB_EVENTS[type]) return
    pixels.forEach(function (p) {
      if (!p.browser) return
      ;(p.metaIds || []).forEach(function (id) {
        window.fbq('trackSingle', id, FB_EVENTS[type], {}, { eventID: eventId })
      })
    })
  }

  /* ---------------- configuracao e page_view ---------------- */

  function allowedHere(rules) {
    var list = String(rules || '').split(/[\n,]+/).map(function (item) {
      return item.replace(/^https?:\/\//i, '').toLowerCase().trim()
    }).filter(Boolean)
    if (!list.length) return true
    var host = location.hostname.toLowerCase()
    var path = location.pathname.toLowerCase()
    return list.some(function (allowed) {
      var slash = allowed.indexOf('/')
      var h = slash >= 0 ? allowed.slice(0, slash) : allowed
      var p = slash >= 0 ? allowed.slice(slash) : ''
      // "/curso" libera /curso e /curso/..., nao /curso-2
      var base = p.replace(/\/+$/, '')
      return (host === h || host.slice(-(h.length + 1)) === '.' + h) && (!base || path === base || path.indexOf(base + '/') === 0)
    })
  }

  // O page_view espera a config (pro pixel sair com o mesmo id), mas nunca mais que 4s
  // e sai na hora se a pessoa deixar a pagina.
  var configLoaded = false
  var legacyId = /^\d{8,}$/.test(DASHBOARD)
  var waiting = []
  function configDone() {
    configLoaded = true
    var q = waiting
    waiting = []
    q.forEach(function (w) { send(w[0], w[1]) })
  }
  var viewed = false
  function pageView() {
    if (viewed) return
    viewed = true
    send('page_view')
  }
  setTimeout(pageView, 4000)
  window.addEventListener('pagehide', pageView)

  fetch(ENDPOINT + '/api/pixel-config?id=' + encodeURIComponent(DASHBOARD) + (OFFER ? '&offer=' + encodeURIComponent(OFFER) : ''))
    .then(function (r) { return r.json() })
    .then(function (c) {
      if (c && c.dashboardId) DASHBOARD = c.dashboardId
      pixels = ((c && c.pixels) || []).filter(function (p) { return allowedHere(p.allowedDomain) })
      setupPixel()
    })
    .catch(function () {})
    .then(function () {
      configDone()
      pageView()
    })

  /* ---------------- metricas leves da pagina ---------------- */

  // TTFB, LCP, scroll maximo e tempo na pagina: um envio so, quando a pessoa sai.
  var lcp = null, maxScroll = 0, t0 = Date.now(), metricsSent = false
  try {
    new PerformanceObserver(function (l) {
      var e = l.getEntries()
      if (e.length) lcp = Math.round(e[e.length - 1].startTime)
    }).observe({ type: 'largest-contentful-paint', buffered: true })
  } catch (e) {}
  function onScroll() {
    var d = document.documentElement
    var h = Math.max(d.scrollHeight - window.innerHeight, 1)
    var p = Math.round(((window.pageYOffset || d.scrollTop || 0) / h) * 100)
    if (p > maxScroll) maxScroll = Math.min(p, 100)
  }
  window.addEventListener('scroll', onScroll, { passive: true })
  function sendMetrics() {
    if (legacyId && !configLoaded) return
    if (metricsSent) return
    metricsSent = true
    try {
      onScroll()
      var nav = performance.getEntriesByType && performance.getEntriesByType('navigation')[0]
      var json = JSON.stringify({
        dashboardId: DASHBOARD, offerId: OFFER || null, visitorId: visitorId, sessionId: sessionId, url: location.href,
        utmContent: attr.utm_content || null, ttfb: nav ? Math.round(nav.responseStart) : null, lcp: lcp,
        scroll: maxScroll, time: Date.now() - t0,
      })
      navigator.sendBeacon(ENDPOINT + '/api/collect/metrics', new Blob([json], { type: 'text/plain' }))
    } catch (e) {}
  }
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') sendMetrics() })
  window.addEventListener('pagehide', sendMetrics)

  /** "https://www.pay.x.com/ABC/?off=1" -> "pay.x.com/abc": os parametros mudam a cada visita. */
  function linkKey(href) {
    try {
      var u = new URL(href, location.href)
      return (u.hostname.replace(/^www\./, '') + u.pathname).toLowerCase().replace(/\/+$/, '')
    } catch (e) {
      return null
    }
  }

  /** Botao de construtor de pagina que redireciona por JS: tira a URL de dentro do onclick. */
  function onclickUrl(el) {
    var m = String((el.getAttribute && el.getAttribute('onclick')) || '').match(/https?:\/\/[^'"\s)]+/)
    return m ? m[0] : null
  }

  function matches(el, rule) {
    if (!rule || !rule.type || !rule.value) return false
    if (rule.type === 'checkout_links') {
      var target = el.getAttribute && (el.getAttribute('href') || el.getAttribute('data-href') || el.getAttribute('action') || onclickUrl(el))
      var key = target && !/^(#|javascript:)/i.test(target) && linkKey(target)
      return !!key && rule.value.some(function (link) { return linkKey(link) === key })
    }
    var value = String(rule.value).toLowerCase()
    if (rule.type === 'button_text_match') {
      return (el.innerText || el.textContent || '').toLowerCase().indexOf(value) !== -1
    }
    if (rule.type === 'button_css_match') {
      try {
        return el.matches(rule.value) || !!el.closest(rule.value)
      } catch (e) {
        // valor pode ser so uma classe solta ("IC - Geral")
        return (el.className || '').toLowerCase().indexOf(value) !== -1
      }
    }
    if (rule.type === 'button_url_match') {
      var href = el.getAttribute && el.getAttribute('href')
      return !!href && href.toLowerCase().indexOf(value) !== -1
    }
    return false
  }

  document.addEventListener(
    'click',
    function (ev) {
      var el = ev.target
      // Ultima chance: outro script pode ter trocado o link depois do carregamento.
      var link = el && el.closest && el.closest('a[href]')
      if (link) {
        var next = decorate(link.getAttribute('href'))
        if (next && next !== link.getAttribute('href')) link.setAttribute('href', next)
      }
      for (var depth = 0; el && depth < 6; depth++, el = el.parentElement) {
        for (var i = 0; i < pixels.length; i++) {
          var p = pixels[i]
          var type = matches(el, p.initiateCheckout) ? 'initiate_checkout' : matches(el, p.addToCart) ? 'add_to_cart' : matches(el, p.lead) ? 'lead' : null
          if (type) return send(type)
        }
      }
    },
    true
  )

  /* ---------------- API publica ---------------- */

  // API publica, pra disparar evento na mao: Tracker.track('lead')
  window.Tracker = {
    visitorId: visitorId,
    sessionId: sessionId,
    attribution: attr,
    track: function (type, extra) {
      send(type, extra)
    },
    decorate: decorate,
    grantConsent: function () {},
  }
  }
})()
