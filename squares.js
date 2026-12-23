/* ============================================================
   Squares: a 10 x 10 board. Away team's digits run across the top, home team's down the side.
   Buddies claim squares, an admin draws the numbers (which locks the board), then the score
   at each chosen interval (Q1, half, Q3, final) picks the winning square: last digit of each score.
   ============================================================ */
const $ = id => document.getElementById(id);
const { esc } = Store;
const money = n => (n < 0 ? "-$" : "$") + Math.abs(n).toLocaleString(undefined, { maximumFractionDigits: 2 });
const PERIOD = { q1: 1, q2: 2, q3: 3, final: 4 };
const readLS = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
const writeLS = (k, v) => { try { localStorage.setItem(k, v); } catch {} };

let boardId = readLS("bwmb.sqBoard", ""), me = Store.me().uid;                // you are whoever is signed in
const scores = {};                       // boardId -> { state, period, away: [per-period], home: [...], awayTotal, homeTotal }

/* ---------- ESPN score for a linked game ---------- */
async function loadScore(b) {
    if (!b.league || !b.gameId) return;
    try {
        const path = Live.LEAGUES[b.league].path;
        const d = await Live.getJSON(Live.url(b.league, `${path}/summary?event=${encodeURIComponent(b.gameId)}`), 20000);
        const comp = d.header?.competitions?.[0]; if (!comp) return;
        const side = ha => comp.competitors.find(c => c.homeAway === ha) || {};
        const lines = c => (c.linescores || []).map(l => Number(l.value ?? l.displayValue) || 0);
        const a = side("away"), h = side("home");
        scores[b.id] = { state: comp.status?.type?.state || "pre", period: comp.status?.period || 0,
            away: lines(a), home: lines(h), awayTotal: Number(a.score) || 0, homeTotal: Number(h.score) || 0 };
    } catch (e) { console.error("squares", e); }
}

/* Score [away, home] at the end of an interval, or null if it hasn't happened yet. An admin's typed score wins. */
function scoreAt(b, iv) {
    const m = b.manual?.[iv.key];
    if (m && Number.isFinite(m[0]) && Number.isFinite(m[1])) return m;
    const s = scores[b.id]; if (!s) return null;
    // college basketball has two halves, so "halftime" (the q2 interval) is after period 1
    const n = ["ncaam", "ncaaw", "epl", "mls", "ucl", "wc"].includes(b.league) && iv.key === "q2" ? 1 : (PERIOD[iv.key] || 4);
    if (iv.key === "final") return s.state === "post" ? [s.awayTotal, s.homeTotal] : null;
    if (s.state !== "post" && s.period <= n) return null;       // that period is not finished yet
    const sum = arr => arr.slice(0, n).reduce((x, y) => x + y, 0);
    return [sum(s.away), sum(s.home)];
}

/* per = digits covered by each row/column: 1 gives a 10 x 10 board, 2 gives 5 x 5 with two digits per row and column. */
const sizeOf = b => 10 / (b.per === 2 ? 2 : 1);
const perOf = b => (b.per === 2 ? 2 : 1);
function owner(b, claims, sc) {
    if (!b.numbers || !sc) return null;
    const S = sizeOf(b), per = perOf(b);
    const col = Math.floor(b.numbers.away.indexOf(sc[0] % 10) / per), row = Math.floor(b.numbers.home.indexOf(sc[1] % 10) / per);
    return b.numbers.away.indexOf(sc[0] % 10) < 0 || b.numbers.home.indexOf(sc[1] % 10) < 0 ? null : { n: row * S + col, pid: claims[row * S + col] || null };
}
const label = (b, side, i) => b.numbers ? b.numbers[side].slice(i * perOf(b), i * perOf(b) + perOf(b)).join(" · ") : "?";

