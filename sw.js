// Service worker: permite instalar la app y abrirla aunque no haya internet.
// Los datos siempre se piden a la red (Supabase); aquí solo se guarda la propia app.
const CACHE = "alacena-v1";
const SHELL = ["./", "index.html", "styles.css", "app.js", "config.js", "js/util.js", "js/data.js", "js/lookup.js", "js/scanner.js",
  "vendor/supabase.js", "vendor/591.supabase.js", "vendor/zxing.min.js", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/icon.svg"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return; // Supabase y Open Food Facts van directo a la red
  // Red primero (así las actualizaciones llegan solas); si no hay internet, lo guardado.
  e.respondWith(
    fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req).then(r => r || caches.match("index.html")))
  );
});
