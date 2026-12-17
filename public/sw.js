self.addEventListener('install', (event) => event.waitUntil(self.skipWaiting()))
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))
self.addEventListener('push', (event) => {
  const { title, body, tag, day, id } = event.data.json()
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      tag,
      renotify: true,
      icon: '/icon-192.png',
      badge: '/badge.png',
      data: { day, id },
    }),
  )
})
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const { day, id } = event.notification.data
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      if (windows.length) {
        windows[0].postMessage({ day, id })
        return windows[0].focus()
      }
      return self.clients.openWindow(day ? '/?day=' + day + '&task=' + id : '/')
    })(),
  )
})
self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') return
  event.respondWith(
    fetch(event.request).catch(
      () =>
        new Response(
          '<html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="text-align:center;margin:24vh 8vw;font:18px system-ui;background:#fafaf6;color:#164638"><h2>Chores</h2><p>İnternet bağlantını kontrol et.</p><a href="/">Tekrar dene</a></body></html>',
          { headers: { 'Content-Type': 'text/html;charset=UTF-8' } },
        ),
    ),
  )
})
