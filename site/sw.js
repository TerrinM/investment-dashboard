// Keeps the dashboard for opening without a connection. With one, the newest version always comes first.
const KEEP = "dashboard", KEPT = ["./", "app.js", "app.webmanifest", "chart.js", "choices.js", "data.js", "format.js", "metrics.js", "periods.js", "picture.js", "search.js", "share.js", "style.css", "icon.svg", "fonts/plex-400.woff2", "fonts/plex-500.woff2", "fonts/plex-600.woff2", "data/start.json", "data/index.json", "data/prices.json"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(KEEP).then((c) => c.addAll(KEPT.map((f) => new Request(f, { cache: "no-cache" })))).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  const q = e.request, home = q.mode === "navigate"; if (q.method !== "GET" || new URL(q.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const kept = await caches.open(KEEP), key = home ? "./" : q;
    try { const a = await fetch(home ? q.url : q, { cache: "no-cache" }); if (a.ok) e.waitUntil(kept.put(key, a.clone())); return a; } catch (none) { const a = q.cache !== "no-store" && (await kept.match(key, { ignoreSearch: true })); if (a) return a; throw none; }      // Refresh asks with no-store: a kept copy is no answer to that
  })());
});
