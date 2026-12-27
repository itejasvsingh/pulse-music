const CACHE_NAME = "pulse-shell-v19";
const MAX_RUNTIME_ENTRIES = 120;
const APP_SHELL = [
  "/",
  "/manifest.json",
  "/favicon.ico",
  "/icon-180.png",
  "/icon-192.png",
  "/icon-512.png",
  "/icon-192-maskable.png",
  "/icon-512-maskable.png",
];

async function pruneCache(cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  const runtimeKeys = keys.filter((req) => {
    const pathname = new URL(req.url).pathname;
    return !APP_SHELL.includes(pathname) && !pathname.startsWith("/api/");
  });
  if (runtimeKeys.length > maxEntries) {
    const toDelete = runtimeKeys.slice(0, runtimeKeys.length - maxEntries);
    await Promise.all(toDelete.map((req) => cache.delete(req)));
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

// Background Sync: queue Firestore writes when offline
self.addEventListener("sync", async (event) => {
  if (event.tag === "library-sync-now") {
    event.waitUntil(syncLibraryToCloud());
  }
  if (event.tag === "library-sync") {
    event.waitUntil(periodicLibrarySync());
  }
  if (event.tag === "firestore-sync-queue") {
    event.waitUntil(flushFirestoreQueue());
  }
});

async function syncLibraryToCloud() {
  const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  for (const client of clients) {
    client.postMessage({ type: "SYNC_LIBRARY_NOW" });
  }
}

async function periodicLibrarySync() {
  const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  for (const client of clients) {
    client.postMessage({ type: "SYNC_LIBRARY_PERIODIC" });
  }
}

async function flushFirestoreQueue() {
  const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  for (const client of clients) {
    client.postMessage({ type: "FLUSH_FIRESTORE_QUEUE" });
  }
}

// Periodic Background Sync (requires periodic-sync permission)
self.addEventListener("periodicsync", (event) => {
  if (event.tag === "library-sync") {
    event.waitUntil(periodicLibrarySync());
  }
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  // Never intercept cross-origin requests
  if (url.origin !== self.location.origin) return;

  // Allow Range requests to pass through for audio streaming (Workbox handles caching)
  if (request.headers.has("range")) return;

  // Cache read-only Discover & Trending API responses stale-while-revalidate for instant PWA cold start
  if (
    url.pathname === "/api/home" ||
    url.pathname === "/api/music/trending"
  ) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const networkFetch = fetch(request)
          .then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return response;
          })
          .catch(
            () =>
              cached ||
              new Response(
                JSON.stringify({ error: "Offline and no cached data" }),
                {
                  status: 503,
                  headers: { "Content-Type": "application/json" },
                }
              )
          );
        // "reload" is someone pulling down to refresh
        return (request.cache !== "reload" && cached) || networkFetch;
      })
    );
    return;
  }

  if (url.pathname.startsWith("/api/")) return;

  // Navigation requests: network first, fallback to cached app shell "/"
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => caches.match(request).then((cached) => cached || caches.match("/")))
    );
    return;
  }

  // Static Next.js assets & public files: stale-while-revalidate with pruning
  event.respondWith(
    caches.match(request).then((cached) => {
      const networkFetch = fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then(async (cache) => {
              await cache.put(request, copy);
              await pruneCache(CACHE_NAME, MAX_RUNTIME_ENTRIES);
            });
          }
          return response;
        })
        .catch(() => cached);

      return cached || networkFetch;
    })
  );
});
