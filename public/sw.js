// Service Worker para The Island Party
// Cache estático para funcionamiento offline básico

const CACHE_NAME = 'island-party-v1';
const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/style.css',
  '/js/client.js',
  '/js/server.js',
  '/js/roomManager.js',
  '/js/mafiaLogic.js',
  '/js/islandLogic.js',
  '/manifest.json',
  '/socket.io/socket.io.js'
];

// Instalación: cachear assets estáticos
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => {
        console.log('[SW] Cacheando assets estáticos');
        return cache.addAll(STATIC_ASSETS.map(url => new Request(url, { credentials: 'same-origin' })))
          .catch(err => console.log('[SW] Algunos assets no se pudieron cachear:', err));
      })
      .then(() => self.skipWaiting())
  );
});

// Activación: limpiar caches antiguos
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((cacheNames) => {
        return Promise.all(
          cacheNames
            .filter((name) => name !== CACHE_NAME)
            .map((name) => caches.delete(name))
        );
      })
      .then(() => self.clients.claim())
  );
});

// Fetch: estrategia Cache First para assets estáticos, Network First para API
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Solo manejar peticiones del mismo origen
  if (url.origin !== location.origin) return;

  // Socket.io - siempre red (no cachear WebSockets)
  if (url.pathname.startsWith('/socket.io/')) {
    return;
  }

  // Assets estáticos: Cache First
  if (
    request.method === 'GET' &&
    (url.pathname.endsWith('.html') ||
     url.pathname.endsWith('.css') ||
     url.pathname.endsWith('.js') ||
     url.pathname.endsWith('.json') ||
     url.pathname.endsWith('.svg') ||
     url.pathname.endsWith('.png') ||
     url.pathname.endsWith('.ico'))
  ) {
    event.respondWith(cacheFirst(request));
    return;
  }

  // HTML principal: Network First (para obtener updates)
  if (request.mode === 'navigate' || url.pathname === '/') {
    event.respondWith(networkFirst(request));
    return;
  }
});

// Cache First: intenta cache, si falla red
async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) return cached;

  try {
    const response = await fetch(request);
    if (response.ok) cache.put(request, response.clone());
    return response;
  } catch (err) {
    // Offline fallback para HTML
    if (request.mode === 'navigate') {
      return cache.match('/index.html');
    }
    throw err;
  }
}

// Network First: intenta red, si falla cache
async function networkFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request);
    if (response.ok) cache.put(request, response.clone());
    return response;
  } catch (err) {
    const cached = await cache.match(request);
    if (cached) return cached;
    // Fallback offline
    return cache.match('/index.html');
  }
}

// Mensajes del cliente (skipWaiting, etc.)
self.addEventListener('message', (event) => {
  if (event.data === 'skipWaiting') {
    self.skipWaiting();
  }
});