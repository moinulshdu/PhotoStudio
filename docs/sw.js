// Photo Studio service worker: offline use + cross-origin isolation (needed for RAW decoding).
const VERSION = 'ps-1.2.1';
const ASSETS = [
  './',
  './css/app.css',
  './icons/icon-128.png',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-256.png',
  './icons/icon-32.png',
  './icons/icon-48.png',
  './icons/icon-512.png',
  './icons/icon-64.png',
  './icons/icon-maskable-512.png',
  './index.html',
  './js/astro.js',
  './js/cmaps.js',
  './js/core.js',
  './js/decode-worker.js',
  './js/dialogs.js',
  './js/dock.js',
  './js/engine.js',
  './js/exif.js',
  './js/export-worker.js',
  './js/export.js',
  './js/geometry.js',
  './js/half.js',
  './js/heal.js',
  './js/help.js',
  './js/interact.js',
  './js/layers.js',
  './js/loader.js',
  './js/main.js',
  './js/markup.js',
  './js/panels.js',
  './js/scopes.js',
  './js/particles-worker.js',
  './js/particles.js',
  './js/params.js',
  './js/settings.js',
  './js/shaders.js',
  './js/subject.js',
  './js/ui.js',
  './manifest.webmanifest',
  './models/u2netp.onnx',
  './vendor/heif/libheif-bundle.mjs',
  './vendor/jpeg/LICENSE',
  './vendor/jpeg/jpeg.mjs',
  './vendor/libraw/index.js',
  './vendor/libraw/libraw.wasm',
  './vendor/libraw/worker.js',
  './vendor/ort/ort-wasm-simd-threaded.mjs',
  './vendor/ort/ort-wasm-simd-threaded.wasm',
  './vendor/ort/ort.wasm.min.js',
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
function isolate(res) {
  if (!res || res.status === 0 || res.type === 'opaque') return res;
  const h = new Headers(res.headers);
  h.set('Cross-Origin-Opener-Policy', 'same-origin');
  h.set('Cross-Origin-Embedder-Policy', 'require-corp');
  h.set('Cross-Origin-Resource-Policy', 'same-origin');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return isolate(hit);
    try {
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone());
      return isolate(res);
    } catch (err) {
      if (req.mode === 'navigate') { const idx = await cache.match('./index.html'); if (idx) return isolate(idx); }
      throw err;
    }
  })());
});
