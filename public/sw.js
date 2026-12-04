// Service worker de FlagTrainer
// - Hace que Android/iPhone reconozcan la app como instalable (PWA)
// - Recibe las notificaciones push aunque la app esté cerrada

// Que la versión nueva del service worker se active enseguida
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('fetch', function () {
  // Este manejador vacío es el que le dice a Android que es una PWA real
})

// Llega una notificación
self.addEventListener('push', (event) => {
  let data = {}
  try { data = event.data ? event.data.json() : {} } catch { data = { body: event.data && event.data.text() } }

  event.waitUntil(
    self.registration.showNotification(data.title || 'FlagTrainer', {
      body: data.body || '',
      icon: '/pwa-192x192.png',
      badge: '/badge-96.png',      // silueta blanca sobre transparente (si no, Android muestra un cuadrado)
      tag: data.tag,              // avisos con el mismo tag se agrupan (ej: un mismo chat)
      renotify: !!data.tag,
      data: { url: data.url || '/coach' },
    })
  )
})

// Tocan la notificación: abrimos la app en la pantalla que corresponde
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = new URL(event.notification.data?.url || '/coach', self.location.origin).href

  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const client of windows) {
      if (client.url.startsWith(self.location.origin)) {
        await client.focus()
        try { await client.navigate(url) } catch { client.postMessage({ type: 'navigate', url }) }
        return
      }
    }
    await self.clients.openWindow(url)
  })())
})
