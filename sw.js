/* Minimal service worker: it makes the site installable and shows a friendly page when you are offline.
   It caches nothing else, so you always get the latest version of the site and live data. */
const OFFLINE = "bwmb-offline-v1";
const PAGE = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline</title>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0f17;color:#e6edf7;font:16px system-ui,sans-serif;text-align:center;padding:24px">
<div><h1 style="margin:0 0 8px">You're offline</h1><p style="opacity:.7">Bettin with Buddies needs a connection. Check your signal, then try again.</p>
<button onclick="location.reload()" style="padding:10px 18px;border-radius:10px;border:0;background:#10b981;color:#04130d;font:inherit;font-weight:700">Try again</button></div>`;
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", e => {
    if (e.request.mode !== "navigate") return;
    e.respondWith(fetch(e.request).catch(() => new Response(PAGE, { headers: { "Content-Type": "text/html; charset=utf-8" } })));
});
