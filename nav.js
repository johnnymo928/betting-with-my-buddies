/* Injects the shared nav bar into every group page's .topbar. Runs after Store.ready (see boot.js). */
(function () {
    const g = Store.group().id, q = "?g=" + encodeURIComponent(g);
    const links = [
        ["index.html", "Groups", false],
        ["feed.html", "Feed", true],
        ["dashboard.html", "Scores", true],
        ["bet.html", "Place Bet", true],
        ["insights.html", "Insights", true],
        ["fantasy.html", "Fantasy", true],
        ["pool.html", "Pool", true],
        ["squares.html", "Squares", true],
        ["flags.html", "Pots", true],
        ["bracket.html", "Bracket", true],
        ["profile.html", "Profile", true],
        ["betting101.html", "Betting 101", true],
        ["offers.html", "Sportsbooks", true],
        ["feedback.html", "Feedback", true],
        ["admin.html", "Admin", true]
    ];
    const cur = location.pathname.split("/").pop() || "index.html";
    // Pool and Flags are NFL games: leaving the NFL view on one of those pages goes back to Scores
    if (["pool.html"].includes(cur) && Store.view() !== "nfl") { location.replace("dashboard.html" + q); return; }
    // Three groups: the site, the mini games, and the group's own tools. Shown as a left sidebar on wide screens and as two compact rows on narrow ones.
    const TOOLS_EXTRA = "betting101.html";
    const GAMES = ["pool.html", "squares.html", "flags.html", "bracket.html"], TOOLS = ["profile.html", "betting101.html", "offers.html", "feedback.html", "admin.html"];
    const nav = document.createElement("nav");
    nav.className = "nav";
    const gnav = document.createElement("nav");
    gnav.className = "nav nav-games";
    gnav.setAttribute("aria-label", "Mini games");
    const side = document.createElement("aside");
    side.className = "sidenav";
    side.setAttribute("aria-label", "Main menu");
    const menu = document.createElement("div");          // the link groups (redrawn); the logo and user card around it stay put
    side.append(menu);
    const draw = () => {
        const shown = links
            .filter(([href]) => href !== "pool.html" || (!Store.poolHidden() && Store.view() === "nfl"))
            .filter(([href]) => href !== "bracket.html" || Store.bracketEnabled())      // groups that play college basketball (or an admin set it up)
            .filter(([href]) => href !== "fantasy.html" || Store.fantasyEnabled())      // only when an owner or admin has turned it on (Members page)
            .filter(([href]) => href !== "offers.html" || Store.offers().length)   // only while the superadmin has an active sportsbook partner
            .filter(([href]) => href !== "admin.html" || Store.isAdmin());         // admins and the owner only
        const a = ([href, label, inGroup]) =>
            `<a href="${href}${inGroup ? q : ""}" ${href === cur ? 'class="active" aria-current="page"' : ""}>${label}</a>`;
        const site = shown.filter(l => !GAMES.includes(l[0])), games = shown.filter(l => GAMES.includes(l[0]));
        nav.innerHTML = site.map(a).join("");
        gnav.innerHTML = `<span class="nav-label">Mini games</span>` + games.map(a).join("");
        const sec = (title, cls, items) => items.length ? `<div class="side-sec ${cls}"><div class="side-h">${title}</div>${items.map(a).join("")}</div>` : "";
        menu.innerHTML = sec("Betting", "", site.filter(l => !TOOLS.includes(l[0]))) + sec("Mini games", "games", games) + sec("Group", "", site.filter(l => TOOLS.includes(l[0])));
    };
    draw();
    window.addEventListener("storage", draw);   // partner list loads and changes live
    let switcher = null;
    if (Store.sports().length > 1) {                       // one-sport groups have nothing to switch
        const sw = document.createElement("label");
        sw.className = "sport-switch";
        sw.innerHTML = `Sport <select aria-label="Choose a sport">${Store.sports().map(s => `<option value="${s}" ${s === Store.view() ? "selected" : ""}>${Store.SPORTS[s].short}</option>`).join("")}</select>`;
        sw.querySelector("select").onchange = e => Store.setView(e.target.value);
        const pills = document.createElement("span");
        pills.className = "sport-pills";
        const drawPills = () => { pills.innerHTML = Store.sports().map(x => `<button type="button" data-s="${x}" class="${x === Store.view() ? "on" : ""}">${Store.SPORTS[x].short}</button>`).join(""); };
        drawPills();
        pills.onclick = e => { const b = e.target.closest("button[data-s]"); if (b) Store.setView(b.dataset.s); };
        window.addEventListener("bwmb:view", drawPills);
        sw.append(pills);
        switcher = sw;                                          // placed in the header's right-hand group below
    }
    // group switcher: always there, with a shortcut to create or join another group
    const gsw = document.createElement("label");
    gsw.className = "sport-switch group-switch";
    const drawGroups = () => {
        const gs = Store.myGroups(), here = Store.group().id;
        const sig = JSON.stringify([here, gs.map(x => x.id + x.name)]);
        if (gsw.dataset.sig === sig) return;
        gsw.dataset.sig = sig;
        gsw.innerHTML = `Group <select aria-label="Switch group">${gs.map(x => `<option value="${Store.esc(x.id)}" ${x.id === here ? "selected" : ""}>${Store.esc(x.name)}</option>`).join("")}${gs.some(x => x.id === here) ? "" : `<option value="${Store.esc(here)}" selected>${Store.esc(Store.group().name)}</option>`}<option value="__all">+ Create or join a group</option></select>`;
        gsw.querySelector("select").onchange = e => {
            if (e.target.value === "__all") { location.href = "index.html"; return; }
            location.href = (links.some(l => l[0] === cur && l[2]) ? cur : "dashboard.html") + "?g=" + encodeURIComponent(e.target.value);
        };
    };
    drawGroups();
    window.addEventListener("storage", drawGroups);
    window.addEventListener("storage", draw);          // fires when the data changes
    window.addEventListener("bwmb:view", draw);        // Pool and Flags only show in the NFL view
    const bar = document.querySelector(".topbar");
    // Every page gets the same header: logo and status (".topright") on the first row, the menu on its own row underneath.
    // Without this the menu's position depended on how many links showed (Pool and Flags are NFL-only) and on the page.
    let right = bar.querySelector(".topright");
    if (!right) { right = document.createElement("div"); right.className = "topright"; bar.appendChild(right); }
    bar.classList.add("has-nav");
    const wrap = document.createElement("div");
    wrap.className = "navwrap";
    wrap.append(nav, gnav);
    bar.insertBefore(wrap, right);
    const brand = bar.querySelector(".brand");
    if (brand) { const b = brand.cloneNode(true); b.removeAttribute("id"); side.prepend(b); }
    document.body.appendChild(side);
    if (!document.querySelector("footer.fine")) { const lf = document.createElement("footer"); lf.className = "fine"; lf.innerHTML = `<div class="wrap legal-links"><a href="privacy.html">Privacy</a> &middot; <a href="terms.html">Terms</a> &middot; <a href="responsible.html">Responsible gambling</a> &middot; 21+ &middot; 1-800-GAMBLER</div>`; document.body.appendChild(lf); }
    document.body.classList.add("has-side");
    if (switcher) right.prepend(switcher);
    right.prepend(gsw);
})();

