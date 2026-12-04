// Service worker de FlagTrainer
// - Hace que Android/iPhone reconozcan la app como instalable (PWA)
// - Recibe las notificaciones push aunque la app esté cerrada

// - Guarda la app en el celular para que abra aunque no haya señal

const CACHE = 'flagtrainer-v3'
const SHELL = ['/', '/index.html', '/manifest.json', '/pwa-192x192.png', '/pwa-512x512.png', '/badge-96.png', '/favicon.svg']

// Que la versión nueva del service worker se active enseguida
self.addEventListener('install', (event) => {
  self.skipWaiting()
  event.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).catch(() => {}))
})
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // Borramos cachés de versiones anteriores
    const keys = await caches.keys()
    await Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  // Solo nuestra propia app; Supabase y el resto van siempre directo a internet
  if (url.origin !== self.location.origin) return

  // Páginas: primero internet (así siempre ves la última versión); sin señal, la copia guardada
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const res = await fetch(req)
        const cache = await caches.open(CACHE)
        cache.put('/index.html', res.clone())
        return res
      } catch {
        return (await caches.match('/index.html')) || (await caches.match('/')) || Response.error()
      }
    })())
    return
  }

  // Archivos de la app (JS/CSS con nombre único por versión) e íconos: primero la copia guardada
  // (index.html no: esa siempre va a internet, para enterarnos de las versiones nuevas)
  const isPage = url.pathname === '/' || url.pathname === '/index.html'
  if (url.pathname.startsWith('/assets/') || (SHELL.includes(url.pathname) && !isPage)) {
    event.respondWith((async () => {
      const cached = await caches.match(req)
      if (cached) return cached
      const res = await fetch(req)
      if (res.ok) (await caches.open(CACHE)).put(req, res.clone())
      return res
    })())
  }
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
