const VERSION = "tribuapp-shell-v2";
const alcance = new URL(self.registration.scope);
const archivos = [
  "index.html", "estilos.css", "portal.mjs", "api-portal.mjs", "interfaz.mjs", "vistas-portal.mjs",
  "cobros.js", "importes.mjs", "manifest.webmanifest",
  "assets/tribuappweb-logo.png", "assets/tribuapp.ico", "assets/icon-192.png",
  "assets/icon-512.png", "assets/icon-maskable.png",
];
const permitidos = new Set(archivos.map(ruta => new URL(ruta, alcance).href));

self.addEventListener("install", evento => evento.waitUntil(
  caches.open(VERSION).then(cache => cache.addAll([...permitidos].map(url => new Request(url, { cache: "reload" }))))
));
self.addEventListener("activate", evento => evento.waitUntil((async () => {
  for (const clave of await caches.keys()) {
    if (clave.startsWith("tribuapp-shell-") && clave !== VERSION) await caches.delete(clave);
  }
  await self.clients.claim();
})()));
self.addEventListener("message", evento => {
  if (evento.data === "activar") void self.skipWaiting();
});
self.addEventListener("fetch", evento => {
  const req = evento.request;
  if (req.method !== "GET" || req.headers.has("Authorization") || req.headers.has("apikey")) return;
  const url = new URL(req.url);
  if (url.origin !== alcance.origin || url.search) return;
  const entrada = req.mode === "navigate" && (url.pathname === alcance.pathname ||
    url.pathname === new URL("index.html", alcance).pathname);
  const recurso = entrada ? new URL("index.html", alcance).href : url.href;
  if (!permitidos.has(recurso)) return;
  evento.respondWith((async () => {
    const cache = await caches.open(VERSION);
    if (!entrada) return await cache.match(recurso) ?? fetch(req);
    try {
      return await fetch(req);
    } catch {
      return await cache.match(recurso) ?? Response.error();
    }
  })());
});
