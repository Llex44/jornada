// Service worker: permite usar la app sin conexión.
// Sirve desde caché y actualiza en segundo plano (la siguiente apertura ya trae la versión nueva).
// Al cambiar cualquier archivo de la app, sube el número de CACHE (y VERSION en js/app.js, que es el que se ve en Ajustes).
const CACHE = 'jornada-v16';
const FUENTES = 'jornada-fuentes-v1';
const ARCHIVOS = [
  './', 'index.html', 'styles.css', 'manifest.webmanifest', 'fonts/atkinson-next.woff2',
  'js/app.js', 'js/logic.js', 'js/store.js', 'js/importar.js', 'js/sincro.js', 'js/nube.js', 'js/nube-config.js',
  'icons/logo-96.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
  'icons/icon-maskable-512.png', 'icons/favicon-32.png', 'favicon.ico',
];
const HOSTS_FUENTES = ['fonts.googleapis.com', 'fonts.gstatic.com'];
// Los archivos de Firebase llevan la versión en la dirección: se guardan para poder abrir la app sin cobertura.
const esFirebaseSdk = (url) => url.hostname === 'www.gstatic.com' && url.pathname.startsWith('/firebasejs/');

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ARCHIVOS.map((a) => new Request(a, { cache: 'reload' })))).then(() => self.skipWaiting()));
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
    // 'no-cache' obliga a preguntar al servidor: sin esto el iPhone podía quedarse 10 minutos con archivos viejos.
    const red = fetch(request, nombre === CACHE ? { cache: 'no-cache' } : undefined)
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
  else if (HOSTS_FUENTES.includes(url.hostname) || esFirebaseSdk(url)) e.respondWith(cacheYRed(e.request, FUENTES));
});
