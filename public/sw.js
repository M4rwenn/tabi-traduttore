const CACHE = "tabi-shell-v13";

function scoped(path) {
  return new URL(path, self.registration.scope).toString();
}

function assetUrls(html) {
  const scopePath = new URL(self.registration.scope).pathname;
  const urls = new Set();
  for (const match of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
    const url = new URL(match[1], self.registration.scope);
    if (url.origin === self.location.origin && url.pathname.startsWith(scopePath)) {
      urls.add(url.toString());
    }
  }
  return [...urls];
}

async function cacheAppShell() {
  const cache = await caches.open(CACHE);
  const shell = [
    "./",
    "./manifest.webmanifest",
    "./phrasebook.json",
    "./icon-192.png",
    "./icon-512.png",
    "./apple-touch-icon.png",
    "./favicon-32.png",
  ].map(scoped);
  await cache.addAll(shell);
  const page = await fetch(scoped("./"), { cache: "reload" });
  if (!page.ok) return;
  const html = await page.clone().text();
  await cache.put(scoped("./"), page);
  await Promise.all(
    assetUrls(html).map(async (url) => {
      const response = await fetch(url, { cache: "reload" });
      if (response.ok) await cache.put(url, response);
    }),
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(cacheAppShell().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(
    (async () => {
      try {
        const response = await fetch(request);
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => undefined);
          return response;
        }
      } catch {
        // The network failed, so use the cached shell if this file was stored.
      }
      const cached = await caches.match(request);
      if (cached) return cached;
      if (request.mode === "navigate") {
        const shell = await caches.match(scoped("./"));
        if (shell) return shell;
      }
      return Response.error();
    })(),
  );
});
