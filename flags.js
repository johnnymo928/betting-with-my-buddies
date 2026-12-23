/* ============================================================
   Pots (the old Flags game, now for any sport and any stat): pick a game, pick something to count (flags, touchdowns, 3-pointers,
   corners, home runs... or your own thing counted by hand) and everyone chips in per count. Example: 15 flags x $0.25 = $3.75 each
   At the end one player is picked at random and wins the pot.
   One tab per game (add any game from ESPN's schedule, one at a time) plus a Summary tab.
   Counts come from ESPN's live box score (the team stats ESPN publishes for each sport), or from taps for a custom item.

   Flags (the original item) are counted by tapping +1, and also read from ESPN's play-by-play. ESPN mentions every
   "PENALTY on ..." in a play's text, including declined and offsetting flags, so its count is flags
   THROWN, not just the accepted penalties in the box score. If ESPN is ahead of the taps, the count
   jumps up to ESPN's number. Everything is shared through the Store (saved as extra records).
   ============================================================ */
const $ = id => document.getElementById(id);
const { esc } = Store;
const money = n => "$" + (Math.round(n * 100) / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const readLS = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
const writeLS = (k, v) => { try { localStorage.setItem(k, v); } catch {} };

/* ---------- Games made before "add any game" existed (the original three Thanksgiving games), used only to re-link them to ESPN ---------- */
const PLAN = [
    { name: "Bears vs Lions",    away: ["CHI", "Bears"],  home: ["DET", "Lions"],   at: [18, 0],  time: "12:00 PM CT" },
    { name: "Eagles vs Cowboys", away: ["PHI", "Eagles"], home: ["DAL", "Cowboys"], at: [21, 30], time: "3:30 PM CT" },
    { name: "Chiefs vs Bills",   away: ["KC", "Chiefs"],  home: ["BUF", "Bills"],   at: [25, 20], time: "7:20 PM CT" }     // 25:20 UTC = 1:20 AM UTC the next day
];
const pad = n => String(n).padStart(2, "0");

/* ---------- What can be counted ----------
   key: ESPN's team-stat name from the box score ("group.name" for baseball, whose box score is grouped), or a derived one:
   "flags" (every "PENALTY on" in the play text), "td" / "fg" (scoring plays). A value like "11-33" counts as its first number. */
const FB = [
    { key: "flags", label: "Flags thrown", unit: "flag", derived: true, bothOnly: true },
    { key: "td", label: "Touchdowns", unit: "touchdown", derived: true },
    { key: "fg", label: "Field goals", unit: "field goal", derived: true },
    { key: "turnovers", label: "Turnovers", unit: "turnover" },
    { key: "fumblesLost", label: "Fumbles lost", unit: "fumble" },
    { key: "interceptions", label: "Interceptions thrown", unit: "interception" },
    { key: "sacksYardsLost", label: "Sacks", unit: "sack" },
    { key: "totalPenaltiesYards", label: "Penalties accepted", unit: "penalty" },
    { key: "firstDowns", label: "First downs", unit: "first down" }
];
const CATALOG = {
    football: FB,
    basketball: [
        { key: "threePointFieldGoalsMade-threePointFieldGoalsAttempted", label: "3-pointers made", unit: "three" },
        { key: "freeThrowsMade-freeThrowsAttempted", label: "Free throws made", unit: "free throw" },
        { key: "fieldGoalsMade-fieldGoalsAttempted", label: "Field goals made", unit: "bucket" },
        { key: "totalRebounds", label: "Rebounds", unit: "rebound" },
        { key: "assists", label: "Assists", unit: "assist" },
        { key: "steals", label: "Steals", unit: "steal" },
        { key: "blocks", label: "Blocks", unit: "block" },
        { key: "totalTurnovers", label: "Turnovers", unit: "turnover" },
        { key: "fouls", label: "Fouls", unit: "foul" },
        { key: "leadChanges", label: "Lead changes", unit: "lead change", bothOnly: true }
    ],
    hockey: [
        { key: "hits", label: "Hits", unit: "hit" },
        { key: "blockedShots", label: "Blocked shots", unit: "block" },
        { key: "shotsTotal", label: "Shots", unit: "shot" },
        { key: "takeaways", label: "Takeaways", unit: "takeaway" },
        { key: "giveaways", label: "Giveaways", unit: "giveaway" },
        { key: "penalties", label: "Penalties", unit: "penalty" },
        { key: "penaltyMinutes", label: "Penalty minutes", unit: "minute" },
        { key: "faceoffsWon", label: "Faceoffs won", unit: "faceoff" },
        { key: "powerPlayGoals", label: "Power-play goals", unit: "goal" }
    ],
    soccer: [
        { key: "foulsCommitted", label: "Fouls", unit: "foul" },
        { key: "yellowCards", label: "Yellow cards", unit: "yellow card" },
        { key: "redCards", label: "Red cards", unit: "red card" },
        { key: "wonCorners", label: "Corners", unit: "corner" },
        { key: "offsides", label: "Offsides", unit: "offside" },
        { key: "totalShots", label: "Shots", unit: "shot" },
        { key: "shotsOnTarget", label: "Shots on target", unit: "shot" },
        { key: "saves", label: "Saves", unit: "save" },
        { key: "blockedShots", label: "Blocked shots", unit: "block" },
        { key: "totalTackles", label: "Tackles", unit: "tackle" }
    ],
    baseball: [
        { key: "batting.hits", label: "Hits", unit: "hit" },
        { key: "batting.homeRuns", label: "Home runs", unit: "homer" },
        { key: "batting.runs", label: "Runs", unit: "run" },
        { key: "pitching.strikeouts", label: "Strikeouts", unit: "strikeout" },
        { key: "batting.walks", label: "Walks", unit: "walk" },
        { key: "batting.doubles", label: "Doubles", unit: "double" },
        { key: "batting.stolenBases", label: "Stolen bases", unit: "steal" },
        { key: "fielding.errors", label: "Errors", unit: "error" }
    ]
};
const MANUAL = { key: "manual", label: "", unit: "count", manual: true };
const sportOf = lg => Live.LEAGUES[lg]?.sport || "football";
const catalogFor = lg => CATALOG[sportOf(lg)] || [];
// older games have no stat on them: they count flags
const statOf = g => g.stat && g.stat.key ? { side: "both", ...g.stat } : { key: "flags", label: "Flags thrown", unit: "flag", side: "both" };
const unitOf = g => statOf(g).unit || "count";
const plural = (n, u) => (n === 1 ? u : /(ss|ch|sh|x)$/.test(u) ? u + "es" : u.endsWith("y") && !/[aeiou]y$/.test(u) ? u.slice(0, -1) + "ies" : u + "s");

/* ---------- ESPN: read the count ---------- */
const leagueOf = g => (g && Live.LEAGUES[g.league]) ? g.league : "nfl";
const espn = {};                                   // gameId -> { value, accepted, state, detail }
const firstNum = v => { const m = String(v ?? "").match(/-?\d+(\.\d+)?/); return m ? Number(m[0]) : 0; };
const countThrown = d => {
    const drives = [...(d.drives?.previous || []), ...(d.drives?.current ? [d.drives.current] : [])];
    let n = 0;
    drives.forEach(dr => (dr.plays || []).forEach(p => { n += (String(p.text || "").match(/penalty on/gi) || []).length; }));
    return n;
};
const countAccepted = d => (d.boxscore?.teams || []).reduce((s, t) =>
    s + (Number(String((t.statistics || []).find(x => x.label === "Penalties")?.displayValue || "").split("-")[0]) || 0), 0);
// ESPN's team stats, flattened: "key" -> value for baseball's grouped box score as "group.key"
function teamStats(t) {
    const m = {};
    (t.statistics || []).forEach(s => { if (Array.isArray(s.stats)) s.stats.forEach(x => { m[s.name + "." + x.name] = x.displayValue; }); else m[s.name] = s.displayValue; });
    return m;
}
function readStat(d, stat) {
    const comp = d.header?.competitions?.[0]?.competitors || [];
    const sideOfTeamId = id => comp.find(c => String(c.id) === String(id) || String(c.team?.id) === String(id))?.homeAway;
    const per = { home: 0, away: 0 };
    if (stat.key === "flags") { per.home = countThrown(d); }                         // plays don't say whose flag it was, so this is always both teams
    else if (stat.key === "td" || stat.key === "fg") {
        const want = stat.key === "td" ? "TD" : "FG";
        (d.scoringPlays || []).forEach(p => { if ((p.type?.abbreviation || p.scoringType?.abbreviation) === want) { const side = sideOfTeamId(p.team?.id); if (side) per[side]++; } });
    } else {
        (d.boxscore?.teams || []).forEach(t => { const side = t.homeAway || sideOfTeamId(t.team?.id); if (side) per[side] = firstNum(teamStats(t)[stat.key]); });
    }
    const side = stat.side || "both";
    return side === "home" ? per.home : side === "away" ? per.away : per.home + per.away;
}

async function loadEspn(g) {
    if (!g.gameId) return;
    try {
        const lg = leagueOf(g), d = await Live.getJSON(Live.url(lg, `${Live.LEAGUES[lg].path}/summary?event=${encodeURIComponent(g.gameId)}`), 20000);
        const st = d.header?.competitions?.[0]?.status?.type, stat = statOf(g);
        const e = espn[g.gameId] = { value: stat.key === "manual" ? null : readStat(d, stat), accepted: stat.key === "flags" ? countAccepted(d) : null, state: st?.state || "pre", detail: st?.shortDetail || "" };
        const cur = Store.recs("flaggame").find(x => x.id === g.id);
        // ESPN is ahead of the taps: catch up (never goes down, and stops once a winner is picked)
        if (cur && e.value != null && cur.autoSync !== false && !cur.winner && e.value > (cur.flags || 0)) Store.putRec({ ...cur, flags: e.value });
    } catch (err) { console.error("pots", err); }
}

/* ---------- Data ---------- */
const games = () => Store.recs("flaggame").filter(g => !g.deleted).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
const playersOf = gid => Store.recs("flagplayer").filter(p => p.gameId === gid && !p.removed).sort((a, b) => a.createdAt - b.createdAt);
const fresh = id => Store.recs("flaggame").find(g => g.id === id);
function calc(g) {
    const ps = playersOf(g.id), paid = ps.filter(p => p.paid).length, each = (g.flags || 0) * (g.price || 0), pot = each * ps.length;
    return { ps, n: ps.length, paid, unpaid: ps.length - paid, each, pot, collected: each * paid, owed: each * (ps.length - paid) };
}

let tab = readLS("bwmb.flagTab", "");
let spinning = false;

const matchEvent = (events, p) => events.find(e => {
    const ab = (e.competitions?.[0]?.competitors || []).map(c => c.team?.abbreviation);
    return ab.includes(p.away[0]) && ab.includes(p.home[0]);
});
async function relink(g) {
    const t = new Date(g.start), ymd = `${t.getFullYear()}${pad(t.getMonth() + 1)}${pad(t.getDate())}`;
    const p = PLAN.find(x => x.name === g.name) || (g.awayAbbr && g.homeAbbr ? { away: [g.awayAbbr], home: [g.homeAbbr] } : null); if (!p) return;
    try {
        const lg = leagueOf(g), events = (await Live.getJSON(Live.url(lg, `${Live.LEAGUES[lg].path}/scoreboard?dates=${ymd}&limit=100${lg === "ncaaf" ? "&groups=80" : ""}`), 0)).events || [];
        const ev = matchEvent(events, p);
        if (ev) { Store.putRec({ ...fresh(g.id), gameId: ev.id, start: ev.date }); await loadEspn(fresh(g.id)); }
        else alert("ESPN doesn't list this game yet. Keep tapping +1 by hand and try again later.");
    } catch { alert("Couldn't reach ESPN."); }
    render();
}

/* ---------- Render ---------- */
function render() {
    const gs = games();
    if (!gs.some(g => g.id === tab) && tab !== "summary" && tab !== "add") tab = gs[0]?.id || "";
    if (!gs.length && tab === "add") { $("fl-tabs").parentElement.hidden = true; return renderAdd(gs); }
    $("fl-tabs").innerHTML = gs.map(g => `<button type="button" data-tab="${esc(g.id)}" class="${g.id === tab ? "on" : ""}" role="tab">${esc(g.name)}</button>`).join("")
        + (gs.length ? `<button type="button" data-tab="add" class="${tab === "add" ? "on" : ""}" role="tab">+ New pot</button>` : "")
        + (gs.length ? `<button type="button" data-tab="summary" class="${tab === "summary" ? "on" : ""}" role="tab">Summary</button>` : "");
    $("fl-tabs").parentElement.hidden = !gs.length;
    if (!gs.length) {
        $("fl-app").innerHTML = `<section class="panel panel-wide fl-hero"><div class="fl-big-emoji">🏈</div>
            <h2>Pots</h2>
            <p class="hint">Pick any game in any sport and something to count (flags, touchdowns, 3-pointers, corners, home runs, or your own thing). Everybody chips in for every count, and at the end one player wins the pot.</p>
            <button class="btn primary fl-bigbtn" id="fl-setup" type="button">Start a pot</button></section>`;
        return;
    }
    if (tab === "summary") return renderSummary(gs);
    if (tab === "add") return renderAdd(gs);
    const g = gs.find(x => x.id === tab); renderGame(g);
}

function renderGame(g) {
    const c = calc(g), e = espn[g.gameId], done = !!g.winner, stat = statOf(g), unit = unitOf(g);
    const others = games().filter(x => x.id !== g.id && playersOf(x.id).length);
    $("fl-app").innerHTML = `
    <section class="panel panel-wide fl-stage">
        <div class="panel-head"><h2><span class="tag tag-gold">POT</span> ${esc(g.name)} <small class="muted">· ${esc(statOf(g).label || "Your count")}</small></h2><span class="page-info">${esc(g.time || "")}</span></div>
        <div class="fl-counter" aria-live="polite"><span class="fl-num" id="fl-count">${g.flags || 0}</span><span class="fl-cap">${esc((statOf(g).label || "Count").toUpperCase())}</span></div>
        <div class="fl-actions">
            <button class="btn fl-plus" id="fl-plus" type="button" ${done ? "disabled" : ""}>+1 ${esc(unitOf(g).toUpperCase())}</button>
            <button class="btn ghost" id="fl-minus" type="button" ${done || !g.flags ? "disabled" : ""}>−1 (oops)</button>
        </div>
        <p class="hint fl-espn">${stat.manual ? `Counted by hand: tap +1 each time it happens.`
            : !g.gameId ? `Not linked to ESPN, so this is counted by hand. <button class="btn ghost sm" id="fl-link" type="button">Link to ESPN</button>`
            : e ? `ESPN box score: <b>${e.value}</b> ${esc(String(plural(e.value, unit)))}${e.accepted != null ? ` (<b>${e.accepted}</b> accepted)` : ""}${stat.side && stat.side !== "both" ? ` · ${stat.side} team only` : ""} · ${esc(e.detail)}`
                  : "Reading ESPN…"}
            ${g.gameId && !stat.manual ? `<label class="fl-check"><input type="checkbox" id="fl-auto" ${g.autoSync !== false ? "checked" : ""}> Catch up to ESPN's count automatically</label>` : ""}</p>
        <div class="fl-tiles">
            <div class="fl-tile"><span>PLAYERS</span><b>${c.n}</b></div>
            <div class="fl-tile"><span>EACH OWES</span><b>${money(c.each)}</b><small>${money(g.price)} per ${esc(unit)}</small></div>
            <div class="fl-tile gold"><span>THE POT</span><b>${money(c.pot)}</b></div>
            <div class="fl-tile good"><span>COLLECTED</span><b>${money(c.collected)}</b><small>${c.paid} paid</small></div>
            <div class="fl-tile bad"><span>STILL OWED</span><b>${money(c.owed)}</b><small>${c.unpaid} not paid</small></div>
        </div>
        <label class="fl-price">Cost per ${esc(unit)} ($) <input id="fl-price" type="number" min="0" step="0.05" value="${g.price}" ${done ? "disabled" : ""}></label>
    </section>

    <section class="panel panel-wide">
        <div class="panel-head"><h2><span class="tag">PLAYERS</span> Who's in (${c.n})</h2></div>
        <form id="fl-add" class="form inline" novalidate>
            <input id="fl-name" type="text" maxlength="60" placeholder="Add names (comma separated)" aria-label="Player names" autocomplete="off">
            <button class="btn primary" type="submit">Add</button>
        </form>
        ${others.length ? `<div class="row-btns"><select id="fl-copy" aria-label="Copy players"><option value="">Copy players from…</option>${others.map(o => `<option value="${esc(o.id)}">${esc(o.name)}</option>`).join("")}</select></div>` : ""}
        <ul class="fl-players">${c.ps.length ? c.ps.map(p => `
            <li class="fl-player ${p.paid ? "paid" : ""}" data-id="${esc(p.id)}">
                <label class="fl-check"><input type="checkbox" data-paid ${p.paid ? "checked" : ""}> <b>${esc(p.name)}</b></label>
                <span class="fl-owes">${p.paid ? "PAID" : "owes " + money(c.each)}</span>
                <button class="btn ghost sm" data-remove type="button" aria-label="Remove ${esc(p.name)}" ${done ? "disabled" : ""}>✕</button>
            </li>`).join("") : `<li class="empty">No players yet. Add the family above.</li>`}</ul>
    </section>

    <section class="panel panel-wide fl-winner-panel">
        <div class="panel-head"><h2><span class="tag tag-gold">WINNER</span> The Draw</h2></div>
        <div id="fl-winner">${winnerBox(g, c)}</div>
        ${done ? `<div class="row-btns"><button class="btn ghost" id="fl-redo" type="button">Pick again</button></div>`
               : `<button class="btn primary fl-bigbtn" id="fl-pick" type="button" ${c.n ? "" : "disabled"}>🏆 PICK WINNER</button>
                  <p class="hint">Picks one of the ${c.n} players at random and awards the whole pot (${money(c.pot)}). Make sure the count is final first, because tapping locks once there's a winner.</p>`}
    </section>`;
}
const winnerBox = (g, c) => g.winner
    ? `<div class="fl-trophy"><div class="fl-cup">🏆</div><div class="fl-wname">${esc(g.winner.name)}</div><div class="fl-wamt">wins ${money(g.winner.amount)}</div><div class="fl-wsub">${g.winner.flags} ${esc(plural(g.winner.flags, unitOf(g)))} · ${g.winner.players} players · ${money(g.price)} each</div></div>`
    : `<div class="fl-trophy idle"><div class="fl-cup">🏆</div><div class="fl-wsub">No winner yet</div></div>`;

/* New pot: pick a league and a game, then what to count. */
let addEvents = null, addLeague = "nfl", addDate = "", addPick = "", addStat = "", addSide = "both", addPrice = "0.25", addCustom = "";
const addKey = () => addLeague + "|" + addDate;
const isFootball = lg => sportOf(lg) === "football";
const teamsOfEv = ev => { const cs = ev.competitions?.[0]?.competitors || []; return { a: cs.find(c => c.homeAway === "away")?.team, h: cs.find(c => c.homeAway === "home")?.team }; };
function renderAdd(gs) {
    const have = new Set(gs.map(g => g.gameId).filter(Boolean));
    const list = (addEvents || []).filter(ev => !have.has(String(ev.id)));
    const pick = list.find(ev => String(ev.id) === addPick);
    const body = addEvents === null ? `<div class="empty">Loading games&hellip;</div>`
        : !list.length ? `<div class="empty">No games to add for that choice. Try another day.</div>`
        : `<div class="table-wrap"><table class="table">${list.map(ev => {
            const { a, h } = teamsOfEv(ev);
            const when = new Date(ev.date).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
            return `<tr class="${String(ev.id) === addPick ? "fl-picked" : ""}"><td><b>${esc(a?.shortDisplayName)} @ ${esc(h?.shortDisplayName)}</b><div class="muted">${esc(when)}</div></td>
                <td><button class="btn ${String(ev.id) === addPick ? "ghost" : "primary"} sm" type="button" data-pickgame="${esc(ev.id)}">${String(ev.id) === addPick ? "Selected" : "Pick"}</button></td></tr>`;
        }).join("")}</table></div>`;
    const cat = catalogFor(addLeague);
    if (!addStat || (addStat !== "manual" && !cat.some(x => x.key === addStat))) addStat = cat[0]?.key || "manual";
    const cur = cat.find(x => x.key === addStat);
    const sides = pick ? (() => { const { a, h } = teamsOfEv(pick); return [["both", "Both teams combined"], ["away", `${a?.shortDisplayName || "Away"} only`], ["home", `${h?.shortDisplayName || "Home"} only`]]; })() : [];
    const config = !pick ? `<p class="hint">Pick a game above to choose what to count.</p>` : `
        <div class="fl-config">
            <h3>${esc(teamsOfEv(pick).a?.shortDisplayName)} @ ${esc(teamsOfEv(pick).h?.shortDisplayName)}</h3>
            <label>What are we counting?
                <select id="fl-stat">${cat.map(x => `<option value="${esc(x.key)}" ${x.key === addStat ? "selected" : ""}>${esc(x.label)}${x.key === "flags" ? " (all penalty flags)" : ""}</option>`).join("")}
                <option value="manual" ${addStat === "manual" ? "selected" : ""}>Something else (count by hand)&hellip;</option></select></label>
            ${addStat === "manual" ? `<label>Name it <input id="fl-custom" type="text" maxlength="40" placeholder="e.g. Cowboys fans booing" value="${esc(addCustom)}"></label>` : ""}
            ${addStat !== "manual" ? `<label>Whose count?
                <select id="fl-side" ${cur?.bothOnly ? "disabled" : ""}>${sides.map(([k, l]) => `<option value="${k}" ${(cur?.bothOnly ? "both" : addSide) === k ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>` : ""}
            <label>Cost per count ($) <input id="fl-newprice" type="number" min="0" step="0.05" value="${esc(addPrice)}"></label>
            <button class="btn primary" type="button" id="fl-create">Create pot</button>
            ${addStat !== "manual" ? `<p class="hint">The count comes from ESPN's live box score and updates by itself. You can still tap +1 or -1 to fix it.</p>` : `<p class="hint">Nothing to read from ESPN for this one, so someone taps +1 each time it happens.</p>`}
        </div>`;
    $("fl-app").innerHTML = `<section class="panel panel-wide">
        <div class="panel-head"><h2><span class="tag tag-gold">NEW</span> Start a pot</h2></div>
        <p class="hint">1. Pick a game. 2. Pick what to count. Everybody chips in per count, and one player wins the pot at the end.</p>
        <div class="form inline">
            <select id="fl-league" aria-label="League">${Object.entries(Live.LEAGUES).map(([k, v]) => `<option value="${k}" ${k === addLeague ? "selected" : ""}>${esc(v.label)}</option>`).join("")}</select>
            <input id="fl-date" type="date" value="${esc(addDate)}" aria-label="Day (leave empty for the current games)">
            <button class="btn ghost sm" id="fl-week" type="button" ${addDate ? "" : "disabled"}>${isFootball(addLeague) ? "This week" : "Today"}</button>
        </div>${body}</section>
        <section class="panel panel-wide">${config}</section>`;
    if (addEvents === null) {
        const key = addKey(), lg = addLeague, L = Live.LEAGUES[lg], path = L.path + "/scoreboard";
        const q = addDate ? `${path}?dates=${addDate.replace(/-/g, "")}&limit=100${L.board.includes("groups=") ? "&" + L.board.match(/groups=\d+/)[0] : ""}` : L.board;
        Live.getJSON(Live.url(lg, q), 60000)
            .then(d => { if (key === addKey()) addEvents = (d.events || []).sort((x, y) => x.date.localeCompare(y.date)); })
            .catch(() => { if (key === addKey()) addEvents = []; }).then(() => { if (tab === "add") render(); });
    }
}
function createPot() {
    const ev = (addEvents || []).find(e => String(e.id) === addPick); if (!ev) return;
    const { a, h } = teamsOfEv(ev); if (!a || !h) return;
    const cat = catalogFor(addLeague), item = cat.find(x => x.key === addStat);
    const price = Number(addPrice);
    if (!(price >= 0)) return alert("Enter what each count costs.");
    let stat;
    if (addStat === "manual") {
        const name = addCustom.trim(); if (!name) return alert("Name what you're counting.");
        stat = { key: "manual", label: name.slice(0, 40), unit: "count", side: "both" };
    } else stat = { key: item.key, label: item.label, unit: item.unit, side: item.bothOnly ? "both" : addSide };
    const rid = `flg:${new Date(ev.date).getFullYear()}:${ev.id}:${stat.key.replace(/[^A-Za-z0-9]/g, "")}`;
    if (Store.recs("flaggame").some(g => g.id === rid && !g.deleted)) return alert("There's already a pot counting that for this game.");
    Store.putRec({ id: rid, mode: "flaggame", order: 10 + games().length, year: new Date(ev.date).getFullYear(), league: addLeague, stat,
        name: `${a.shortDisplayName} vs ${h.shortDisplayName}`,
        time: new Date(ev.date).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: "America/Chicago", timeZoneName: "short" }),
        away: a.shortDisplayName, home: h.shortDisplayName, awayAbbr: a.abbreviation, homeAbbr: h.abbreviation,
        gameId: String(ev.id), start: ev.date, price, flags: 0, autoSync: stat.key !== "manual", winner: null });
    addPick = ""; addStat = ""; addCustom = "";
    tab = rid; writeLS("bwmb.flagTab", tab);
    render(); loadAllEspn().then(safeRender);
}
function renderSummary(gs) {
    let flags = 0, pot = 0, coll = 0, owed = 0;
    const rows = gs.map(g => {
        const c = calc(g); flags += g.flags || 0; pot += c.pot; coll += c.collected; owed += c.owed;
        return `<tr><td><b>${esc(g.name)}</b><div class="muted">${esc(g.time || "")}</div></td><td>${g.flags || 0} <span class="muted">${esc(plural(g.flags || 0, unitOf(g)))}</span></td><td>${c.n}</td><td>${money(c.pot)}</td><td>${money(c.collected)}</td>
            <td>${g.winner ? `<b class="fl-gold">🏆 ${esc(g.winner.name)}</b> <span class="muted">${money(g.winner.amount)}</span>` : "<span class='muted'>Not picked</span>"}</td></tr>`;
    }).join("");
    $("fl-app").innerHTML = `
    <section class="panel panel-wide fl-stage">
        <div class="panel-head"><h2><span class="tag tag-gold">SUMMARY</span> All games</h2></div>
        <div class="fl-tiles">
            <div class="fl-tile"><span>TOTAL COUNTS</span><b>${flags}</b></div>
            <div class="fl-tile gold"><span>TOTAL POTS</span><b>${money(pot)}</b></div>
            <div class="fl-tile good"><span>COLLECTED</span><b>${money(coll)}</b></div>
            <div class="fl-tile bad"><span>STILL OWED</span><b>${money(owed)}</b></div>
        </div>
    </section>
    <section class="panel panel-wide">
        <div class="table-wrap"><table class="table"><tr><th>Game</th><th>Count</th><th>Players</th><th>Pot</th><th>Collected</th><th>Winner</th></tr>${rows}</table></div>
    </section>`;
}

/* ---------- Actions ---------- */
document.addEventListener("click", async e => {
    const t = e.target;
    if (t.closest("#fl-tabs [data-tab]")) { tab = t.closest("[data-tab]").dataset.tab; writeLS("bwmb.flagTab", tab); return render(); }
    if (t.id === "fl-setup") { tab = "add"; return render(); }
    if (t.id === "fl-week") { addDate = ""; addEvents = null; addPick = ""; return render(); }
    const ag = t.closest("[data-pickgame]"); if (ag) { addPick = ag.dataset.pickgame; return render(); }
    if (t.id === "fl-create") { addPrice = $("fl-newprice")?.value ?? addPrice; addCustom = $("fl-custom")?.value ?? addCustom; return createPot(); }
    const g = fresh(tab);
    if (t.id === "fl-plus" && g && !g.winner) { Store.putRec({ ...g, flags: (g.flags || 0) + 1 }); return render(); }
    if (t.id === "fl-minus" && g && !g.winner && g.flags > 0) { Store.putRec({ ...g, flags: g.flags - 1, autoSync: false }); return render(); }   // a manual -1 turns auto catch-up off so ESPN doesn't undo it
    if (t.id === "fl-link" && g) return relink(g);
    if (t.id === "fl-pick" && g) return pickWinner(g);
    if (t.id === "fl-redo" && g && confirm("Clear the winner and pick again?")) { Store.putRec({ ...g, winner: null }); return render(); }
    const li = t.closest(".fl-player");
    if (li && t.hasAttribute("data-remove")) { const p = Store.recs("flagplayer").find(x => x.id === li.dataset.id); if (p) Store.putRec({ ...p, removed: true }); return render(); }
});
document.addEventListener("change", e => {
    const t = e.target, g = fresh(tab);
    if (t.id === "fl-league") { addLeague = t.value; addEvents = null; addPick = ""; addStat = ""; addSide = "both"; return render(); }
    if (t.id === "fl-date") { addDate = t.value; addEvents = null; addPick = ""; return render(); }
    if (t.id === "fl-stat") { addStat = t.value; return render(); }
    if (t.id === "fl-side") { addSide = t.value; return; }
    if (t.id === "fl-newprice") { addPrice = t.value; return; }
    if (t.id === "fl-custom") { addCustom = t.value; return; }
    if (t.id === "fl-auto" && g) { Store.putRec({ ...g, autoSync: t.checked }); render(); }
    else if (t.id === "fl-price" && g) { const v = Number(t.value); if (v >= 0) Store.putRec({ ...g, price: v }); render(); }
    else if (t.id === "fl-copy" && g && t.value) {
        const have = new Set(playersOf(g.id).map(p => p.name.toLowerCase()));
        playersOf(t.value).filter(p => !have.has(p.name.toLowerCase())).forEach(p => addPlayer(g.id, p.name));
        render();
    } else if (t.hasAttribute("data-paid")) {
        const p = Store.recs("flagplayer").find(x => x.id === t.closest(".fl-player").dataset.id);
        if (p) Store.putRec({ ...p, paid: t.checked }); render();
    }
});
document.addEventListener("submit", e => {
    if (e.target.id !== "fl-add") return;
    e.preventDefault();
    const g = fresh(tab); if (!g) return;
    const have = new Set(playersOf(g.id).map(p => p.name.toLowerCase()));
    $("fl-name").value.split(",").map(s => s.trim()).filter(Boolean).forEach(n => { if (!have.has(n.toLowerCase())) { have.add(n.toLowerCase()); addPlayer(g.id, n); } });
    render(); $("fl-name")?.focus();
});
const addPlayer = (gid, name) => Store.putRec({ id: `flp:${gid}:${Store.uid()}`, mode: "flagplayer", gameId: gid, name: name.slice(0, 60), paid: false, removed: false });

/* The draw: a short name shuffle, then the winner. The winner is chosen up front with a secure random number. */
async function pickWinner(g) {
    const ps = playersOf(g.id); if (!ps.length || spinning) return;
    spinning = true;
    const c = calc(g), r = new Uint32Array(1); crypto.getRandomValues(r);
    const win = ps[r[0] % ps.length], box = $("fl-winner");
    $("fl-pick").disabled = true;
    for (let i = 0; i < 22; i++) {
        box.innerHTML = `<div class="fl-trophy spin"><div class="fl-cup">🏆</div><div class="fl-wname">${esc(ps[Math.floor(Math.random() * ps.length)].name)}</div></div>`;
        await new Promise(res => setTimeout(res, 50 + i * i * 0.6));
    }
    Store.putRec({ ...fresh(g.id), winner: { playerId: win.id, name: win.name, amount: c.pot, flags: g.flags || 0, players: c.n, at: Date.now() } });
    spinning = false; render();
}

const loadAllEspn = () => Promise.all(games().map(loadEspn));
// re-render when new data syncs in, but never while someone is typing a name or mid-draw
const safeRender = () => { if (spinning || document.activeElement?.id === "fl-name" || document.activeElement?.id === "fl-price") return; render(); };
window.addEventListener("storage", safeRender);
render();
loadAllEspn().then(safeRender);
setInterval(() => { if (!document.hidden) loadAllEspn().then(safeRender); }, 30000);