/* Which group you are in, who you are, and a way out */
(function () {
    const el = document.createElement("span");
    el.className = "whoami";
    const draw = () => {
        const m = Store.me(), grp = Store.group();
        el.innerHTML = `<b>${Store.esc(grp.name)}</b> &middot; ${Store.esc(m.name)}${m.role !== "member" ? ` <small>(${Store.esc(m.role)})</small>` : ""} &middot; <a href="#" id="signout">Sign out</a>`;
        el.querySelector("#signout").onclick = e => { e.preventDefault(); Store.signOut(); };
    };
    draw();
    window.addEventListener("storage", draw);
    const stack = document.querySelector(".topbar .topright");
    if (stack) stack.prepend(el); else document.querySelector(".nav").after(el);
})();

/* Shared-database status badge */
(function () {
    const el = document.createElement("span");
    el.className = "sync";
    const stack = document.querySelector(".topbar .topright");
    if (stack) stack.prepend(el); else document.querySelector(".nav").after(el);
    const LABEL = { connecting: "Connecting\u2026", synced: "Shared \u00b7 synced" };
    const show = s => {
        const n = Store.sync.pending();
        el.textContent = s === "error"
            ? (n ? `Offline \u00b7 ${n} change${n > 1 ? "s" : ""} waiting` : "Offline \u00b7 retrying") + (Store.sync.lastError() ? ` (${Store.sync.lastError()})` : "")
            : (LABEL[s] || s);
        el.dataset.state = s;
        el.hidden = s !== "error";                       // only speak up when something is wrong (offline), not on every page
    };
    show(Store.sync.status());
    Store.sync.onStatus(show);
})();

/* TV mode: hides the menu and enlarges everything for a wall screen. Escape or the button brings it back. */
(function () {
    const right = document.querySelector(".topbar .topright"); if (!right) return;
    const btn = document.createElement("button");
    btn.type = "button"; btn.className = "btn ghost sm tv-btn"; btn.textContent = "TV Mode";
    const set = on => {
        document.body.classList.toggle("tv", on);
        btn.textContent = on ? "Exit TV Mode" : "TV Mode";
        try { if (on && !document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {}); if (!on && document.fullscreenElement) document.exitFullscreen?.(); } catch (e) {}
    };
    btn.onclick = () => set(!document.body.classList.contains("tv"));
    document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && document.body.classList.contains("tv")) set(false); });
    right.prepend(btn);                                              // far left of the header's right-hand group
    const gs = right.querySelector(".group-switch"); if (gs) right.append(gs);   // the group menu sits where the TV button used to be
})();
(function () {
    const side = document.querySelector(".sidenav"); if (!side) return;
    const foot = document.createElement("div"); foot.className = "side-user";
    const draw = () => {
        const m = Store.me();
        foot.innerHTML = `<span class="avatar" aria-hidden="true">${Store.esc((m.name || "?").trim().charAt(0).toUpperCase())}</span><span class="who"><b>${Store.esc(m.name)}</b><small>${Store.esc(m.role)}</small></span><a href="#" id="side-signout">Sign out</a>`;
        foot.querySelector("#side-signout").onclick = e => { e.preventDefault(); Store.signOut(); };
    };
    draw(); window.addEventListener("storage", draw);
    side.append(foot);
})();
