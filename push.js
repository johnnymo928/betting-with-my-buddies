/* Notifications panel on the Profile page: turn push notifications on or off for THIS device and choose what you get.
   Each device gets its own push address (token), saved at users/{you}/devices/{id}. The sender is notify/send.mjs. */
(function () {
    const box = document.getElementById("nt-box"); if (!box) return;
    const FS = "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js", MS = "https://www.gstatic.com/firebasejs/11.10.0/firebase-messaging.js";
    const KEY = "bwmb.pushId";
    const ua = navigator.userAgent, ios = /iphone|ipad|ipod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
    const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
    let doc = null, busy = false, msg = "";
    const esc = s => Store.esc(s);
    const id = () => { try { return localStorage.getItem(KEY) || ""; } catch (e) { return ""; } };
    const mods = async () => { const fb = await import("./fb.js"); const fs = await import(FS); return { fb, fs }; };
    const sha = async t => { const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)); return [...new Uint8Array(b)].slice(0, 12).map(x => x.toString(16).padStart(2, "0")).join(""); };
    const ref = ({ fb, fs }, did) => fs.doc(fb.db, "users", fb.auth.currentUser.uid, "devices", did);

    function draw() {
        let h = "";
        if (!supported) h = `<p class="hint">This browser can't receive notifications.${ios ? " On iPhone, open the site in Safari and use Share, then Add to Home Screen, first." : ""}</p>`;
        else if (ios && !standalone) h = `<p class="hint"><b>On iPhone:</b> notifications only work from the installed app. Open this site in Safari, tap Share, then <b>Add to Home Screen</b>, open the app from your home screen, and come back to this page.</p>`;
        else if (Notification.permission === "denied") h = `<p class="hint">Notifications are blocked for this site. Allow them in your browser or phone settings, then reload this page.</p>`;
        else if (!id() || Notification.permission !== "granted" || !doc) h = `<button class="btn primary" type="button" id="nt-on" ${busy ? "disabled" : ""}>Turn on notifications</button><p class="hint">Get a ping when someone comments on your bet or your bet is graded. Alerts can arrive a few minutes after it happens.</p>`;
        else h = `<p class="hint">✅ Notifications are on for this device.</p>
            <label class="check"><input type="checkbox" id="nt-comments" ${doc.comments !== false ? "checked" : ""}> <span>Comments on my bets</span></label>
            <label class="check"><input type="checkbox" id="nt-graded" ${doc.graded !== false ? "checked" : ""}> <span>My bets graded (won or lost)</span></label>
            <div class="row-btns"><button class="btn ghost" type="button" id="nt-off" ${busy ? "disabled" : ""}>Turn off on this device</button></div>`;
        box.innerHTML = h + (msg ? `<p class="hint">${esc(msg)}</p>` : "");
    }
    async function load() {
        if (!supported || !id()) { draw(); return; }
        try { const m = await mods(); const s = await m.fs.getDoc(ref(m, id())); doc = s.exists() ? s.data() : null; if (!doc) try { localStorage.removeItem(KEY); } catch (e) {} } catch (e) { doc = null; }
        draw();
    }
    async function enable() {
        busy = true; msg = ""; draw();
        try {
            const perm = await Notification.requestPermission();
            if (perm !== "granted") { msg = "Notifications weren't allowed."; return; }
            const m = await mods(), ms = await import(MS);
            const reg = await navigator.serviceWorker.ready;
            const token = await ms.getToken(ms.getMessaging(m.fb.app), { serviceWorkerRegistration: reg });
            if (!token) { msg = "Couldn't get a notification address for this device."; return; }
            const did = await sha(token);
            await m.fs.setDoc(ref(m, did), { token, comments: true, graded: true, createdAt: Date.now(), ua: ua.slice(0, 120) });
            try { localStorage.setItem(KEY, did); } catch (e) {}
            doc = { token, comments: true, graded: true };
        } catch (e) { msg = "Couldn't turn on notifications (" + (e.code || e.message) + ")."; }
        finally { busy = false; draw(); }
    }
    async function disable() {
        busy = true; draw();
        try {
            const m = await mods(); await m.fs.deleteDoc(ref(m, id()));
            try { const ms = await import(MS); await ms.deleteToken(ms.getMessaging(m.fb.app)); } catch (e) {}
            try { localStorage.removeItem(KEY); } catch (e) {}
            doc = null; msg = "Notifications are off on this device.";
        } catch (e) { msg = "Couldn't turn off (" + (e.code || e.message) + ")."; }
        finally { busy = false; draw(); }
    }
    box.addEventListener("click", e => { if (e.target.id === "nt-on") enable(); else if (e.target.id === "nt-off") disable(); });
    box.addEventListener("change", async e => {
        if (e.target.id !== "nt-comments" && e.target.id !== "nt-graded") return;
        const patch = { comments: $c("nt-comments"), graded: $c("nt-graded") };
        try { const m = await mods(); await m.fs.updateDoc(ref(m, id()), patch); doc = { ...doc, ...patch }; } catch (x) { msg = "Couldn't save (" + (x.code || x.message) + ")."; draw(); }
    });
    const $c = i => !!document.getElementById(i).checked;
    load();
})();
