/* ============================================================
   March Madness bracket (men's tournament).
   One bracket per member. Picks save as you click and lock at the time an admin sets. Scoring: 1, 2, 4, 8, 16, 32 points per
   correct pick by round. Admins enter the teams after Selection Sunday and click the winners as games finish.
   Games are named "<round>-<index>". Round 1 has 32 games (8 per region); game (r, i) is fed by (r-1, 2i) and (r-1, 2i+1).
   Teams are named "<region>-<seed>", so renaming a team never breaks anyone's picks.
   ============================================================ */
const $ = id => document.getElementById(id);
const { esc } = Store;
const ROUND_NAMES = ["", "Round of 64", "Round of 32", "Sweet 16", "Elite 8", "Final Four", "Championship"];
const SEED_ORDER = [[1, 16], [8, 9], [5, 12], [4, 13], [6, 11], [3, 14], [7, 10], [2, 15]];
const GAMES_IN = r => 64 / 2 ** r;                  // games in round r
const PTS = r => 2 ** (r - 1);
const gid = (r, i) => `${r}-${i}`;
const ALL = []; for (let r = 1; r <= 6; r++) for (let i = 0; i < GAMES_IN(r); i++) ALL.push(gid(r, i));

let tab = 0;                                        // 0..3 region, 4 final four
let mode = "mine";                                  // "mine" | "results"
let viewUid = null;                                 // whose bracket is shown (defaults to me)
let saveTimer = 0, draft = null, draftTie = null;   // my picks, edited locally and saved a moment after each click

/* ---------- bracket maths ---------- */
const T = () => Store.tournament();
const teamName = (t, key) => { if (!key) return ""; const [r, s] = key.split("-").map(Number); return t.regions[r]?.teams?.[s - 1] || `#${s}`; };
const seedOf = key => Number(key.split("-")[1]);
function feeders(g) { const [r, i] = g.split("-").map(Number); return r === 1 ? null : [gid(r - 1, 2 * i), gid(r - 1, 2 * i + 1)]; }
function teamsOf(g, picks) {                        // the two teams that meet in game g, given winners so far (null = not known yet)
    const [r, i] = g.split("-").map(Number);
    if (r === 1) { const reg = i >> 3, [a, b] = SEED_ORDER[i & 7]; return [`${reg}-${a}`, `${reg}-${b}`]; }
    return feeders(g).map(f => picks[f] || null);
}
function regionOf(g) { const [r, i] = g.split("-").map(Number); return r === 1 ? i >> 3 : r === 2 ? i >> 2 : r === 3 ? i >> 1 : r === 4 ? i : null; }
function tidy(picks) {                              // drop any pick whose team is no longer in that game (after an earlier pick changed)
    for (let r = 2; r <= 6; r++) for (let i = 0; i < GAMES_IN(r); i++) {
        const g = gid(r, i);
        if (picks[g] && !teamsOf(g, picks).includes(picks[g])) delete picks[g];
    }
    return picks;
}
function eliminated(results) {                      // teams that have lost an official game
    const out = new Set();
    ALL.forEach(g => { if (results[g]) teamsOf(g, results).forEach(t => { if (t && t !== results[g]) out.add(t); }); });
    return out;
}
function score(picks, results) {
    const dead = eliminated(results);
    let pts = 0, best = 0;
    ALL.forEach(g => {
        const r = Number(g[0]);
        if (results[g]) { if (picks[g] === results[g]) { pts += PTS(r); best += PTS(r); } }
        else if (picks[g] && !dead.has(picks[g])) best += PTS(r);
    });
    return { pts, best };
}

/* ---------- state helpers ---------- */
const locked = () => Store.bracketLocked();
const entries = () => Store.bracketEntries();
const myEntry = () => entries().find(e => e.profileId === Store.me().uid);
const nameOf = uid => Store.profile(uid)?.name || "Member";
function shownPicks() {
    if (mode === "results") return T().results;
    if (viewUid === Store.me().uid || !viewUid) return draft ?? (myEntry()?.picks || {});
    return entries().find(e => e.profileId === viewUid)?.picks || {};
}
const canEditPicks = () => mode === "mine" && (viewUid === Store.me().uid || !viewUid) && !locked();
const canEditResults = () => mode === "results" && Store.isAdmin();

