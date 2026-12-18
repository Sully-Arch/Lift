/* Lift service worker — generated from scripts/sw.template.js by scripts/build-sw.mjs. */
const VERSION = "__BUILD_ID__";
const SHELL_CACHE = `lift-shell-${VERSION}`;
// Hashed build assets never change, so one cache is shared across versions.
const STATIC_CACHE = "lift-static";
const STATIC_LIMIT = 400;
const SHELL_ROUTES = [
  "/",
  "/calendar",
  "/schedule",
  "/schedule/setup",
  "/exercises",
  "/session",
  "/settings",
  "/login",
];
const EXTRA_ASSETS = [
  "/manifest.webmanifest",
  "/icons/icon.svg",
  "/icons/icon-192.png",
  "/icons/apple-touch-icon.png",
];
const NAV_TIMEOUT_MS = 3500;

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const shell = await caches.open(SHELL_CACHE);
      const assets = new Set(EXTRA_ASSETS);
      await Promise.all(
        SHELL_ROUTES.map(async (route) => {
          try {
            const res = await fetch(route, { credentials: "same-origin", cache: "no-store" });
            if (!isCacheablePage(res)) return;
            const html = await res.clone().text();
            for (const m of html.matchAll(/\/_next\/static\/[^"'\s)\\]+/g)) assets.add(m[0]);
            await shell.put(route, res);
          } catch {
            /* offline during install: runtime caching fills in later */
          }
        }),
      );
      const statics = await caches.open(STATIC_CACHE);
      await Promise.all(
        [...assets].map(async (url) => {
          try {
            if (await statics.match(url)) return;
            const res = await fetch(url, { credentials: "same-origin" });
            if (res.ok) await (url.startsWith("/_next/static/") ? statics : shell).put(url, res);
          } catch {}
        }),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((k) => k.startsWith("lift-shell-") && k !== SHELL_CACHE).map((k) => caches.delete(k)),
      );
      await trim(STATIC_CACHE, STATIC_LIMIT);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  // Supabase and every other origin go straight to the network.
  if (url.origin !== self.location.origin) return;

  // React Server Component payloads: never serve stale ones. If the network
  // fails, Next.js falls back to a full page load, which is served below.
  if (request.headers.get("RSC") === "1" || url.searchParams.has("_rsc")) return;

  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(cacheFirst(request, STATIC_CACHE));
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(networkFirstPage(request, url));
    return;
  }

  if (url.pathname.startsWith("/icons/") || url.pathname === "/manifest.webmanifest") {
    event.respondWith(staleWhileRevalidate(request, SHELL_CACHE));
  }
});

function isCacheablePage(res) {
  return (
    res &&
    res.ok &&
    !res.redirected &&
    res.type === "basic" &&
    (res.headers.get("content-type") || "").includes("text/html")
  );
}

async function networkFirstPage(request, url) {
  const cache = await caches.open(SHELL_CACHE);
  const key = url.pathname; // /session?id=… shares the /session shell
  try {
    const res = await withTimeout(fetch(request), NAV_TIMEOUT_MS);
    if (isCacheablePage(res)) cache.put(key, res.clone());
    return res;
  } catch {
    return (
      (await cache.match(key)) ||
      (await cache.match("/")) ||
      new Response("<h1>Offline</h1><p>Open Lift once while online to enable offline use.</p>", {
        status: 503,
        headers: { "content-type": "text/html; charset=utf-8" },
      })
    );
  }
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) cache.put(request, res.clone());
  return res;
}

async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  const network = fetch(request)
    .then((res) => {
      if (res.ok) cache.put(request, res.clone());
      return res;
    })
    .catch(() => hit);
  return hit || network;
}

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timeout")), ms);
    promise.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

async function trim(cacheName, max) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}
