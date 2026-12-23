/* ============================================================
   Group bracket page. The superadmin builds each tournament once (March Madness, World Cup...); a group's admins add it
   here ("pull" it down) and every member fills in one bracket. Picks save as you click and lock at the tournament's lock time.
   Scoring: 1 point for a correct first-round pick, doubling each round. Official results come from the shared tournament.
   ============================================================ */
const $ = id => document.getElementById(id);
const { esc } = Store;

let curId = new URLSearchParams(location.search).get("t") || null;
let tab = 0, viewUid = null;                         // region tab; whose bracket is shown (null = mine)
let saveTimer = 0, draft = null, draftTie = null;    // my picks, edited locally and saved a moment after each click

const T = () => (curId && Store.tournament(curId)) || null;
const S = () => { const t = T(); return t && t.regions.length && BK.isPow2(t.regions[0].teams.length * t.regions.length) ? BK.structure(t) : null; };
const locked = () => !!curId && Store.bracketLocked(curId);
const entries = () => (curId ? Store.bracketEntries(curId) : []);
const me = () => Store.me().uid;
const myEntry = () => entries().find(e => e.profileId === me());
const nameOf = uid => Store.profile(uid)?.name || "Member";
const mineShown = () => !viewUid || viewUid === me();
function shownPicks() {
    if (mineShown()) return draft ?? (myEntry()?.picks || {});
    return entries().find(e => e.profileId === viewUid)?.picks || {};
}
const canEditPicks = () => mineShown() && !locked();

/* ---------- which bracket ---------- */
function pickCurrent() {
    const list = Store.pulledTournaments();
    if (!list.some(t => t.id === curId)) { curId = list[0]?.id || null; tab = 0; viewUid = null; draft = null; draftTie = null; }
}
function drawPicker() {
    const list = Store.pulledTournaments(), admin = Store.isAdmin(), avail = Store.availableTournaments();
    $("pick-panel").hidden = !(admin || list.length > 1);
    $("p-tabs").hidden = list.length < 2;
    $("p-tabs").innerHTML = list.map(t => `<button type="button" data-t="${esc(t.id)}" class="${t.id === curId ? "on" : ""}" role="tab" aria-selected="${t.id === curId}">${esc(t.name)}${t.year ? " " + esc(String(t.year)) : ""}</button>`).join("");
    $("p-admin").hidden = !admin;
    if (!admin) return;
    $("p-hint").textContent = avail.length
        ? "The site's brackets are built once for everyone. Add one to your group and your members can start picking."
        : (list.length ? "Every available bracket is already in your group. New ones show up here when they're published." : "No brackets are published yet. They appear here as soon as one is ready to add.");
    $("p-avail").innerHTML = avail.map(t => `<div class="bk-av"><span><b>${esc(t.name)}</b>${t.year ? " " + esc(String(t.year)) : ""} <small class="muted">locks ${esc(fmtLock(t.lock))}</small></span><button type="button" class="btn primary" data-add="${esc(t.id)}">Add to my group</button></div>`).join("") +
        list.map(t => `<div class="bk-av"><span><b>${esc(t.name)}</b>${t.year ? " " + esc(String(t.year)) : ""} <small class="muted">in your group</small></span><button type="button" class="btn ghost" data-rm="${esc(t.id)}">Remove</button></div>`).join("");
}
const fmtLock = ms => new Date(ms).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/* ---------- drawing ---------- */
function drawBoard() {
    const t = T(), s = S(); if (!t || !s) return;
    if (tab >= BK.tabNames(t, s).length) tab = 0;
    const picks = shownPicks();
    $("board").innerHTML = BK.board(esc, t, s, tab, picks, t.results, canEditPicks(), false);
    const total = s.all.filter(g => picks[g]).length;
    $("b-count").textContent = `${total} of ${s.all.length} picks made`;
    const showTie = mineShown();
    $("b-tie").hidden = !showTie;
    if (showTie) { const v = draftTie ?? myEntry()?.tiebreak; if (document.activeElement !== $("b-tiebreak")) $("b-tiebreak").value = v ?? ""; $("b-tiebreak").disabled = locked(); }
}
function drawTabs() {
    const t = T(), s = S(); if (!t || !s) return;
    $("b-tabs").innerHTML = BK.tabNames(t, s).map((n, i) => `<button type="button" data-tab="${i}" class="${i === tab ? "on" : ""}" role="tab" aria-selected="${i === tab}">${esc(n)}</button>`).join("");
    $("b-tabs").hidden = BK.tabNames(t, s).length < 2;
}
function drawWho() {
    const list = entries();
    const show = (locked() || Store.isAdmin()) && list.length > 0;
    $("b-who-wrap").hidden = !show;
    if (!show) return;
    const sel = viewUid || me(), ids = [...new Set([me(), ...list.map(e => e.profileId)])];
    $("b-who").innerHTML = ids.map(u => `<option value="${esc(u)}" ${u === sel ? "selected" : ""}>${esc(u === me() ? "Me" : nameOf(u))}</option>`).join("");
}
function drawStandings() {
    const t = T(), s = S(), panel = $("stand-panel"), list = entries();
    panel.hidden = !t || !s || !(locked() || Store.isAdmin()) || list.length === 0;
    if (panel.hidden) return;
    const rows = list.map(e => ({ e, ...BK.score(s, e.picks, t.results) }));
    const fin = t.finalScore;
    rows.sort((x, y) => y.pts - x.pts || y.best - x.best ||
        (fin != null && x.e.tiebreak != null && y.e.tiebreak != null ? Math.abs(x.e.tiebreak - fin) - Math.abs(y.e.tiebreak - fin) : 0) || nameOf(x.e.profileId).localeCompare(nameOf(y.e.profileId)));
    const dead = BK.eliminated(s, t.results);
    $("s-pts").textContent = `Points: 1 for a correct ${BK.roundName(t, s, 1)} pick, doubling each round up to ${BK.pts(s.total)} for the champion.`;
    $("standings").innerHTML = `<thead><tr><th>#</th><th>Player</th><th>Points</th><th>Best case</th><th>Champion pick</th><th>Tiebreaker</th>${Store.isAdmin() ? "<th></th>" : ""}</tr></thead><tbody>` +
        rows.map((r, i) => {
            const c = r.e.picks[s.champ];
            return `<tr><td>${i + 1}</td><td><b>${esc(nameOf(r.e.profileId))}</b></td><td>${r.pts}</td><td>${r.best}</td>` +
                `<td${c && dead.has(c) ? ' class="bk-out"' : ""}>${c ? esc(BK.teamName(t, c)) : "&mdash;"}</td><td>${r.e.tiebreak ?? "&mdash;"}</td>` +
                (Store.isAdmin() ? `<td><button type="button" class="btn danger" data-del="${esc(r.e.profileId)}">Remove</button></td>` : "") + `</tr>`;
        }).join("") + "</tbody>";
}
function drawHead() {
    const t = T();
    $("b-title").textContent = `${t.name}${t.year ? " " + t.year : ""}`;
    $("b-lock").textContent = locked() ? "Picks are locked" : "Picks lock " + fmtLock(t.lock);
    $("b-rules").textContent = locked() ? "Brackets are locked. Standings update as official results come in."
        : "Click a team to pick it to win. Click it again to undo. Your picks save automatically, and you can change them until the lock.";
}
function drawAll() {
    // nothing to show and nothing an admin could add: this page isn't available, so go back to Scores
    if (Store.bracketsLoaded() && !Store.bracketEnabled()) { location.replace("dashboard.html?g=" + encodeURIComponent(Store.group().id)); return; }
    pickCurrent(); drawPicker();
    const t = T(), s = S();
    if (!t || !s) {
        $("b-body").hidden = true; $("stand-panel").hidden = true; $("b-empty").hidden = false;
        $("b-empty").textContent = Store.isAdmin() ? "No bracket has been added to this group yet. Add one above." : "No bracket is open yet. An admin will add one when it's ready.";
        $("b-lock").textContent = ""; $("b-title").textContent = "Bracket";
        return;
    }
    $("b-empty").hidden = true; $("b-body").hidden = false;
    drawHead(); drawWho(); drawTabs(); drawBoard(); drawStandings();
}

