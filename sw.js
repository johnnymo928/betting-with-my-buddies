/* Minimal service worker: it makes the site installable and handles push notifications.
   It does not touch page loads or cache anything, so you always get the latest site and live data. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {}); /* pass-through: the browser loads everything itself */

/* Push notifications: the sender (notify/send.mjs) sends "data" messages with title, body and url. */
self.addEventListener("push", e => {
    let d = {};
    try { const j = e.data ? e.data.json() : {}; d = j.data || j.notification || j; } catch (x) { d = { body: e.data ? e.data.text() : "" }; }
    e.waitUntil(self.registration.showNotification(d.title || "Bettin with Buddies", {
        body: d.body || "", icon: "icon-192.png", badge: "favicon-48.png", tag: d.tag || undefined, data: { url: d.url || "index.html" }
    }));
});
self.addEventListener("notificationclick", e => {
    e.notification.close();
    const url = new URL((e.notification.data && e.notification.data.url) || "index.html", self.location.href).href;
    e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(list => {
        for (const c of list) if (c.url.split("#")[0] === url.split("#")[0] && "focus" in c) return c.focus();
        return self.clients.openWindow(url);
    }));
});
