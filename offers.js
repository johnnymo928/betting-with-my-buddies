/* Sportsbooks page: 21+ click-through, then the partners the superadmin has switched on (Superadmin page > Sportsbook partners). */
(function () {
    const $ = id => document.getElementById(id);
    const AGE = "bwmb.age21";
    let ok = false; try { ok = localStorage.getItem(AGE) === "1"; } catch (e) {}
    const draw = () => {
        const list = Store.offers();
        $("of-gate").hidden = ok || !list.length;
        $("of-list").hidden = !ok && list.length > 0;
        if (!list.length) { $("of-list").innerHTML = '<div class="empty">No sportsbook partners right now.</div>'; return; }
        if (!ok) return;
        $("of-list").innerHTML = list.map(o => `<div class="of-card"><div><b>${Store.esc(o.name)}</b><div class="muted">${Store.esc(o.blurb || "")}${o.states ? " · " + Store.esc(o.states) : ""}</div></div>
            <a class="btn primary" href="${Store.esc(o.url)}" target="_blank" rel="sponsored noopener noreferrer">Visit site</a></div>`).join("");
    };
    $("of-yes").onclick = () => { ok = true; try { localStorage.setItem(AGE, "1"); } catch (e) {} draw(); };
    window.addEventListener("storage", draw);
    draw();
})();