/* ---------- picking ---------- */
function flushSave() {
    clearTimeout(saveTimer); saveTimer = 0;
    if (!draft && draftTie == null) return;
    const id = curId, picks = draft ?? (myEntry()?.picks || {}), tie = draftTie ?? myEntry()?.tiebreak ?? null;
    $("b-saved").textContent = "Saving\u2026";
    Promise.resolve().then(() => Store.saveBracketEntry(id, picks, tie))
        .then(() => { $("b-saved").textContent = "Saved"; draft = null; draftTie = null; })
        .catch(e => { $("b-saved").textContent = ""; $("b-error").textContent = e.message || "Couldn't save."; });
}
$("board").onclick = e => {
    const b = e.target.closest("button[data-g]"); if (!b || !canEditPicks()) return;
    const t = T(), s = S(), g = b.dataset.g, key = b.dataset.t;
    $("b-error").textContent = "";
    const picks = { ...(draft ?? (myEntry()?.picks || {})) };
    if (picks[g] === key) delete picks[g]; else picks[g] = key;
    draft = BK.tidy(s, picks);
    drawBoard();
    $("b-saved").textContent = "";
    clearTimeout(saveTimer); saveTimer = setTimeout(flushSave, 500);
};
$("b-tiebreak").oninput = () => { const v = $("b-tiebreak").value; draftTie = v === "" ? null : Math.max(0, Math.min(400, Math.round(Number(v)))); clearTimeout(saveTimer); saveTimer = setTimeout(flushSave, 800); };
$("b-tabs").onclick = e => { const b = e.target.closest("button[data-tab]"); if (!b) return; tab = Number(b.dataset.tab); drawTabs(); drawBoard(); };
$("b-who").onchange = () => { viewUid = $("b-who").value; drawAll(); };
$("p-tabs").onclick = e => {
    const b = e.target.closest("button[data-t]"); if (!b) return;
    if (saveTimer) flushSave();
    curId = b.dataset.t; tab = 0; viewUid = null; draft = null; draftTie = null; drawAll();
};
$("p-avail").onclick = e => {
    const a = e.target.closest("button[data-add]"), r = e.target.closest("button[data-rm]");
    try {
        if (a) { Store.pullTournament(a.dataset.add); curId = a.dataset.add; }
        else if (r) {
            if (!confirm("Remove this bracket from your group? Members' picks stay saved if you add it back, but nobody can see or edit them until then.")) return;
            Store.unpullTournament(r.dataset.rm);
        }
    } catch (er) { $("b-error").textContent = er.message; }
    drawAll();
};
$("standings").onclick = e => {
    const b = e.target.closest("button[data-del]"); if (!b) return;
    if (!confirm(`Remove ${nameOf(b.dataset.del)}'s bracket? This can't be undone.`)) return;
    Store.deleteBracketEntry(curId, b.dataset.del).catch(er => { $("b-error").textContent = er.message; });
};

window.addEventListener("storage", () => { if (!saveTimer) drawAll(); else { drawStandings(); drawPicker(); } });
window.addEventListener("beforeunload", () => { if (saveTimer) flushSave(); });
drawAll();
setInterval(() => { if (T() && !$("b-body").hidden) drawHead(); }, 30000);      // the lock arrives while the page is open