/* ---------- drawing ---------- */
function gameCard(t, g, picks, results, dead, editable) {
    const [a, b] = teamsOf(g, mode === "results" ? results : picks);
    const r = Number(g[0]);
    const btn = key => {
        if (!key) return `<button type="button" class="bk-team tbd" disabled><span class="bk-seed"></span><span class="bk-name">TBD</span></button>`;
        const chosen = picks[g] === key, official = results[g];
        let cls = chosen ? " picked" : "";
        if (mode !== "results") {
            if (chosen && official) cls += official === key ? " right" : " wrong";
            else if (dead.has(key)) cls += " dead";
        }
        return `<button type="button" class="bk-team${cls}" data-g="${g}" data-t="${key}" ${editable ? "" : "disabled"} aria-pressed="${chosen}"><span class="bk-seed">${seedOf(key)}</span><span class="bk-name">${esc(teamName(t, key))}</span></button>`;
    };
    return `<div class="bk-game" data-pts="${PTS(r)}">${btn(a)}${btn(b)}</div>`;
}
function column(t, r, idxs, picks, results, dead, editable) {
    return `<div class="bk-col r${r}"><div class="bk-col-h">${ROUND_NAMES[r]} <small>${PTS(r)} pt${PTS(r) > 1 ? "s" : ""}</small></div><div class="bk-col-body">` +
        idxs.map(i => gameCard(t, gid(r, i), picks, results, dead, editable)).join("") + `</div></div>`;
}
function drawBoard() {
    const t = T(), picks = shownPicks(), results = t.results, dead = eliminated(results);
    const editable = canEditPicks() || canEditResults();
    const range = (n, start) => Array.from({ length: n }, (_, k) => start + k);
    let html = "";
    if (tab < 4) {
        html = column(t, 1, range(8, tab * 8), picks, results, dead, editable) + column(t, 2, range(4, tab * 4), picks, results, dead, editable) +
            column(t, 3, range(2, tab * 2), picks, results, dead, editable) + column(t, 4, [tab], picks, results, dead, editable);
    } else {
        const champ = picks[gid(6, 0)];
        html = column(t, 5, [0, 1], picks, results, dead, editable) + column(t, 6, [0], picks, results, dead, editable) +
            `<div class="bk-col r7"><div class="bk-col-h">Champion</div><div class="bk-col-body"><div class="bk-champ">${champ ? `<b>${esc(teamName(t, champ))}</b><span>${seedOf(champ)} seed</span>` : "<span>Not picked yet</span>"}</div></div></div>`;
    }
    $("board").innerHTML = html;
    const total = ALL.filter(g => picks[g]).length;
    $("b-count").textContent = mode === "results" ? `${total} of 63 results entered` : `${total} of 63 picks made`;
    const showTie = mode === "mine" && (viewUid === Store.me().uid || !viewUid);
    $("b-tie").hidden = !showTie;
    if (showTie) { const v = draftTie ?? myEntry()?.tiebreak; if (document.activeElement !== $("b-tiebreak")) $("b-tiebreak").value = v ?? ""; $("b-tiebreak").disabled = locked(); }
}
function drawTabs() {
    const t = T(), names = t.regions.map(r => r.name || "Region");
    $("b-tabs").innerHTML = [...names, "Final Four"].map((n, i) =>
        `<button type="button" data-tab="${i}" class="${i === tab ? "on" : ""}" role="tab" aria-selected="${i === tab}">${esc(n)}</button>`).join("");
}
function drawModes() {
    const opts = [["mine", viewUid && viewUid !== Store.me().uid ? "Their bracket" : "My bracket"]];
    if (Store.isAdmin()) opts.push(["results", "Official results"]);
    $("b-mode").innerHTML = opts.map(([k, l]) => `<button type="button" data-mode="${k}" class="${mode === k ? "on" : ""}" role="radio" aria-checked="${mode === k}">${l}</button>`).join("");
    $("b-mode").hidden = opts.length < 2 && true;
    const list = entries();
    const show = (locked() || Store.isAdmin()) && list.length > 0;
    $("b-who-wrap").hidden = !show;
    if (show) {
        const me = Store.me().uid, sel = viewUid || me;
        const ids = [...new Set([me, ...list.map(e => e.profileId)])];
        $("b-who").innerHTML = ids.map(u => `<option value="${esc(u)}" ${u === sel ? "selected" : ""}>${esc(u === me ? "Me" : nameOf(u))}</option>`).join("");
    }
}
function drawStandings() {
    const t = T(), panel = $("stand-panel"), list = entries();
    panel.hidden = !(locked() || Store.isAdmin()) || list.length === 0;
    if (panel.hidden) return;
    const rows = list.map(e => ({ e, ...score(e.picks, t.results) }));
    const fin = t.finalScore;
    rows.sort((x, y) => y.pts - x.pts || y.best - x.best ||
        (fin != null && x.e.tiebreak != null && y.e.tiebreak != null ? Math.abs(x.e.tiebreak - fin) - Math.abs(y.e.tiebreak - fin) : 0) || nameOf(x.e.profileId).localeCompare(nameOf(y.e.profileId)));
    const dead = eliminated(t.results);
    $("standings").innerHTML = `<thead><tr><th>#</th><th>Player</th><th>Points</th><th>Best case</th><th>Champion pick</th><th>Tiebreaker</th>${Store.isAdmin() ? "<th></th>" : ""}</tr></thead><tbody>` +
        rows.map((r, i) => {
            const c = r.e.picks[gid(6, 0)];
            return `<tr><td>${i + 1}</td><td><b>${esc(nameOf(r.e.profileId))}</b></td><td>${r.pts}</td><td>${r.best}</td>` +
                `<td${c && dead.has(c) ? ' class="bk-out"' : ""}>${c ? esc(teamName(t, c)) : "&mdash;"}</td><td>${r.e.tiebreak ?? "&mdash;"}</td>` +
                (Store.isAdmin() ? `<td><button type="button" class="btn danger" data-del="${esc(r.e.profileId)}">Remove</button></td>` : "") + `</tr>`;
        }).join("") + "</tbody>";
}
function drawHead() {
    const t = T();
    $("b-title").textContent = `March Madness ${t.year || ""}`.trim();
    $("b-lock").textContent = locked() ? "Picks are locked" : "Picks lock " + new Date(t.lock).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    $("b-rules").textContent = locked() ? "Brackets are locked. Standings update as an admin enters results."
        : "Click a team to pick it to win. Click it again to undo. Your picks save automatically, and you can change them until the lock.";
}
function drawAll() {
    const t = T();
    $("setup").hidden = !Store.isAdmin();
    if (Store.isAdmin()) drawSetup(t);
    if (!t) {
        $("b-body").hidden = true; $("stand-panel").hidden = true; $("b-empty").hidden = false;
        $("b-empty").textContent = Store.isAdmin() ? "Enter the field below once the bracket is announced." : "The bracket opens after Selection Sunday. An admin will add the teams.";
        $("b-lock").textContent = "";
        return;
    }
    $("b-empty").hidden = true; $("b-body").hidden = false;
    if (mode === "results" && !Store.isAdmin()) mode = "mine";
    drawHead(); drawModes(); drawTabs(); drawBoard(); drawStandings();
}

