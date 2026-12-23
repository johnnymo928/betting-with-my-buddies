/* Sportsbooks page: 21+ click-through, then the partners that have a link set in offers-config.js. */
(function () {
    const $ = id => document.getElementById(id);
    const list = window.activeOffers();
    const AGE = "bwmb.age21";
    let ok = false; try { ok = localStorage.getItem(AGE) === "1"; } catch (e) {}
    const draw = () => {
        $("of-gate").hidden = ok || !list.length;
        $("of-list").hidden = !ok || !list.length;
        if (!list.length) { $("of-list").hidden = false; $("of-list").innerHTML = '<div class="empty">No sportsbook partners right now.</div>'; return; }
        if (!ok) return;
        $("of-list").innerHTML = list.map(o => `<div class="of-card"><div><b>${Store.esc(o.name)}</b><div class="muted">${Store.esc(o.blurb || "")}${o.states ? " · " + Store.esc(o.states) : ""}</div></div>
            <a class="btn primary" href="${Store.esc(o.url)}" target="_blank" rel="sponsored noopener noreferrer">Visit site</a></div>`).join("");
    };
    $("of-yes").onclick = () => { ok = true; try { localStorage.setItem(AGE, "1"); } catch (e) {} draw(); };
    draw();
})();
