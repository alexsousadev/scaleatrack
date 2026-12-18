// Recebe os avisos de venda com o painel fechado.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

// O painel grava esta marca quando os nomes das ofertas estao escondidos neste aparelho.
const isPrivate = () => caches.match('/private-mode').then(Boolean).catch(() => false)

self.addEventListener('push', (event) => {
  let data = {}
  try { data = event.data.json() } catch {}
  const summary = String(data.tag || '').startsWith('summary-')
  event.waitUntil(isPrivate().then((hide) => {
    const title = data.title || 'ScaleTrack'
    // No modo privado esconde o nome da oferta, mas mantem o valor.
    const body = hide && !summary ? data.amount || '' : data.body || ''
    return self.registration.showNotification(title, {
      body, tag: data.tag, icon: '/icon-192-v2.png', badge: '/badge-96.png', data: { url: data.url || '/dashboard' },
    })
  }))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = new URL(event.notification.data.url, self.location.origin).href
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (list) => {
    const open = list[0]
    if (!open) return self.clients.openWindow(url)
    await open.focus()
    return open.navigate(url).catch(() => self.clients.openWindow(url))
  }))
})
