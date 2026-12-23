/* ============================================================
   Fantasy: shows the group's Sleeper leagues (standings and weekly matchups). The league itself stays in Sleeper;
   we only read its public data (api.sleeper.app, no key needed) and keep the league IDs in settings/fantasy.
   ============================================================ */
const $ = id => document.getElementById(id);
const { esc } = Store;
const API = "https://api.sleeper.app/v1";
const cache = new Map();
async function sl(path, ttl = 55000) {
    const hit = cache.get(path);
    if (hit && Date.now() - hit.t < ttl) return hit.d;
    const r = await fetch(API + path);
    if (!r.ok) throw new Error("Sleeper didn't answer (" + r.status + ").");
    const d = await r.json();
    cache.set(path, { t: Date.now(), d });
    return d;
}
const readLS = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
const writeLS = (k, v) => { try { localStorage.setItem(k, v); } catch {} };

let cur = readLS("bwmb.fantasyLeague." + Store.group().id, "");
let week = null, data = null, loading = false, failed = "";

const leagues = () => Store.fantasyLeagues();
const num = x => Number(x) || 0;
const pts = p => (Math.round(num(p) * 100) / 100).toFixed(2);

// accept a bare ID or any Sleeper link that contains one
const parseId = txt => { const m = String(txt || "").match(/\d{12,}/); return m ? m[0] : ""; };

async function load(id) {
    loading = true; failed = ""; data = null; draw();
    try {
        const [league, users, rosters, state] = await Promise.all([sl(`/league/${id}`), sl(`/league/${id}/users`), sl(`/league/${id}/rosters`), sl("/state/nfl", 300000)]);
        if (!league) throw new Error("That Sleeper league can't be found.");
        // this season: the NFL's current week; an older league: its last scored week
        const maxW = Math.max(1, num(league.settings?.playoff_week_start) ? 18 : 18);
        const last = num(league.settings?.last_scored_leg) || num(league.settings?.leg) || 1;
        const sameSeason = String(league.season) === String(state.season);
        const start = Math.min(maxW, Math.max(1, sameSeason ? (league.status === "pre_draft" || league.status === "drafting" ? 1 : num(state.week) || last) : last));
        if (week == null) week = start;
        data = { id, league, users, rosters, state, start };
        await loadMatchups();
    } catch (e) { failed = e.message || "Couldn't load that league."; }
    loading = false; draw();
}
async function loadMatchups() {
    if (!data) return;
    try { data.matchups = (await sl(`/league/${data.id}/matchups/${week}`)) || []; } catch { data.matchups = []; }
}

const userOf = (u, id) => u.find(x => x.user_id === id);
const teamName = (d, r) => {
    const u = userOf(d.users, r.owner_id);
    return u?.metadata?.team_name || u?.display_name || `Team ${r.roster_id}`;
};
const ownerName = (d, r) => userOf(d.users, r.owner_id)?.display_name || "";
const avatar = (d, r) => { const a = userOf(d.users, r.owner_id)?.avatar; return a ? `<img class="fx-av" src="https://sleepercdn.com/avatars/thumbs/${esc(a)}" alt="" width="28" height="28" loading="lazy">` : `<span class="fx-av ph"></span>`; };

