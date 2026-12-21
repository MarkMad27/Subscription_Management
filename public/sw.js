// Keeps the app's own files so it opens without a connection. Household data is never stored here.
const CACHE = 'app-v1'

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.add('/')).then(() => self.skipWaiting()))
})
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()))
})
self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/') || url.pathname.startsWith('/calendar/')) return
  const isPage = request.mode === 'navigate'
  const fresh = () => fetch(request).then((response) => {
    if (response.ok) {
      const copy = response.clone()
      event.waitUntil(caches.open(CACHE).then((cache) => cache.put(isPage ? '/' : request, copy)))
    }
    return response
  })
  if (url.pathname.startsWith('/assets/')) event.respondWith(caches.match(request).then((hit) => hit ?? fresh()))
  else event.respondWith(fresh().catch(async () => (await caches.match(isPage ? '/' : request)) ?? Response.error()))
})

self.addEventListener('push', (event) => {
  const { title, body } = event.data.json()
  event.waitUntil(self.registration.showNotification(title, { body, icon: '/icon-192.png', badge: '/icon-192.png', data: '/#renewals' }))
})
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(self.clients.matchAll({ type: 'window' }).then(([open]) =>
    open ? open.focus().then((client) => client.navigate(event.notification.data)) : self.clients.openWindow(event.notification.data)))
})
