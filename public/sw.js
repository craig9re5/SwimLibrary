const CACHE_NAME = "oyogu-library-v4";
const PRECACHE_ASSETS = [
  "./",
  "./favicon.svg",
  "./manifest.webmanifest",
];

// Install: pre-cache lightweight shell assets only (no large search index)
self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      try {
        const cache = await caches.open(CACHE_NAME);
        await cache.addAll(PRECACHE_ASSETS);
      } catch (err) {
        console.warn("[SW] Pre-cache error, continuing:", err);
      }
    })(),
  );
  self.skipWaiting();
});

// Activate: clean up old caches
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

const networkFirst = (request, fallbackUrl) =>
  fetch(request)
    .then((response) => {
      if (response.status === 200) {
        const clone = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
      }
      return response;
    })
    .catch(() =>
      caches.match(request).then((cached) => {
        if (cached) return cached;
        if (fallbackUrl) return caches.match(fallbackUrl);
        return new Response("Network offline and resource not in cache", {
          status: 503,
          statusText: "Service Unavailable",
          headers: { "Content-Type": "text/plain" },
        });
      }),
    );

// Fetch: Strategy based on request type
self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // Only handle same-origin HTTP(S) requests
  if (!url.protocol.startsWith("http") || url.origin !== self.location.origin) {
    return;
  }

  // HTML page navigations: Network First with cache fallback
  if (request.mode === "navigate" || request.headers.get("accept")?.includes("text/html")) {
    event.respondWith(networkFirst(request, "./"));
    return;
  }

  // Dynamic/data JSON endpoints (search index, book export): Network First
  if (url.pathname.endsWith("/search-index.json") || url.pathname.includes("/api/")) {
    event.respondWith(networkFirst(request));
    return;
  }

  // Immutable hashed assets (/_astro/*): Cache First (no redundant background refetch)
  if (url.pathname.includes("/_astro/")) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request)
          .then((networkResponse) => {
            if (networkResponse && networkResponse.status === 200) {
              const clone = networkResponse.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
            }
            return networkResponse;
          })
          .catch(
            () =>
              new Response("Network offline and asset not in cache", {
                status: 503,
                statusText: "Service Unavailable",
                headers: { "Content-Type": "text/plain" },
              }),
          );
      }),
    );
    return;
  }

  // Other static assets (favicon, manifest): Stale While Revalidate
  event.respondWith(
    caches.match(request).then((cached) => {
      const fetchPromise = fetch(request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const clone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
          }
          return networkResponse;
        })
        .catch(() => {
          if (cached) return cached;
          return new Response("Network offline and asset not in cache", {
            status: 503,
            statusText: "Service Unavailable",
            headers: { "Content-Type": "text/plain" },
          });
        });

      return cached || fetchPromise;
    }),
  );
});
