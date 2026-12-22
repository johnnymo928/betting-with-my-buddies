/* Injects the shared nav bar into every group page's .topbar. Runs after Store.ready (see boot.js). */
(function () {
    const g = Store.group().id, q = "?g=" + encodeURIComponent(g);
    const links = [
        ["index.html", "Home", false],
        ["dashboard.html", "Scores", true],
        ["bet.html", "Place Bet", true],
        ["insights.html", "Insights", true],
        ["pool.html", "Pool", true],
        ["squares.html", "Squares", true],
        ["flags.html", "Flags", true],
        ["feedback.html", "Feedback", true],
        ["admin.html", "Admin", true]
    ];
    const cur = location.pathname.split("/").pop() || "index.html";
    // Pool and Flags are NFL games: leaving the NFL view on one of those pages goes back to Scores
    if (["pool.html", "flags.html"].includes(cur) && Store.view() !== "nfl") { location.replace("dashboard.html" + q); return; }
    const nav = document.createElement("nav");
    nav.className = "nav";
    const draw = () => {
        nav.innerHTML = links
            .filter(([href]) => href !== "pool.html" || (!Store.poolHidden() && Store.view() === "nfl"))
            .filter(([href]) => href !== "flags.html" || Store.view() === "nfl")
            .filter(([href]) => href !== "admin.html" || Store.isAdmin())          // admins and the owner only
            .map(([href, label, inGroup]) =>
                `<a href="${href}${inGroup ? q : ""}" ${href === cur ? 'class="active" aria-current="page"' : ""}>${label}</a>`).join("");
    };
    draw();
    let switcher = null;
    if (Store.sports().length > 1) {                       // one-sport groups have nothing to switch
        const sw = document.createElement("label");
        sw.className = "sport-switch";
        sw.innerHTML = `Sport <select aria-label="Choose a sport">${Store.sports().map(s => `<option value="${s}" ${s === Store.view() ? "selected" : ""}>${Store.SPORTS[s].short}</option>`).join("")}</select>`;
        sw.querySelector("select").onchange = e => Store.setView(e.target.value);
        switcher = sw;                                          // placed in the header's right-hand group below
    }
    window.addEventListener("storage", draw);          // fires when the data changes
    window.addEventListener("bwmb:view", draw);        // Pool and Flags only show in the NFL view
    const bar = document.querySelector(".topbar");
    // Every page gets the same header: logo and status (".topright") on the first row, the menu on its own row underneath.
    // Without this the menu's position depended on how many links showed (Pool and Flags are NFL-only) and on the page.
    let right = bar.querySelector(".topright");
    if (!right) { right = document.createElement("div"); right.className = "topright"; bar.appendChild(right); }
    bar.classList.add("has-nav");
    bar.insertBefore(nav, right);
    if (switcher) right.prepend(switcher);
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
    };
    show(Store.sync.status());
    Store.sync.onStatus(show);
})();
