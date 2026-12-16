// Recebe os avisos de venda com o painel fechado.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('push', (event) => {
  let data = {}
  try { data = event.data.json() } catch {}
  event.waitUntil(self.registration.showNotification(data.title || 'ScaleTrack', {
    body: data.body || '', tag: data.tag, icon: '/icon-192.png', data: { url: data.url || '/dashboard' },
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
