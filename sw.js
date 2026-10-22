/* Request Runner offline cache: stale-while-revalidate */
const CACHE = "rr-v3";
const ASSETS = ["./", "./index.html", "./engine.js", "./world1.js", "./front.js", "./kit.js", "./world2.js", "./world3.js", "./world4.js", "./world5.js", "./world6.js", "./manifest.webmanifest", "./icon.svg", "./apple-touch-icon.png", "./favicon.png"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS))); self.skipWaiting() });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))); self.clients.claim() });
self.addEventListener("fetch", e => {
  if(e.request.method !== "GET") return;
  const url = new URL(e.request.url);
  if(url.pathname.startsWith("/_vercel/")) return;   // analytics goes straight to the network
  const cacheable = url.origin === location.origin || url.hostname.endsWith("fonts.googleapis.com") || url.hostname.endsWith("fonts.gstatic.com");
  if(!cacheable) return;
  e.respondWith(caches.match(e.request).then(hit => {
    const net = fetch(e.request).then(r => { if(r.ok){ const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)) } return r }).catch(() => hit);
    return hit || net;
  }));
});