function draw() {
    if (!Store.fantasyEnabled()) { location.replace("dashboard.html?g=" + encodeURIComponent(Store.group().id)); return; }      // switched off by an owner or admin
    const L = leagues(), admin = Store.isAdmin();
    if (!L.some(x => x.id === cur)) cur = L[0]?.id || "";
    $("fx-tabs").hidden = L.length < 2;
    $("fx-tabs").innerHTML = L.map(x => `<button type="button" data-id="${esc(x.id)}" class="${x.id === cur ? "on" : ""}" role="tab" aria-selected="${x.id === cur}">${esc(x.name)}</button>`).join("");
    $("fx-admin").hidden = !admin;
    const empty = $("fx-empty");
    if (!cur) {
        $("fx-matchups").hidden = $("fx-standings").hidden = true; empty.hidden = false;
        empty.textContent = admin ? "No league added yet. Paste a Sleeper league ID above." : "No fantasy league has been added to this group yet. An admin can add one.";
        $("fx-title").textContent = "Fantasy leagues"; $("fx-sub").textContent = "";
        return;
    }
    if (loading) { empty.hidden = false; empty.textContent = "Loading from Sleeper…"; $("fx-matchups").hidden = $("fx-standings").hidden = true; return; }
    if (failed || !data) { empty.hidden = false; empty.innerHTML = esc(failed || "Couldn't load that league.") + ` <button class="btn ghost sm" id="fx-retry" type="button">Try again</button>` +
        (admin ? ` <button class="btn danger sm" id="fx-remove" type="button">Remove league</button>` : ""); $("fx-matchups").hidden = $("fx-standings").hidden = true; return; }
    empty.hidden = true; $("fx-matchups").hidden = $("fx-standings").hidden = false;
    const d = data, lg = d.league;
    $("fx-title").textContent = lg.name;
    const status = { pre_draft: "Draft hasn't started", drafting: "Draft in progress", in_season: "In season", complete: "Season complete" }[lg.status] || lg.status;
    $("fx-sub").textContent = `${lg.season} · ${lg.total_rosters} teams · ${status}`;
    $("fx-link").innerHTML = `<a href="https://sleeper.com/leagues/${esc(d.id)}" target="_blank" rel="noopener">Open in Sleeper</a>` +
        (admin ? ` &middot; <button class="btn ghost sm" id="fx-remove" type="button">Remove from group</button>` : "");

    // standings: wins, then points for
    const rows = d.rosters.map(r => ({ r, w: num(r.settings?.wins), l: num(r.settings?.losses), t: num(r.settings?.ties),
        pf: num(r.settings?.fpts) + num(r.settings?.fpts_decimal) / 100, pa: num(r.settings?.fpts_against) + num(r.settings?.fpts_against_decimal) / 100 }))
        .sort((a, b) => (b.w + b.t / 2) - (a.w + a.t / 2) || b.pf - a.pf);
    $("fx-table").innerHTML = `<thead><tr><th>#</th><th>Team</th><th>W-L</th><th>PF</th><th>PA</th></tr></thead><tbody>` + rows.map((x, i) =>
        `<tr><td>${i + 1}</td><td><span class="fx-team">${avatar(d, x.r)}<span><b>${esc(teamName(d, x.r))}</b><small class="muted">${esc(ownerName(d, x.r))}</small></span></span></td>` +
        `<td>${x.w}-${x.l}${x.t ? "-" + x.t : ""}</td><td>${pts(x.pf)}</td><td>${pts(x.pa)}</td></tr>`).join("") + "</tbody>";

    // matchups for the chosen week
    const po = num(lg.settings?.playoff_week_start);
    $("fx-week").textContent = `Week ${week}${po && week >= po ? " · playoffs" : ""}`;
    $("fx-prev").disabled = week <= 1; $("fx-next").disabled = week >= 18;
    const byId = new Map(d.rosters.map(r => [r.roster_id, r])), groups = new Map();
    (d.matchups || []).forEach(m => { if (m.matchup_id != null) (groups.get(m.matchup_id) || groups.set(m.matchup_id, []).get(m.matchup_id)).push(m); });
    const live = String(lg.season) === String(d.state.season) && week === num(d.state.week) && lg.status === "in_season";
    const cards = [...groups.values()].filter(g => g.length === 2).map(([a, b]) => {
        const pa = num(a.points), pb = num(b.points), played = pa + pb > 0;
        const side = (m, p, other) => { const r = byId.get(m.roster_id); return `<div class="fx-side ${played && p > other ? "win" : ""}">${avatar(d, r || {})}<span class="fx-nm">${esc(r ? teamName(d, r) : "Team")}</span><b class="fx-pts">${played ? pts(p) : "–"}</b></div>`; };
        return `<div class="fx-game">${side(a, pa, pb)}${side(b, pb, pa)}${live && played ? `<span class="fx-live">LIVE</span>` : ""}</div>`;
    });
    $("fx-games").innerHTML = cards.length ? cards.join("") : `<div class="empty">No matchups for this week yet.</div>`;
}

/* ---------- events ---------- */
$("fx-tabs").onclick = e => {
    const b = e.target.closest("button[data-id]"); if (!b || b.dataset.id === cur) return;
    cur = b.dataset.id; writeLS("bwmb.fantasyLeague." + Store.group().id, cur); week = null; load(cur);
};
$("fx-prev").onclick = async () => { if (week > 1) { week--; await loadMatchups(); draw(); } };
$("fx-next").onclick = async () => { if (week < 18) { week++; await loadMatchups(); draw(); } };
document.addEventListener("click", e => {
    if (e.target.id === "fx-retry") { cache.clear(); load(cur); }
    if (e.target.id === "fx-remove") {
        const l = leagues().find(x => x.id === cur);
        if (l && confirm(`Remove "${l.name}" from this group? The league itself stays in Sleeper.`)) { Store.saveFantasyLeagues(leagues().filter(x => x.id !== cur)); cur = ""; data = null; draw(); const n = leagues()[0]; if (n) { cur = n.id; load(cur); } }
    }
});
$("fx-form").onsubmit = async e => {
    e.preventDefault();
    const err = $("fx-error"); err.textContent = "";
    const id = parseId($("fx-id").value);
    if (!id) { err.textContent = "Paste the league ID (a long number) or a link that contains it."; return; }
    if (leagues().some(x => x.id === id)) { err.textContent = "That league is already added."; return; }
    try {
        const lg = await sl(`/league/${id}`, 0);
        if (!lg) { err.textContent = "Sleeper doesn't have a league with that ID."; return; }
        Store.saveFantasyLeagues([...leagues(), { id, name: String(lg.name || "Fantasy league").slice(0, 60) }]);
        $("fx-id").value = ""; cur = id; week = null; writeLS("bwmb.fantasyLeague." + Store.group().id, cur); load(id);
    } catch (er) { err.textContent = er.message || "Couldn't reach Sleeper."; }
};
window.addEventListener("storage", () => { if (!loading) draw(); });
setInterval(async () => { if (!document.hidden && data && !loading) { cache.clear(); try { const [r] = await Promise.all([sl(`/league/${data.id}/rosters`), loadMatchups()]); data.rosters = r; draw(); } catch {} } }, 60000);
draw();
if (cur) load(cur);
