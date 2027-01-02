/*!
 * Script de tracking.
 *
 * Uso na landing / pagina de vendas:
 *   <script src="https://SEU-DOMINIO/t.js" data-id="ID_DO_DASHBOARD" defer></script>
 *
 * O que ele faz, em ordem:
 *   1. le as UTMs e os click ids (fbclid/gclid/ttclid) da URL;
 *   2. guarda em localStorage + cookie no dominio raiz, com janela de atribuicao;
 *   3. carimba TODOS os links da pagina com essas UTMs (e pre-popula checkouts
 *      quando nome/e-mail/telefone foram capturados ou informados via Tracker.identify);
 *   4. manda page_view, view_content, initiate_checkout, add_to_cart e lead pro
 *      coletor (CAPI) e dispara o pixel da Meta no navegador com o mesmo event_id,
 *      para ela nao contar em dobro.
 *
 * Opcoes no <script>:
 *   data-consent="required"  espera Tracker.grantConsent() (LGPD)
 *   data-vc="off"            desliga ViewContent automatico (10s ou 25% scroll)
 *   data-capture="off"       desliga captura segura de formularios/popups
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
  var AUTO_VC = tag.getAttribute('data-vc') !== 'off'
  var AUTO_CAPTURE = tag.getAttribute('data-capture') !== 'off'
  var STORE = '_rt_attr'
  var USER_STORE = '_rt_user'
  var VISITOR = '_rt_vid'
  var SESSION = '_rt_sid'
  var UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'src', 'sck']
  var CLICK_KEYS = ['fbclid', 'gclid', 'ttclid']
  var MULTI_TENANT = /^(vercel\.app|netlify\.app|pages\.dev|herokuapp\.com|github\.io|onrender\.com|fly\.dev|railway\.app)$/i
  var TWO_LEVEL = /^(com|net|org|gov|edu|co)\.[a-z]{2}$/i
  var CHECKOUT_HOST_RE = /(^|\.)(hotmart\.com|kiwify\.com(\.br)?|wiapy\.com|wiapay\.com\.br|lowify\.com\.br|kirvano\.com|cakto\.com\.br|eduzz\.com|monetizze\.com\.br|braip\.com|ticto\.com\.br|greenn\.com\.br|yampi\.com\.br|cartpanda\.com|xpag\.global)$/i
  var SENSITIVE_RE = /card|cartao|tarjeta|credit|debit|cvv|cvc|cid|csc|seguranca|seguridad|expir|validade|vencim|cc-|pan|titular|senha|pass|contrasena|cpf|cnpj|doc|dni|rut|curp|rfc|ssn/i

  /* ---------------- utilidades ---------------- */

  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID()
    return 'xxxxxxxxxxxx4xxxyxxxxxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = (Math.random() * 16) | 0
      return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
    })
  }

  function rootOf(host) {
    var h = String(host || '').toLowerCase().replace(/\.+$/, '').split(':')[0]
    if (!h || h === 'localhost' || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(h)) return null
    var parts = h.split('.')
    if (parts.length < 2) return null
    var lastTwo = parts.slice(-2).join('.')
    if (MULTI_TENANT.test(lastTwo)) return h
    if (TWO_LEVEL.test(lastTwo)) return parts.length >= 3 ? parts.slice(-3).join('.') : null
    return lastTwo
  }

  /** Dominio raiz, pra o cookie valer em www., checkout., pay. etc. */
  function rootDomain() {
    return rootOf(location.hostname) || location.hostname
  }

  function sameOriginOrRoot(endpointOrigin) {
    try {
      var ep = new URL(endpointOrigin, location.href)
      if (ep.hostname.toLowerCase() === location.hostname.toLowerCase()) return true
      var er = rootOf(ep.hostname)
      var lr = rootOf(location.hostname)
      return !!(er && lr && er === lr)
    } catch (e) {
      return false
    }
  }

  var isFirstParty = sameOriginOrRoot(ENDPOINT)
  var unloading = false
  window.addEventListener('pagehide', function () { unloading = true })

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
    try { return localStorage.getItem(k) } catch (e) { return null }
  }
  function lsSet(k, v) {
    try { localStorage.setItem(k, v) } catch (e) {}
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

  function cleanText(v, max) {
    if (typeof v !== 'string') return null
    var s = v.trim()
    return s ? s.slice(0, max || 160) : null
  }

  function stripAccents(v) {
    var s = String(v || '').toLowerCase().trim()
    return s.normalize ? s.normalize('NFD').replace(/[\u0300-\u036f]/g, '') : s
  }

  function digitsOnly(v) {
    return String(v || '').replace(/\D/g, '')
  }

  function looksLikeCard(digits) {
    if (digits.length < 13 || digits.length > 19) return false
    var sum = 0
    var alt = false
    for (var i = digits.length - 1; i >= 0; i--) {
      var n = parseInt(digits.charAt(i), 10)
      if (alt) {
        n *= 2
        if (n > 9) n -= 9
      }
      sum += n
      alt = !alt
    }
    return sum % 10 === 0
  }

  /* ---------------- dados do usuario (somente localStorage) ---------------- */

  function readUser() {
    var raw = lsGet(USER_STORE)
    if (!raw) return {}
    try {
      var obj = JSON.parse(raw)
      if (!obj || !obj.ts || Date.now() - obj.ts > WINDOW_DAYS * 864e5) return {}
      return obj
    } catch (e) {
      return {}
    }
  }

  function mergeUser(target, src) {
    if (!src || typeof src !== 'object') return false
    var changed = false
    var fields = ['email', 'phone', 'name', 'firstName', 'lastName', 'city', 'state', 'zip', 'country']
    fields.forEach(function (k) {
      var val = cleanText(src[k], k === 'email' ? 200 : 160)
      if (k === 'email' && val) {
        val = val.toLowerCase()
        if (val.indexOf('@') === -1) val = null
      }
      if (k === 'phone' && val) {
        var d = digitsOnly(val)
        val = d.length >= 8 && d.length <= 15 && !looksLikeCard(d) ? val : null
      }
      if (val && target[k] !== val) {
        target[k] = val
        changed = true
      }
    })
    if (target.name && (!target.firstName || !target.lastName)) {
      var parts = target.name.trim().split(/\s+/)
      if (!target.firstName && parts[0]) { target.firstName = parts[0]; changed = true }
      if (!target.lastName && parts.length > 1) { target.lastName = parts.slice(1).join(' '); changed = true }
    }
    if (!target.name && target.firstName) {
      target.name = target.lastName ? target.firstName + ' ' + target.lastName : target.firstName
      changed = true
    }
    return changed
  }

  var userData = readUser()

  function userPayload() {
    var out = {}
    var has = false
    ;['email', 'phone', 'name', 'firstName', 'lastName', 'city', 'state', 'zip', 'country'].forEach(function (k) {
      if (userData[k]) {
        out[k] = userData[k]
        has = true
      }
    })
    return has ? out : null
  }

  function pixelMatchData() {
    var match = { external_id: visitorId.replace(/-/g, '') }
    if (userData.email) match.em = userData.email.trim().toLowerCase()
    if (userData.phone) {
      var ph = digitsOnly(userData.phone).replace(/^0+/, '')
      var isBr = !userData.country || /^(br|bra|brasil|brazil)$/i.test(stripAccents(userData.country))
      if (isBr && (ph.length === 10 || ph.length === 11)) ph = '55' + ph
      if (ph.length >= 8) match.ph = ph
    }
    if (userData.firstName) match.fn = stripAccents(userData.firstName).replace(/[^a-z]/g, '')
    if (userData.lastName) match.ln = stripAccents(userData.lastName).replace(/[^a-z]/g, '')
    if (userData.city) match.ct = stripAccents(userData.city).replace(/[^a-z]/g, '')
    if (userData.state) {
      var st = stripAccents(userData.state).replace(/[^a-z]/g, '')
      if (st.length === 2) match.st = st
    }
    if (userData.zip) match.zp = userData.zip.toLowerCase().replace(/[^a-z0-9]/g, '')
    if (userData.country) {
      var ct = stripAccents(userData.country)
      if (/^[a-z]{2}$/.test(ct)) match.country = ct
    }
    return match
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
    try { sessionStorage.setItem(SESSION, sessionId) } catch (e) {}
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

  /* ---------------- carimbo nos links e pre-populacao ---------------- */

  /** "https://www.pay.x.com/ABC/?off=1" -> "pay.x.com/abc": os parametros mudam a cada visita. */
  function linkKey(href) {
    try {
      var u = new URL(href, location.href)
      return (u.hostname.replace(/^www\./, '') + u.pathname).toLowerCase().replace(/\/+$/, '')
    } catch (e) {
      return null
    }
  }

  var offerCheckoutKeys = []
  var offerMeta = { id: OFFER || null, name: null }

  function isCheckoutUrl(u) {
    if (CHECKOUT_HOST_RE.test(u.hostname.toLowerCase())) return true
    if (!offerCheckoutKeys.length) return false
    var key = linkKey(u.toString())
    return !!key && offerCheckoutKeys.indexOf(key) !== -1
  }

  function applyPrepopulate(u, userObj) {
    if (!userObj) return
    var host = u.hostname.toLowerCase()
    var name = userObj.name || ([userObj.firstName, userObj.lastName].filter(Boolean).join(' ') || null)
    var email = userObj.email || null
    var phone = userObj.phone ? digitsOnly(userObj.phone) : null
    if (name && !u.searchParams.get('name')) u.searchParams.set('name', name)
    if (email && !u.searchParams.get('email')) u.searchParams.set('email', email)
    if (phone) {
      if (/(^|\.)hotmart\.com$/.test(host)) {
        if (!u.searchParams.get('phonenumber')) u.searchParams.set('phonenumber', phone)
      } else {
        if (!u.searchParams.get('phone')) u.searchParams.set('phone', phone)
      }
    }
  }

  function paramsToAppend() {
    var out = {}
    UTM_KEYS.forEach(function (k) { if (attr[k]) out[k] = attr[k] })
    CLICK_KEYS.forEach(function (k) { if (attr[k]) out[k] = attr[k] })
    out.rt_vid = visitorId
    return out
  }

  /** "nome|123", "nome|123::sufixo" ou "123" -> "123" */
  function adId(v) {
    var m = String(v || '').split('::')[0].match(/(?:^|\|)(\d{6,})$/)
    return m ? m[1] : '0'
  }

  /** Codigo curto que a Hotmart e Kiwify devolvem no webhook. Formato em lib/attribution.ts. */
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
    } else if (/(^|\.)kiwify\.com(\.br)?$/.test(host)) {
      if (!u.searchParams.get('sck')) u.searchParams.set('sck', trackingCode())
      if (!u.searchParams.get('src')) u.searchParams.set('src', attr.src || trackingCode())
    } else if (/(^|\.)xpag\.global$/.test(host)) {
      // XPag devolve sck no webhook do Checkout.
      if (!u.searchParams.get('sck')) u.searchParams.set('sck', trackingCode())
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
    var usr = userPayload()
    if (usr && isCheckoutUrl(u)) applyPrepopulate(u, usr)
    return u.toString()
  }

  function prepopulate(href, userOverride) {
    if (userOverride && typeof userOverride === 'object') {
      identify(userOverride)
    }
    var decorated = decorate(href)
    try {
      var u = new URL(decorated, location.href)
      var usr = userPayload()
      if (usr) applyPrepopulate(u, usr)
      return u.toString()
    } catch (e) {
      return decorated
    }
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
    if (type !== 'page_view' && type !== 'identify' && lastSent[type] && Date.now() - lastSent[type] < 10000) return
    if (type !== 'identify') lastSent[type] = Date.now()

    var usr = userPayload()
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
      contentName: offerMeta.name || cleanText(document.title, 120) || null,
      contentIds: offerMeta.id ? [offerMeta.id] : null,
    }
    if (usr) body.user = usr
    if (extra) for (var k in extra) body[k] = extra[k]

    // Nao suprime o envio CAPI do PageView: se a pagina ja tinha pixel proprio,
    // pulamos apenas o disparo duplicado no navegador para manter o server-side ativo.
    var skipBrowserPv = type === 'page_view' && (pagePixel || (!configLoaded && window.fbq))
    if (type !== 'identify' && !skipBrowserPv) firePixel(type, body.eventId, body)

    var json = JSON.stringify(body)
    var endpoint = ENDPOINT + '/api/collect'

    // Em modo first-party (fora do descarregamento e de clique rapido no checkout antes da config),
    // fetch com credentials:'include' garante que o navegador grave os headers Set-Cookie HTTP.
    var urgentBeacon = unloading || (type === 'initiate_checkout' && !configLoaded)
    if (isFirstParty && !urgentBeacon) {
      fetch(endpoint, {
        method: 'POST',
        body: json,
        headers: { 'Content-Type': 'text/plain' },
        keepalive: true,
        mode: 'cors',
        credentials: 'include',
      }).catch(function () {})
      return
    }
    try {
      if (navigator.sendBeacon) {
        // text/plain evita o preflight de CORS, que o navegador recusa no sendBeacon com JSON.
        if (navigator.sendBeacon(endpoint, new Blob([json], { type: 'text/plain' }))) return
      }
    } catch (e) {}
    fetch(endpoint, {
      method: 'POST',
      body: json,
      headers: { 'Content-Type': 'text/plain' },
      keepalive: true,
      mode: 'cors',
      credentials: isFirstParty ? 'include' : 'omit',
    }).catch(function () {})
  }

  /* ---------------- pixel da Meta no navegador ---------------- */

  var pixels = []
  /** true quando a pagina ja tinha o proprio pixel: o PageView dela vale no navegador, o nosso sairia em dobro. */
  var pagePixel = false
  var initedIds = []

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
    var match = pixelMatchData()
    ids.forEach(function (id) {
      if (known.indexOf(id) === -1) window.fbq('init', id, match)
      if (initedIds.indexOf(id) === -1) initedIds.push(id)
    })
  }

  function reinitPixels() {
    if (!window.fbq || !initedIds.length) return
    var match = pixelMatchData()
    initedIds.forEach(function (id) {
      window.fbq('init', id, match)
    })
  }

  function firePixel(type, eventId, body) {
    if (!window.fbq || !FB_EVENTS[type]) return
    var cd = {}
    if (type !== 'page_view' && body) {
      if (body.contentName) cd.content_name = body.contentName
      if (body.contentIds && body.contentIds.length) {
        cd.content_ids = body.contentIds
        cd.content_type = 'product'
      }
      if (typeof body.valueCents === 'number') {
        cd.value = body.valueCents / 100
        cd.currency = body.currency || 'BRL'
      } else if (typeof body.value === 'number') {
        cd.value = body.value
        cd.currency = body.currency || 'BRL'
      }
    }
    pixels.forEach(function (p) {
      if (!p.browser) return
      ;(p.metaIds || []).forEach(function (id) {
        window.fbq('trackSingle', id, FB_EVENTS[type], cd, { eventID: eventId })
      })
    })
  }

  /* ---------------- identificacao e formularios ---------------- */

  function identify(data, opts) {
    if (!data || typeof data !== 'object') return
    var next = readUser()
    var changed = mergeUser(next, data)
    if (!changed && !(opts && opts.force)) return
    next.ts = Date.now()
    userData = next
    lsSet(USER_STORE, JSON.stringify(userData))
    reinitPixels()
    decorateAll(document)
    if (!(opts && opts.silent)) send('identify')
    if (opts && opts.track) send(opts.track)
  }

  function captureForm(form) {
    if (!form || !form.querySelectorAll) return
    var inputs = form.querySelectorAll('input, select')
    var found = {}
    for (var i = 0; i < inputs.length; i++) {
      var el = inputs[i]
      if (el.disabled) continue
      var type = String(el.type || 'text').toLowerCase()
      if (type === 'password' || type === 'hidden' || type === 'file' || type === 'checkbox' || type === 'radio' || type === 'submit' || type === 'button') continue
      var meta = stripAccents([el.name, el.id, el.placeholder, el.getAttribute('autocomplete')].join(' '))
      if (SENSITIVE_RE.test(meta)) continue
      var val = cleanText(el.value, 200)
      if (!val) continue

      if (type === 'email' || /e-?mail/.test(meta)) {
        if (!found.email && val.indexOf('@') !== -1) found.email = val
      } else if (type === 'tel' || /phone|tel|whats|cel|fone|mobile/.test(meta)) {
        var phoneDigits = digitsOnly(val)
        var namedPhone = /phone|tel|whats|cel|fone|mobile/.test(meta)
        if (!found.phone && phoneDigits.length >= 8 && phoneDigits.length <= 15 && !looksLikeCard(phoneDigits) && (namedPhone || phoneDigits.length <= 13)) found.phone = val
      } else if (/first.?name|primeiro.?nome|fname/.test(meta)) {
        if (!found.firstName) found.firstName = val
      } else if (/last.?name|sobrenome|lname/.test(meta)) {
        if (!found.lastName) found.lastName = val
      } else if (/(^|[\s_-])(name|nome|full.?name|nome.?completo)($|[\s_-])/.test(meta)) {
        if (!found.name) found.name = val
      } else if (/city|cidade/.test(meta)) {
        if (!found.city) found.city = val
      } else if (/state|estado|(^|[\s_-])uf($|[\s_-])/.test(meta)) {
        if (!found.state) found.state = val
      } else if (/zip|cep|postal/.test(meta)) {
        if (!found.zip) found.zip = val
      }
    }
    if (found.email || found.phone) {
      identify(found, { track: form.hasAttribute('data-track-lead') ? 'lead' : null })
    }
  }

  if (AUTO_CAPTURE) {
    document.addEventListener('submit', function (ev) {
      try { captureForm(ev.target) } catch (e) {}
    }, true)
  }

  /* ---------------- configuracao, page_view e view_content ---------------- */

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
  var vcPending = false
  var vcSent = false
  var viewed = false

  function maybeViewContent() {
    if (!AUTO_VC || vcSent) return
    if (!configLoaded) { vcPending = true; return }
    vcSent = true
    send('view_content')
  }

  function configDone() {
    configLoaded = true
    var q = waiting
    waiting = []
    q.forEach(function (w) { send(w[0], w[1]) })
    if (vcPending) { vcPending = false; maybeViewContent() }
  }

  function pageView() {
    if (viewed) return
    viewed = true
    send('page_view')
  }
  setTimeout(pageView, 4000)
  window.addEventListener('pagehide', pageView)

  if (AUTO_VC) {
    setTimeout(maybeViewContent, 10000)
  }

  fetch(
    ENDPOINT + '/api/pixel-config?id=' + encodeURIComponent(DASHBOARD) + (OFFER ? '&offer=' + encodeURIComponent(OFFER) : '') + '&url=' + encodeURIComponent(location.href),
    { credentials: isFirstParty ? 'include' : 'omit' }
  )
    .then(function (r) { return r.json() })
    .then(function (c) {
      if (c && c.dashboardId) DASHBOARD = c.dashboardId
      if (c && c.offerId) offerMeta.id = c.offerId
      if (c && c.offerName) offerMeta.name = c.offerName
      pixels = ((c && c.pixels) || []).filter(function (p) { return allowedHere(p.allowedDomain) })
      offerCheckoutKeys = []
      pixels.forEach(function (p) {
        if (p.initiateCheckout && p.initiateCheckout.type === 'checkout_links' && Array.isArray(p.initiateCheckout.value)) {
          p.initiateCheckout.value.forEach(function (link) {
            var k = linkKey(link)
            if (k && offerCheckoutKeys.indexOf(k) === -1) offerCheckoutKeys.push(k)
          })
        }
      })
      setupPixel()
      if (userPayload()) decorateAll(document)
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
    if (AUTO_VC && !vcSent && maxScroll >= 25) maybeViewContent()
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
        var cls = typeof el.className === 'string' ? el.className : (el.className && el.className.baseVal) || ''
        return cls.toLowerCase().indexOf(value) !== -1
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
      var cur = el
      for (var depth = 0; cur && depth < 10; depth++, cur = cur.parentElement) {
        for (var i = 0; i < pixels.length; i++) {
          var p = pixels[i]
          var type = matches(cur, p.initiateCheckout) ? 'initiate_checkout' : matches(cur, p.addToCart) ? 'add_to_cart' : matches(cur, p.lead) ? 'lead' : null
          if (type) return send(type)
        }
      }
      // Fallback: se nenhuma regra bateu (botao aninhado, script geral ou clique rapido),
      // detecta navegacao direta para dominio de checkout conhecido ou cadastrado na oferta.
      var targetHref = (link && link.getAttribute('href')) || null
      if (!targetHref) {
        var probe = el
        for (var d = 0; probe && d < 6; d++, probe = probe.parentElement) {
          targetHref = probe.getAttribute && (probe.getAttribute('href') || probe.getAttribute('data-href') || onclickUrl(probe))
          if (targetHref) break
        }
      }
      if (targetHref && !/^(mailto:|tel:|javascript:|#)/i.test(targetHref)) {
        try {
          var dest = new URL(targetHref, location.href)
          if (isCheckoutUrl(dest) && (!configLoaded || pixels.some(function (px) { return !!px.initiateCheckout }))) {
            send('initiate_checkout')
          }
        } catch (e) {}
      }
    },
    true
  )

  /* ---------------- API publica ---------------- */

  // API publica: Tracker.track('lead'), Tracker.identify({ email, phone, name }), Tracker.prepopulate(url, user)
  window.Tracker = {
    visitorId: visitorId,
    sessionId: sessionId,
    attribution: attr,
    track: function (type, extra) {
      send(type, extra)
    },
    identify: identify,
    prepopulate: prepopulate,
    decorate: decorate,
    grantConsent: function () {},
  }
  }
})()