/* ---------- admin setup ---------- */
let setupBuilt = false;
function drawSetup(t) {
    if (!setupBuilt) {
        const dflt = ["East", "West", "South", "Midwest"];
        $("s-regions").innerHTML = [0, 1, 2, 3].map(i => `<fieldset class="bk-region"><legend>Region ${i + 1}</legend>
            <input id="s-rn${i}" type="text" maxlength="24" placeholder="Region name" value="${dflt[i]}" aria-label="Region ${i + 1} name">
            <textarea id="s-rt${i}" rows="16" placeholder="1. (1 seed)&#10;2. (16 seed)&#10;one team per line" aria-label="Region ${i + 1} teams, seed 1 to 16"></textarea></fieldset>`).join("");
        const d = new Date(); const y = d.getMonth() >= 6 ? d.getFullYear() + 1 : d.getFullYear();
        $("s-year").value = y;
        const lock = new Date(y, 2, 19, 12, 0);                   // a guess (mid-March, noon); admins set the real tip-off
        $("s-lock").value = toLocalInput(lock.getTime());
        setupBuilt = true;
    }
    if (t && !drawSetup.filled) {
        drawSetup.filled = true;
        $("s-year").value = t.year; $("s-lock").value = toLocalInput(t.lock); $("s-final").value = t.finalScore ?? "";
        t.regions.forEach((r, i) => { $("s-rn" + i).value = r.name; $("s-rt" + i).value = r.teams.join("\n"); });
    }
}
const toLocalInput = ms => { if (!Number.isFinite(ms)) return ""; const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60000); return d.toISOString().slice(0, 16); };
$("s-save").onclick = () => {
    const err = $("s-error"); err.textContent = "";
    const regions = [0, 1, 2, 3].map(i => ({
        name: $("s-rn" + i).value.trim() || `Region ${i + 1}`,
        teams: $("s-rt" + i).value.split("\n").map(x => x.replace(/^\s*\d{1,2}[.)]\s+/, "").trim()).filter(Boolean)
    }));
    const bad = regions.findIndex(r => r.teams.length !== 16);
    if (bad >= 0) { err.textContent = `${regions[bad].name} needs exactly 16 teams (it has ${regions[bad].teams.length}).`; return; }
    const lock = new Date($("s-lock").value).getTime();
    if (!lock) { err.textContent = "Pick the date and time the bracket locks."; return; }
    const prev = T(), fs = $("s-final").value;
    try {
        Store.saveTournament({ year: Number($("s-year").value) || new Date().getFullYear(), regions, lock, results: prev?.results || {}, finalScore: fs === "" ? null : Number(fs) });
        $("s-msg").textContent = "Saved."; setTimeout(() => { $("s-msg").textContent = ""; }, 3000);
    } catch (e) { err.textContent = e.message; }
};

