/* PennyPal Field — service worker.
 *
 * Job: make /collect open with no signal. It only touches:
 *   - the /collect page itself (network first, cached copy as fallback)
 *   - static build files under /_next/static and /icons (cache first)
 * Everything else — the dashboard, API routes, Supabase — goes straight to
 * the network untouched, so this can't serve stale financial data.
 *
 * Bump VERSION to force every phone to drop its old cache.
 */
const VERSION = "v1";
const SHELL = `pennypal-shell-${VERSION}`;
const STATIC = `pennypal-static-${VERSION}`;
const NAV_TIMEOUT_MS = 6000;

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      try {
        // Cache the page now so it's available the very first time the phone goes offline.
        const res = await fetch("/collect", { credentials: "include" });
        if (res.ok && !res.redirected) {
          await (await caches.open(SHELL)).put("/collect", res);
        }
      } catch (_) {
        /* installing while offline is fine — it will be cached on the next online visit */
      }
      await self.skipWaiting();
    })()
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([SHELL, STATIC]);
      for (const name of await caches.keys()) {
        if (name.startsWith("pennypal-") && !keep.has(name)) await caches.delete(name);
      }
      await self.clients.claim();
    })()
  );
});

function fetchWithTimeout(request, ms) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  return fetch(request, { signal: ctrl.signal }).finally(() => clearTimeout(timer));
}

async function collectPage(request) {
  const cache = await caches.open(SHELL);
  try {
    const res = await fetchWithTimeout(request, NAV_TIMEOUT_MS);
    // Only keep a real page. A redirect means "not signed in -> login", which
    // must never overwrite the cached app.
    if (res.ok && !res.redirected) {
      await cache.put("/collect", res.clone());
    }
    return res;
  } catch (_) {
    const cached = await cache.match("/collect");
    if (cached) return cached;
    return new Response(
      "<!doctype html><meta name=viewport content='width=device-width,initial-scale=1'>" +
        "<body style='font-family:sans-serif;padding:24px;background:#fff8ec;color:#2a1710'>" +
        "<h2>PennyPal Field isn't saved on this phone yet</h2>" +
        "<p>Open this page once while you have internet, then it will work offline.</p></body>",
      { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } }
    );
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(STATIC);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) cache.put(request, res.clone());
  return res;
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate" && (url.pathname === "/collect" || url.pathname.startsWith("/collect/"))) {
    event.respondWith(collectPage(request));
    return;
  }

  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/")) {
    event.respondWith(cacheFirst(request));
  }
});