/* ---------- Page ---------- */
// Next game first, then later ones; games that ended (over ~5 hours ago) go to the bottom, most recent first.
function sortedBoards() {
    const now = Date.now(), t = b => (b.start ? Date.parse(b.start) : Infinity), over = b => t(b) < now - 5 * 3600000;
    return Store.squareBoards().sort((a, b) => over(a) - over(b) || (over(a) ? t(b) - t(a) : t(a) - t(b)));
}
const when = b => b.start ? " · " + new Date(b.start).toLocaleDateString([], { month: "short", day: "numeric" }) : "";
/* Each player's squares and winnings on one board. */
function tallyBoard(b) {
    const claims = Store.squareClaims(b.id), pot = Object.keys(claims).length * b.price, t = {};
    Object.values(claims).forEach(pid => (t[pid] ||= { sq: 0, owes: 0, won: 0 }).sq++);
    Object.values(t).forEach(x => x.owes = x.sq * b.price);
    (b.intervals || []).forEach(iv => {
        const o = owner(b, claims, scoreAt(b, iv));
        if (o?.pid) (t[o.pid] ||= { sq: 0, owes: 0, won: 0 }).won += pot * iv.pct / 100;
    });
    return t;
}
function renderAll(boards) {
    $("sq-all-panel").hidden = boards.length < 2;
    if (boards.length < 2) return;
    const all = {};
    boards.forEach(b => Object.entries(tallyBoard(b)).forEach(([pid, x]) => {
        const a = (all[pid] ||= { boards: 0, sq: 0, owes: 0, won: 0 });
        a.boards++; a.sq += x.sq; a.owes += x.owes; a.won += x.won;
    }));
    const net = x => x.won - x.owes;
    const list = Object.entries(all).map(([pid, x]) => ({ p: Store.profile(pid), ...x })).filter(x => x.p).sort((x, y) => net(y) - net(x));
    $("sq-all").innerHTML = `<tr><th>Player</th><th>Boards</th><th>Squares</th><th>Owes</th><th>Won</th><th>Net</th></tr>` + (list.length ? list.map(x =>
        `<tr><td><b style="color:${esc(x.p.color)}">${esc(x.p.name)}</b></td><td>${x.boards}</td><td>${x.sq}</td><td>${money(x.owes)}</td><td>${money(x.won)}</td><td style="color:var(--${net(x) >= 0 ? "green" : "red"})">${money(net(x))}</td></tr>`
    ).join("") : `<tr><td colspan="6" class="muted">No squares claimed yet.</td></tr>`);
}
function render() {
    drawSymbol();
    const boards = sortedBoards();
    renderAll(boards);
    if (!boards.some(b => b.id === boardId)) boardId = boards[0]?.id || "";
    $("sq-board").innerHTML = boards.length ? boards.map(b => `<option value="${esc(b.id)}" ${b.id === boardId ? "selected" : ""}>${esc(b.name + when(b))}</option>`).join("")
        : `<option value="">No boards yet</option>`;

    const b = Store.squareBoard(boardId);
    $("sq-win-panel").hidden = $("sq-owe-panel").hidden = !b;
    if (!b) {
        $("sq-title").textContent = "No board yet";
        $("sq-info").textContent = "";
        $("sq-rules").textContent = "";
        $("sq-grid-wrap").innerHTML = `<div class="empty">No squares board has been set up. ${Store.isAdmin() ? "" : "An admin creates one on the Admin page."}</div>`;
        if (Store.isAdmin()) $("sq-grid-wrap").querySelector(".empty").append(createLink(true));
        return;
    }
    const S = sizeOf(b), total = S * S, idx = [...Array(S).keys()];
    const claims = Store.squareClaims(b.id), sold = Object.keys(claims).length, pot = sold * b.price;
    $("sq-title").textContent = b.name;
    $("sq-info").textContent = `${sold}/${total} sold · pot ${money(pot)}`;
    $("sq-rules").textContent = b.numbers
        ? "Numbers are drawn and the squares are locked. The last digit of each team's score at each interval picks the winner."
        : Store.sqLocked(b) ? "Picking is closed. The numbers are being drawn."
        : `Squares are ${money(b.price)} each. Tap an empty square to claim it, tap yours to give it back. ${b.drawAt ? "The numbers are drawn at random on " + new Date(b.drawAt).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " (1 day before the game), and that locks the board." : "The admin draws the numbers when the board is ready, which locks it."}`;

    // winners per interval
    const wins = (b.intervals || []).map(iv => {
        const sc = scoreAt(b, iv), o = owner(b, claims, sc);
        return { iv, sc, o, prize: pot * iv.pct / 100 };
    });
    const winSq = new Set(wins.filter(w => w.o).map(w => w.o.n));

    const head = `<tr><th class="sq-corner"></th>${idx.map(c => `<th class="sq-top">${label(b, "away", c)}</th>`).join("")}</tr>`;
    const rows = idx.map(r => `<tr><th class="sq-side">${label(b, "home", r)}</th>${idx.map(c => {
        const n = r * S + c, pid = claims[n], p = pid && Store.profile(pid);
        const cls = ["sq-cell", pid ? "taken" : "free", pid === me ? "mine" : "", winSq.has(n) ? "win" : ""].join(" ");
        return `<td><button type="button" class="${cls}" data-n="${n}" ${p ? `style="--c:${esc(p.color)}"` : ""} title="${p ? esc(p.name) : "Open"}">${p ? (p.symbol ? `<span class="sym">${esc(p.symbol)}</span>` : esc(p.name.slice(0, 3))) : ""}</button></td>`;
    }).join("")}</tr>`).join("");
    $("sq-grid-wrap").innerHTML = `<div class="sq-axis"><span>${esc(b.away.name)} &rarr;</span></div>
        <div class="sq-flex"><div class="sq-axis-v"><span>${esc(b.home.name)} &darr;</span></div>
        <table class="sq-grid ${S === 5 ? "big" : ""}"><thead>${head}</thead><tbody>${rows}</tbody></table></div>`;

    $("sq-winners").innerHTML = `<tr><th>Interval</th><th>Share</th><th>Prize</th><th>Score</th><th>Winner</th></tr>` + wins.map(w => {
        const sc = w.sc ? `${esc(b.away.abbr)} ${w.sc[0]} – ${esc(b.home.abbr)} ${w.sc[1]}` : "—";
        const who = !b.numbers ? "Numbers not drawn" : !w.sc ? "Not reached yet" : w.o?.pid ? `<b style="color:${esc(Store.profile(w.o.pid)?.color || "#aaa")}">${esc(Store.profile(w.o.pid)?.name || "Unknown")}</b>` : "Unsold square";
        return `<tr><td>${esc(w.iv.label)}</td><td>${w.iv.pct}%</td><td>${money(w.prize)}</td><td>${sc}</td><td>${who}</td></tr>`;
    }).join("");

    const tally = {};
    Object.values(claims).forEach(pid => (tally[pid] ||= { sq: 0, won: 0 }).sq++);
    wins.forEach(w => { if (w.o?.pid) (tally[w.o.pid] ||= { sq: 0, won: 0 }).won += w.prize; });
    const net = x => x.won - x.sq * b.price;
    const list = Object.entries(tally).map(([pid, t]) => ({ p: Store.profile(pid), ...t })).filter(x => x.p).sort((x, y) => net(y) - net(x));
    $("sq-owes").innerHTML = `<tr><th>Player</th><th>Squares</th><th>Owes</th><th>Won</th><th>Net</th></tr>` + (list.length ? list.map(x =>
        `<tr><td><b style="color:${esc(x.p.color)}">${esc(x.p.name)}</b></td><td>${x.sq}</td><td>${money(x.sq * b.price)}</td><td>${money(x.won)}</td><td style="color:var(--${net(x) >= 0 ? "green" : "red"})">${money(net(x))}</td></tr>`
    ).join("") : `<tr><td colspan="5" class="muted">No squares claimed yet.</td></tr>`);
}