/* ---------- picking ---------- */
function flushSave() {
    clearTimeout(saveTimer); saveTimer = 0;
    if (!draft && draftTie == null) return;
    const picks = draft ?? (myEntry()?.picks || {}), tie = draftTie ?? myEntry()?.tiebreak ?? null;
    $("b-saved").textContent = "Saving\u2026";
    Promise.resolve().then(() => Store.saveBracketEntry(picks, tie))
        .then(() => { $("b-saved").textContent = "Saved"; draft = null; draftTie = null; })
        .catch(e => { $("b-saved").textContent = ""; $("b-error").textContent = e.message || "Couldn't save."; });
}
$("board").onclick = e => {
    const b = e.target.closest("button[data-g]"); if (!b) return;
    const g = b.dataset.g, key = b.dataset.t;
    $("b-error").textContent = "";
    if (canEditResults()) {
        const t = T(), res = { ...t.results };
        if (res[g] === key) delete res[g]; else res[g] = key;
        tidy(res);
        try { Store.saveTournament({ ...t, results: res }); } catch (er) { $("b-error").textContent = er.message; }
        return;
    }
    if (!canEditPicks()) return;
    const picks = { ...(draft ?? (myEntry()?.picks || {})) };
    if (picks[g] === key) delete picks[g]; else picks[g] = key;
    draft = tidy(picks);
    drawBoard();
    $("b-saved").textContent = "";
    clearTimeout(saveTimer); saveTimer = setTimeout(flushSave, 500);
};
$("b-tiebreak").oninput = () => { const v = $("b-tiebreak").value; draftTie = v === "" ? null : Math.max(0, Math.min(400, Math.round(Number(v)))); clearTimeout(saveTimer); saveTimer = setTimeout(flushSave, 800); };
$("b-tabs").onclick = e => { const b = e.target.closest("button[data-tab]"); if (!b) return; tab = Number(b.dataset.tab); drawTabs(); drawBoard(); };
$("b-mode").onclick = e => { const b = e.target.closest("button[data-mode]"); if (!b) return; mode = b.dataset.mode; drawModes(); drawBoard(); };
$("b-who").onchange = () => { viewUid = $("b-who").value; mode = "mine"; drawAll(); };
$("standings").onclick = e => {
    const b = e.target.closest("button[data-del]"); if (!b) return;
    if (!confirm(`Remove ${nameOf(b.dataset.del)}'s bracket? This can't be undone.`)) return;
    Store.deleteBracketEntry(b.dataset.del).catch(er => { $("b-error").textContent = er.message; });
};

window.addEventListener("storage", () => { if (!saveTimer) drawAll(); else drawStandings(); });
window.addEventListener("beforeunload", () => { if (saveTimer) flushSave(); });
drawAll();
setInterval(() => { if (T() && !$("b-body").hidden) drawHead(); }, 30000);      // the lock arrives while the page is open
