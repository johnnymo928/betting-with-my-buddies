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
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", render); else render();
    window.addEventListener("load", function () { setTimeout(render, 1500); });   // pages that draw late
})();
