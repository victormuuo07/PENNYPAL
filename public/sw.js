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
const VERSION = "v2";
const SHELL = `pennypal-shell-${VERSION}`;
const STATIC = `pennypal-static-${VERSION}`;
const NAV_TIMEOUT_MS = 6000;

// Files the page needs to run: its scripts, stylesheets and fonts. If even one
// is missing from the cache, the offline page shows up unstyled and dead, so
// we fetch all of them up front instead of waiting for the page to ask.
const ASSET_RE = /\/_next\/static\/[^"'\s\\<>()]+\.(?:js|css|woff2?|ttf|otf|png|jpg|jpeg|svg|webp|avif)/g;

async function cacheAsset(cache, url) {
  if (await cache.match(url)) return true;
  try {
    const res = await fetch(url, { credentials: "same-origin" });
    if (!res.ok) return false;
    await cache.put(url, res.clone());
    // Stylesheets pull in fonts/images of their own.
    if (url.endsWith(".css")) {
      const css = await res.clone().text();
      const inner = css.match(ASSET_RE) || [];
      for (const u of new Set(inner)) await cacheAsset(cache, u);
    }
    return true;
  } catch (_) {
    return false;
  }
}

async function precacheApp() {
  const res = await fetch("/collect", { credentials: "include" });
  // A redirect means "not signed in": nothing useful to cache yet.
  if (!res.ok || res.redirected) return;
  const html = await res.clone().text();
  const shell = await caches.open(SHELL);
  const statics = await caches.open(STATIC);
  for (const u of new Set(html.match(ASSET_RE) || [])) await cacheAsset(statics, u);
  for (const icon of ["/icons/icon-192.png", "/icons/icon-512.png"]) await cacheAsset(statics, icon);
  // Page last: it is only "offline ready" once everything it points to is stored.
  await shell.put("/collect", res);
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      try {
        await precacheApp();
      } catch (_) {
        /* installing while offline is fine — the page itself tops the cache up on the next online visit */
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

async function collectPage(request, event) {
  const cache = await caches.open(SHELL);
  try {
    const res = await fetchWithTimeout(request, NAV_TIMEOUT_MS);
    // Only keep a real page. A redirect means "not signed in -> login", which
    // must never overwrite the cached app.
    if (res.ok && !res.redirected) {
      await cache.put("/collect", res.clone());
      // A new deploy changes the file names; fetch the new ones in the background.
      event.waitUntil(precacheApp().catch(() => {}));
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
    event.respondWith(collectPage(request, event));
    return;
  }

  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/")) {
    event.respondWith(cacheFirst(request));
  }
});
