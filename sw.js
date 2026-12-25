/* KraveAI Service Worker v211 comentarios verificados con visión + AutoBoost — actualización automática.
   HTML/JS/CSS/JSON: red primero (nunca servir versión vieja si hay internet).
   Solo imágenes/iconos usan caché. Al activarse borra cachés anteriores. */
const CACHE_NAME = "kraveai-v211";
self.addEventListener("install", (e) => { e.waitUntil(self.skipWaiting()); });
self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // cross-origin: red directa
  if (url.pathname === "/krave-vip.mp3") return; // audio VIP: red directa, sin caché ni rangos rotos
  /* Rapidez v155: datos (catálogo/clientes) stale-while-revalidate:
     responde al instante desde caché y actualiza en segundo plano. */
  const isData = url.pathname === "/clients-snapshot.json" || url.pathname.startsWith("/krave-catalog/");
  if (isData) {
    event.respondWith((async () => {
      const c = await caches.open(CACHE_NAME);
      const hit = await c.match(req);
      const net = fetch(req).then(r => { if (r.ok) c.put(req, r.clone()).catch(() => {}); return r; }).catch(() => null);
      if (hit) { event.waitUntil(net); return hit; }
      return (await net) || Response.error();
    })());
    return;
  }
  const isCode = req.mode === "navigate" || /\.(?:html|js|css|json|webmanifest)$/.test(url.pathname) || url.pathname === "/";
  if (isCode) {
    event.respondWith((async () => {
      try { return await fetch(req, { cache: "no-store" }); }
      catch { const c = await caches.open(CACHE_NAME); return (await c.match(req)) || (await c.match("/index.html")) || Response.error(); }
    })());
    return;
  }
  event.respondWith((async () => {
    const c = await caches.open(CACHE_NAME);
    const hit = await c.match(req);
    const net = fetch(req).then(r => { if (r.ok) c.put(req, r.clone()).catch(() => {}); return r; }).catch(() => null);
    return hit || (await net) || Response.error();
  })());
});
self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data ? event.data.text() : "" }; }
  const title = data.title || "KraveAI";
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || "Tienes una notificación nueva",
    icon: "/icons/robot-192.png", badge: "/icons/robot-192.png",
    tag: data.id || "kraveai", renotify: true, vibrate: [120, 60, 180],
    data: { url: data.url || "/" }
  }));
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true }).then(list => {
    for (const c of list) { if ("focus" in c) return c.focus(); }
    return clients.openWindow(url);
  }));
});
