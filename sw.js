// Service worker: permite usar la app sin conexión.
// Sirve desde caché y actualiza en segundo plano (la siguiente apertura ya trae la versión nueva).
// Al cambiar cualquier archivo de la app, sube el número de CACHE.
const CACHE = 'jornada-v5';
const FUENTES = 'jornada-fuentes-v1';
const ARCHIVOS = [
  './', 'index.html', 'styles.css', 'manifest.webmanifest',
  'js/app.js', 'js/logic.js', 'js/store.js', 'js/importar.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];
const HOSTS_FUENTES = ['fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ARCHIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k !== CACHE && k !== FUENTES).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

function cacheYRed(request, nombre) {
  return caches.open(nombre).then(async (cache) => {
    const enCache = await cache.match(request, { ignoreSearch: nombre === CACHE });
    const red = fetch(request)
      .then((res) => {
        if (res.ok || res.type === 'opaque') cache.put(request, res.clone());
        return res;
      })
      .catch(() => enCache);
    return enCache || red;
  });
}

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin === location.origin) e.respondWith(cacheYRed(e.request, CACHE));
  else if (HOSTS_FUENTES.includes(url.hostname)) e.respondWith(cacheYRed(e.request, FUENTES));
});
