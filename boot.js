/* Page loader. Waits until the data layer (store.js) has signed you in and loaded your group,
   then runs the page's own scripts in order. List them in data-scripts, comma separated.
   If you are signed out or not in the group, store.js sends you to the home page and nothing else runs. */
(function () {
    const me = document.currentScript;
    const ver = ((me.src.match(/[?]v=([^&]+)/) || [])[1]) || "";
    const list = (me.dataset.scripts || "").split(",").map(s => s.trim()).filter(Boolean);
    const load = src => new Promise((ok, bad) => {
        const s = document.createElement("script");
        s.src = src + (ver ? "?v=" + ver : ""); s.async = false; s.onload = ok; s.onerror = () => bad(new Error("could not load " + src));
        document.body.appendChild(s);
    });
    /* If something breaks, say so on screen (with the error) instead of leaving a blank or half-built page.
       "Reset view" clears the saved sport choice, which is the one setting that can put a page in a state it can't draw. */
    let shown = false;
    const banner = msg => {
        if (shown) return; shown = true;
        const b = document.createElement("div");
        b.setAttribute("role", "alert");
        b.style.cssText = "position:fixed;left:12px;right:12px;bottom:56px;z-index:99999;background:#3a1218;color:#ffd7d7;border:1px solid #ef4444;border-radius:12px;padding:12px 14px;font:14px/1.4 system-ui,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.5)";
        b.innerHTML = '<b>This page hit a problem.</b> <span style="opacity:.85"></span><div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap"><button type="button" data-a="r" style="padding:8px 14px;border-radius:8px;border:0;font:inherit;font-weight:600">Reload</button><button type="button" data-a="v" style="padding:8px 14px;border-radius:8px;border:1px solid #888;background:none;color:inherit;font:inherit">Reset sport view and reload</button></div>';
        b.querySelector("span").textContent = String(msg || "").slice(0, 200);
        b.onclick = e => {
            const act = e.target.dataset && e.target.dataset.a; if (!act) return;
            if (act === "v") try { Object.keys(localStorage).filter(k => k.startsWith("bwmb.view.") || k === "bwmb.sport").forEach(k => localStorage.removeItem(k)); } catch (x) {}
            location.reload();
        };
        document.body.appendChild(b);
    };
    window.addEventListener("error", e => { if (e.filename && e.filename.indexOf(location.origin) === 0) banner((e.message || "error") + " (" + e.filename.split("/").pop().split("?")[0] + ":" + e.lineno + ")"); });
    window.addEventListener("unhandledrejection", e => { const r = e.reason; banner(r && (r.message || r)); });
    document.documentElement.classList.add("booting");
    Store.ready.then(async () => {
        for (const src of list) await load(src);
        document.documentElement.classList.remove("booting");
    }).catch(e => { console.error("boot", e); banner(e && e.message); });
})();
