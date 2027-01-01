/**
 * Second line of defence for offline use. The service worker downloads the
 * app's files when it installs, but a phone can still end up with gaps (the
 * install ran on a flaky connection, a new version was deployed, the browser
 * cleared part of its storage). This runs from the page itself every time the
 * app opens online: it lists the files this very page is using, stores any
 * that are missing, and reports whether the phone is truly ready to go offline.
 *
 * Keep the cache names in step with VERSION in public/sw.js.
 */
const VERSION = "v2";
const SHELL = `pennypal-shell-${VERSION}`;
const STATIC = `pennypal-static-${VERSION}`;

export type OfflineStatus = "ready" | "preparing" | "failed" | "unsupported";

const ASSET_RE = /\/_next\/static\/[^"'\s\\<>()]+\.(?:js|css|woff2?|ttf|otf|png|jpg|jpeg|svg|webp|avif)/g;

function ownStaticUrls(): string[] {
  const urls = new Set<string>();
  const add = (raw: string) => {
    try {
      const u = new URL(raw, location.href);
      if (u.origin === location.origin && (u.pathname.startsWith("/_next/static/") || u.pathname.startsWith("/icons/"))) {
        urls.add(u.pathname + u.search);
      }
    } catch {
      /* ignore */
    }
  };
  document.querySelectorAll<HTMLScriptElement>("script[src]").forEach((s) => add(s.src));
  document.querySelectorAll<HTMLLinkElement>("link[href]").forEach((l) => add(l.href));
  performance.getEntriesByType("resource").forEach((r) => add(r.name));
  add("/icons/icon-192.png");
  add("/icons/icon-512.png");
  return [...urls];
}

async function store(cache: Cache, url: string): Promise<boolean> {
  if (await cache.match(url)) return true;
  try {
    const res = await fetch(url, { credentials: "same-origin" });
    if (!res.ok) return false;
    await cache.put(url, res.clone());
    if (url.split("?")[0].endsWith(".css")) {
      const css = await res.clone().text();
      for (const inner of new Set(css.match(ASSET_RE) ?? [])) await store(cache, inner);
    }
    return true;
  } catch {
    return false;
  }
}

/** True only when the page and every file it uses are in the offline cache. */
export async function warmOfflineCache(): Promise<OfflineStatus> {
  if (typeof window === "undefined" || !("caches" in window) || !("serviceWorker" in navigator)) return "unsupported";
  if (navigator.onLine === false) return (await isOfflineReady()) ? "ready" : "failed";

  try {
    const statics = await caches.open(STATIC);
    let allOk = true;
    for (const url of ownStaticUrls()) {
      if (!(await store(statics, url))) allOk = false;
    }

    const shell = await caches.open(SHELL);
    if (!(await shell.match("/collect"))) {
      const res = await fetch("/collect", { credentials: "include" });
      if (res.ok && !res.redirected) {
        // Anything the fresh page points to must be stored before we call it ready.
        const html = await res.clone().text();
        for (const u of new Set(html.match(ASSET_RE) ?? [])) {
          if (!(await store(statics, u))) allOk = false;
        }
        await shell.put("/collect", res);
      } else {
        allOk = false;
      }
    }
    return allOk ? "ready" : "failed";
  } catch {
    return "failed";
  }
}

/** With no connection we can only confirm that the page and some of its files are stored. */
async function isOfflineReady(): Promise<boolean> {
  try {
    const shell = await caches.open(SHELL);
    if (!(await shell.match("/collect"))) return false;
    return (await (await caches.open(STATIC)).keys()).length > 0;
  } catch {
    return false;
  }
}