$("sq-board").onchange = e => { boardId = e.target.value; writeLS("bwmb.sqBoard", boardId); $("sq-error").textContent = ""; refresh(); };
$("sq-grid-wrap").onclick = e => {
    const btn = e.target.closest(".sq-cell"); if (!btn) return;
    $("sq-error").textContent = "";
    const n = Number(btn.dataset.n), claims = Store.squareClaims(boardId);
    try {
        if (claims[n] === me) Store.releaseSquare(boardId, n);
        else if (claims[n]) throw new Error("That square belongs to " + (Store.profile(claims[n])?.name || "someone else") + ".");
        else Store.claimSquare(boardId, n);
    } catch (err) { $("sq-error").textContent = err.message; }
    render();
};

const loadAll = () => Promise.all(Store.squareBoards().map(loadScore));
async function refresh() { await Store.autoDrawSquares(); render(); await loadAll(); render(); }
// your own symbol: shown on every square you claim, on every board
const SYMBOLS = ["\u{1F525}", "\u{1F410}", "\u{1F451}", "\u{1F4B0}", "\u{1F340}", "\u{1F3AF}", "\u{1F985}", "\u{1F43B}", "\u{1F42F}", "\u2B50", "\u{1F480}", "\u{1F3C8}"];
function drawSymbol() {
    const mine = Store.profile(Store.me().uid)?.symbol || "";
    if (document.activeElement !== $("sq-sym")) $("sq-sym").value = mine;
    $("sq-picks").innerHTML = SYMBOLS.map(s => `<button type="button" class="sq-pick ${s === mine ? "on" : ""}" data-s="${s}" aria-label="Use ${s}">${s}</button>`).join("") +
        (mine ? `<button type="button" class="sq-pick clr" data-s="" aria-label="Clear symbol">Clear</button>` : "");
}
function saveSymbol(v) { try { Store.setSymbol(v); } catch (e) { $("sq-error").textContent = e.message; } render(); }
$("sq-picks").onclick = e => { const b = e.target.closest("button[data-s]"); if (b) saveSymbol(b.dataset.s); };
$("sq-sym").onchange = () => saveSymbol($("sq-sym").value);
$("sq-sym").onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); saveSymbol($("sq-sym").value); } };

window.addEventListener("storage", render);          // a sync pull brought new claims
refresh();
setInterval(() => { Store.autoDrawSquares().then(render); if (!document.hidden) loadAll().then(render); }, 60000);

/* admins can start a board from here: the form lives on the Admin page */
function createLink(big) {
    const a = document.createElement("a");
    a.className = "btn primary" + (big ? "" : " sm");
    a.href = "admin.html?g=" + encodeURIComponent(Store.group().id) + "#sq-form";
    a.textContent = "+ Create a board";
    if (big) a.style.cssText = "display:inline-block;margin-top:12px";
    return a;
}
{ const slot = document.querySelector(".pool-controls"); if (slot && Store.isAdmin()) slot.append(createLink(false)); }
