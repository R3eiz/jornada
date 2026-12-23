// Guarda as telas para abrir sem internet e recebe as notificações.
const CACHE = "jornada-1798015000";
const SHELL = ["./", "index.html", "adapter.js", "supabase.js", "config.js", "manifest.webmanifest", "icon-192.png", "mural-cortica.jpg", "mural-madeira.jpg", "mural-madeira-v.jpg", "letra-1.woff2", "letra-2.woff2", "letra-3.woff2", "letra-4.woff2", "letra-5.woff2"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) =>
  e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((n) => n !== CACHE && n !== "jornada-capas").map((n) => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  const font = /^fonts\.(googleapis|gstatic)\.com$/.test(u.hostname);
  if (u.pathname.endsWith("/autorizar.html")) return; // permissão: sempre a versão do servidor, nunca guardada
  if (u.origin !== self.location.origin && !font) return; // dados e capas sempre vêm da rede
  e.respondWith((async () => {
    const c = await caches.open(CACHE), old = await c.match(e.request, { ignoreSearch: !font });
    if (old) return old; // abre na hora; a versão nova entra quando o nome do CACHE muda
    try {
      // Confere sempre com o servidor: o GitHub deixaria reusar a versão antiga por 10 minutos.
      const r = await (font ? fetch(e.request) : fetch(u.href, { cache: "no-cache" }));
      if (r.ok) c.put(e.request, r.clone());
      return r;
    } catch (x) {
      return old || (e.request.mode === "navigate" ? c.match("index.html") : Promise.reject(x));
    }
  })());
});
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data.json(); } catch {}
  // O iPhone cancela a inscrição de quem recebe um aviso e não mostra: sempre mostra.
  const quieto = d.silent === true;
  e.waitUntil(self.registration.showNotification(String(d.title || "Jornada").slice(0, 120), {
    body: String(d.body || "").slice(0, 300), tag: String(d.tag || "jornada"),
    icon: "icon-192.png", badge: "badge.png", renotify: true, silent: quieto, requireInteraction: d.stay === true, ...(quieto ? {} : { vibrate: [120, 60, 120] }), data: { hash: /^#[a-z]+$/.test(d.hash || "") ? d.hash : "" },
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL("./" + (e.notification.data?.hash || ""), self.registration.scope).href;
  e.waitUntil((async () => {
    const w = (await self.clients.matchAll({ type: "window", includeUncontrolled: true })).find((x) => x.url.startsWith(self.registration.scope));
    if (!w) return self.clients.openWindow(url);
    await w.focus();
    w.postMessage({ hash: e.notification.data?.hash || "" });
  })());
});
