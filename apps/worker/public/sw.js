// Retires the old web app's service worker. Browsers that installed the PWA
// keep running its cached app shell until /sw.js changes; this replacement
// takes over, drops every cache, unregisters itself and reloads open tabs,
// which then get the plain page in index.html.
self.addEventListener("install", () => self.skipWaiting())
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) await caches.delete(key)
      await self.registration.unregister()
      const windows = await self.clients.matchAll({ type: "window" })
      for (const client of windows) client.navigate(client.url)
    })(),
  )
})
