/* Makes the site installable: registers the service worker and offers an Install button.
   Android/desktop Chrome gives a real install prompt; iPhone has to use Share > Add to Home Screen. */
(function () {
    if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("sw.js").catch(function () {});
    var standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
    var ua = navigator.userAgent, ios = /iphone|ipad|ipod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    var deferred = null;
    window.addEventListener("beforeinstallprompt", function (e) { e.preventDefault(); deferred = e; render(); });
    window.addEventListener("appinstalled", function () { deferred = null; render(); });
    function render() {
        document.querySelectorAll("[data-install]").forEach(function (box) {
            if (standalone) { box.innerHTML = '<p class="hint">✅ You are using the installed app.</p>'; return; }
            if (deferred) { box.innerHTML = '<button class="btn primary" type="button" data-do-install>Install the app</button><p class="hint">Adds Bettin with Buddies to your home screen. No app store needed.</p>'; return; }
            if (ios) { box.innerHTML = '<p class="hint"><b>On iPhone or iPad:</b> open this site in <b>Safari</b>, tap the <b>Share</b> button (square with an arrow), then <b>Add to Home Screen</b>.</p>'; return; }
            box.innerHTML = '<p class="hint"><b>On Android:</b> open this site in <b>Chrome</b>, tap the <b>⋮ menu</b>, then <b>Install app</b> (or <b>Add to Home screen</b>). On a computer, use the install icon at the right end of the address bar.</p>';
        });
    }
    document.addEventListener("click", function (e) {
        if (!e.target.closest("[data-do-install]") || !deferred) return;
        var d = deferred; deferred = null; d.prompt(); d.userChoice.then(render);
    });
    /* Update banner: the page remembers which build it loaded (the ?v= on this script). When version.json says there is a newer one
       (checked when the app comes back to the screen and every 10 minutes), offer a one-tap refresh. */
    var mine = ((document.currentScript && document.currentScript.src.match(/[?]v=([^&]+)/)) || [])[1] || "", shown = false;
    function check() {
        if (!mine || shown || location.protocol === "file:") return;
        fetch("version.json?t=" + Date.now(), { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
            if (!j || !j.v || j.v === mine || shown) return;
            shown = true;
            var b = document.createElement("div");
            b.setAttribute("role", "status");
            b.style.cssText = "position:fixed;left:12px;right:12px;bottom:12px;z-index:99998;max-width:460px;margin:0 auto;background:#10b981;color:#04130d;border-radius:12px;padding:12px 14px;font:600 14px system-ui,sans-serif;display:flex;gap:12px;align-items:center;justify-content:space-between;box-shadow:0 8px 30px rgba(0,0,0,.45)";
            b.innerHTML = '<span>A new version is ready.</span><span><button type="button" data-r style="padding:8px 14px;border-radius:8px;border:0;background:#04130d;color:#fff;font:inherit;cursor:pointer">Refresh</button> <button type="button" data-x aria-label="Dismiss" style="padding:8px;border:0;background:none;color:inherit;font:inherit;cursor:pointer">✕</button></span>';
            b.onclick = function (e) { if (e.target.closest("[data-r]")) location.reload(); else if (e.target.closest("[data-x]")) b.remove(); };
            document.body.appendChild(b);
        }).catch(function () {});
    }
    document.addEventListener("visibilitychange", function () { if (!document.hidden) check(); });
    setInterval(check, 10 * 60 * 1000);
    setTimeout(check, 4000);
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", render); else render();
    window.addEventListener("load", function () { setTimeout(render, 1500); });   // pages that draw late
})();
