const $ = id => document.getElementById(id);
const { esc } = Store;

let type = "single";
const form = $("bet-form");
const fmt = n => (n > 0 ? "+" : "") + n;

const KINDS = [
    ["spread", "Spread"],
    ["ml", "Moneyline"],
    ["total", "Game total (Over/Under)"],
    ["teamtotal", "Team total (one team Over/Under)"],
    ["result", "Match result (home / draw / away)"],      // soccer
    ["btts", "Both teams to score"],                       // soccer
    ["dnb", "Draw no bet"],                                // soccer
    ["dc", "Double chance"],                               // soccer
    ["prop", "Player prop"],
    ["anytime", "Anytime scorer (touchdown / goal / home run)"],
    ["firsttd", "First touchdown scorer"],
    ["firstbasket", "First basket scorer"],
    ["firstgoal", "First goal scorer"],
    ["custom", "Future / special (you grade it)"]
];
// which leagues each bet type is offered in (anything not listed is offered everywhere)
const KIND_LEAGUES = { prop: ["nfl", "nba", "nhl", "mlb"], anytime: ["nfl", "nhl", "mlb"], firsttd: ["nfl"], firstbasket: ["nba"], firstgoal: ["nhl"] };
const SOCCER_LEAGUES = ["epl", "mls", "ucl", "wc"], SOCCER_ONLY = ["result", "btts", "dnb", "dc"];
const ANYTIME_STAT = { nfl: "td_any", nhl: "hk_goals", mlb: "bs_hr" };
const ANYTIME_WORDS = { nfl: "to score a touchdown", nhl: "to score a goal", mlb: "to hit a home run" };
const FIRST_KINDS = { firsttd: "Player to score the first touchdown", firstbasket: "Player to score the first basket", firstgoal: "Player to score the first goal" };
const FIRST_HINTS = {
    firsttd: "Wins if this player scores the game's first touchdown (rushing, receiving, or defensive/special teams). A game with no touchdown has to be graded by hand.",
    firstbasket: "Wins if this player makes the game's first basket (a free throw doesn't count).",
    firstgoal: "Wins if this player scores the game's first goal."
};
// halves, quarters, periods or innings a spread / moneyline / total can be limited to
const PERIODS = {
    football: [["h1", "1st half"], ["h2", "2nd half"], ["q1", "1st quarter"], ["q2", "2nd quarter"], ["q3", "3rd quarter"], ["q4", "4th quarter"]],
    basketball: [["h1", "1st half"], ["h2", "2nd half"], ["q1", "1st quarter"], ["q2", "2nd quarter"], ["q3", "3rd quarter"], ["q4", "4th quarter"]],
    college: [["h1", "1st half"], ["h2", "2nd half"]],
    hockey: [["p1", "1st period"], ["p2", "2nd period"], ["p3", "3rd period"]],
    baseball: [["f5", "First 5 innings"]],
    soccer: [["h1", "1st half"], ["h2", "2nd half"]]
};
const periodsFor = lg => lg === "ncaam" ? PERIODS.college : lg === "ncaaw" ? PERIODS.basketball : ({ nfl: PERIODS.football, ncaaf: PERIODS.football, nba: PERIODS.basketball,
    nhl: PERIODS.hockey, mlb: PERIODS.baseball })[lg] || (SOCCER_LEAGUES.includes(lg) ? PERIODS.soccer : []);
const PERIOD_ADJ = { h1: "1st half", h2: "2nd half", q1: "1st quarter", q2: "2nd quarter", q3: "3rd quarter", q4: "4th quarter", p1: "1st period", p2: "2nd period", p3: "3rd period", f5: "first 5 innings" };
// sensible default stat per position when a player is picked
const DEFAULT_STAT = { QB: "pass_yds", RB: "rush_yds", FB: "rush_yds", WR: "rec_yds", TE: "rec_yds", PK: "fg", K: "fg" };
const POS_ORDER = ["QB", "RB", "FB", "WR", "TE", "PK", "K"];
// quick "X+" buttons for each stat (an "At least" prop is saved as Over X minus 0.5, so 50+ = Over 49.5)
const THRESHOLDS = {
    pass_yds: [200, 250, 300], pass_tds: [1, 2, 3], pass_cmp: [15, 20, 25], pass_att: [25, 30, 35], ints: [1, 2],
    rush_yds: [25, 50, 75, 100], rush_att: [10, 15, 20], rush_tds: [1, 2],
    rec_yds: [25, 50, 75, 100, 125], rec: [3, 4, 5, 6, 8], rec_tds: [1, 2],
    rr_yds: [50, 75, 100, 125], pr_yds: [250, 300, 350], td_any: [1, 2],
    fg: [1, 2, 3], sacks: [1, 2], tackles: [5, 7, 10],
    bk_pts: [10, 15, 20, 25, 30], bk_reb: [4, 6, 8, 10, 12], bk_ast: [3, 5, 7, 10], bk_3pm: [1, 2, 3, 4, 5], bk_stl: [1, 2, 3], bk_blk: [1, 2, 3],
    bk_to: [2, 3, 4], bk_pra: [20, 25, 30, 35, 40], bk_pr: [15, 20, 25, 30], bk_pa: [15, 20, 25, 30], bk_ra: [8, 10, 12, 15],
    hk_goals: [1, 2], hk_ast: [1, 2], hk_pts: [1, 2, 3], hk_sog: [2, 3, 4, 5], hk_hits: [2, 3, 4, 5], hk_blk: [1, 2, 3], hk_saves: [20, 25, 30],
    bs_hits: [1, 2, 3], bs_hr: [1, 2], bs_rbi: [1, 2, 3], bs_runs: [1, 2], bs_bb: [1, 2], bs_so: [1, 2], bs_hrr: [2, 3, 4], bs_k: [4, 5, 6, 7, 8], bs_ha: [4, 5, 6], bs_er: [1, 2, 3], bs_bba: [1, 2, 3]
};
// leagues with player props (college is left out on purpose); first touchdown scorer is NFL only
const PROP_LEAGUES = ["nfl", "nba", "nhl", "mlb"];

/* ---------- Profiles ---------- */
function renderProfiles() {
    const ps = Store.profiles();
    const prevFilter = $("filter").value;
    $("profile").value = Store.me().uid;                         // you are whoever is signed in
    $("share-row").hidden = !Store.group().allowGlobal;
    if (!$("share").dataset.set) { $("share").checked = Store.me().shareDefault; $("share").dataset.set = "1"; }
    $("filter").innerHTML = `<option value="">Everyone</option>` +
        ps.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join("");
    $("filter").value = prevFilter;
}

/* ============================================================
   Leg builder: every field is a dropdown (League > Game > Bet type > picks)
   ============================================================ */
const opts = (items, sel) => items.map(([v, l]) => `<option value="${esc(v)}" ${v === sel ? "selected" : ""}>${esc(l)}</option>`).join("");

function legRow() {
    const row = document.createElement("div");
    row.className = "leg-row";
    row.innerHTML = `
        <div class="leg-grid">
            <label>League
                <select class="f-league">
                    <option value="nfl">NFL</option>
                    <option value="ncaaf">College Football</option>
                    <option value="nba">NBA Basketball</option>
                    <option value="ncaam">College Basketball (Men's)</option>
                    <option value="ncaaw">College Basketball (Women's)</option>
                    <option value="nhl">NHL Hockey</option>
                    <option value="mlb">MLB Baseball</option>
                    <option value="epl">Soccer: Premier League</option>
                    <option value="mls">Soccer: MLS</option>
                    <option value="ucl">Soccer: Champions League</option>
                    <option value="wc">Soccer: World Cup</option>
                </select>
            </label>
            <label class="f-game-wrap">Game <select class="f-game"></select></label>
            <label>Bet type <select class="f-kind">${opts(KINDS, "spread")}</select></label>
            <div class="kind-fields"></div>
            <div class="lines" hidden></div>
        </div>
        <button type="button" class="btn icon rm" aria-label="Remove leg">&times;</button>`;

    row.querySelectorAll(".f-league option").forEach(o => { if (!Store.allowsLeague(o.value)) o.remove(); });   // the group's one sport
    const q = s => row.querySelector(s);
    const st = { games: [], game: null, players: [], loadErr: false };
    row._price = null; row._book = null; row._oddsAt = null;   // set when a sportsbook line is chosen with "Use"
    let token = 0;                                // ignores stale odds responses

    /* ----- games ----- */
    // games in progress are open for live bets; only finished games are closed (the list already leaves those out)
    const locked = g => g.state === "post";
    const isLive = g => !!g && g.state === "in";
    async function loadGames() {
        q(".f-game").innerHTML = `<option>Loading games&hellip;</option>`;
        st.games = []; st.game = null; st.loadErr = false;
        try { st.games = await Live.games(q(".f-league").value); }
        catch (e) { console.error(e); st.loadErr = true; }
        q(".f-game").innerHTML = st.games.length
            ? st.games.map((g, i) => `<option value="${i}" ${locked(g) ? "disabled" : ""}>${esc(g.label)} · ${isLive(g) ? "LIVE " + esc(g.scoreLine) + " · " : ""}${esc(g.detail)}${locked(g) ? " (betting closed)" : ""}</option>`).join("")
            : `<option value="">${st.loadErr ? "Couldn't load games. Try again in a moment." : "No upcoming games"}</option>`;
        const open = st.games.findIndex(g => !locked(g));
        if (open >= 0) q(".f-game").value = String(open);
        pickGame();
    }
    function pickGame() {
        const g = st.games[Number(q(".f-game").value)] || null;
        st.game = g && !locked(g) ? g : null;       // nothing to pick if every game has kicked off
        st.players = [];
        renderFields();
    }

    /* ----- bet-type fields ----- */
    const teamOpts = (withBoth) =>
        (withBoth ? `<option value="">Both teams</option>` : "") +
        (st.game ? st.game.teams.map(t => `<option value="${t.id}">${esc(t.name)}</option>`).join("") : "");
    const sideOpts = `<option value="over">Over</option><option value="under">Under</option>`;
    const periodField = () => {
        const list = periodsFor(q(".f-league").value);
        return list.length ? `<label>Period <select class="f-period"><option value="">Full game</option>${opts(list)}</select></label>` : "";
    };
    // a half / quarter / period bet has its own line, so the full-game line, prefill and sportsbook table don't apply
    function periodChanged() {
        const line = q(".f-line"), p = q(".f-period")?.value;
        if (p && line) { line.value = ""; line.dataset.touched = ""; }
        else if (!p) { const kind = q(".f-kind").value; if (kind === "spread") prefillSpread(); else if (kind === "total" && st.game?.line?.total != null && line) line.value = st.game.line.total; }
        refreshLines();
    }

    function renderFields() {
        const kind = q(".f-kind").value, box = q(".kind-fields");
        q(".f-game-wrap").hidden = kind === "custom";
        if (kind === "custom") {
            box.innerHTML = `<label>What is the bet? <input class="f-custom-text" maxlength="160" placeholder="Chiefs to win the Super Bowl"></label>
                <p class="hint">For futures (championship, win totals, MVP), winning margin, round robins, live micro-bets and anything else. You mark it won or lost yourself.</p>`;
            panel.hidden = true;
            return;
        }
        if (kind === "spread") {
            box.innerHTML = `
                <label>Team <select class="f-team">${teamOpts(false)}</select></label>
                ${periodField()}
                <label>Spread <input type="number" step="0.5" class="f-line" placeholder="-6.5"></label>`;
            q(".f-period") && (q(".f-period").onchange = periodChanged);
            q(".f-line").oninput = e => e.target.dataset.touched = "1";
            q(".f-team").onchange = () => { prefillSpread(); refreshLines(); };
            prefillSpread();
        } else if (kind === "ml") {
            box.innerHTML = `<label>Team to win <select class="f-team">${teamOpts(false)}</select></label>${periodField()}`;
            q(".f-team").onchange = refreshLines;
            q(".f-period") && (q(".f-period").onchange = periodChanged);
        } else if (kind === "total") {
            box.innerHTML = `
                ${periodField()}
                <label>Pick <select class="f-side">${sideOpts}</select></label>
                <label>Total (points, goals or runs) <input type="number" step="0.5" min="0" class="f-line" placeholder="48.5"></label>`;
            q(".f-period") && (q(".f-period").onchange = periodChanged);
            const t = st.game?.line?.total;
            if (t != null) q(".f-line").value = t;
        } else if (kind === "result") {
            const [away, home] = st.game ? st.game.teams : [{ name: "Away" }, { name: "Home" }];
            box.innerHTML = `<label>Result <select class="f-outcome">
                <option value="home">${esc(home.name)} win</option><option value="draw">Draw</option><option value="away">${esc(away.name)} win</option></select></label>`;
        } else if (kind === "dnb") {
            box.innerHTML = `<label>Team (a draw refunds the bet) <select class="f-team">${teamOpts(false)}</select></label>`;
        } else if (kind === "dc") {
            const [away, home] = st.game ? st.game.teams : [{ name: "Away" }, { name: "Home" }];
            box.innerHTML = `<label>Double chance <select class="f-outcome">
                <option value="home,draw">${esc(home.name)} or draw</option><option value="away,draw">${esc(away.name)} or draw</option>
                <option value="home,away">${esc(home.name)} or ${esc(away.name)} (no draw)</option></select></label>`;
        } else if (kind === "btts") {
            box.innerHTML = `<label>Both teams to score <select class="f-side"><option value="yes">Yes</option><option value="no">No</option></select></label>`;
        } else if (kind === "teamtotal") {
            box.innerHTML = `
                <label>Team <select class="f-team">${teamOpts(false)}</select></label>
                ${periodField()}
                <label>Pick <select class="f-side">${sideOpts}</select></label>
                <label>Team points, goals or runs <input type="number" step="0.5" min="0" class="f-line" placeholder="24.5"></label>`;
            q(".f-period") && (q(".f-period").onchange = periodChanged);
        } else if (kind === "prop") {
            const groups = {};
            Live.statsFor(q(".f-league").value).forEach(s => (groups[s.group] ||= []).push([s.key, s.label]));
            box.innerHTML = `
                <label>Team <select class="f-team">${teamOpts(true)}</select></label>
                <label>Player <select class="f-player"><option value="">Loading players&hellip;</option></select></label>
                <label>Stat <select class="f-stat">${Object.entries(groups).map(([g, items]) =>
                    `<optgroup label="${g}">${opts(items)}</optgroup>`).join("")}</select></label>
                <label>Pick <select class="f-side">${sideOpts}<option value="atleast">At least (X+)</option></select></label>
                <label><span class="line-label">Line</span> <input type="number" step="0.5" min="0" class="f-line" placeholder="249.5"></label>
                <div class="quick" hidden></div>`;
            q(".f-team").onchange = renderPlayers;
            q(".f-player").onchange = () => { suggestStat(); syncAtLeast(); refreshLines(); };
            q(".f-stat").onchange = () => { syncAtLeast(); refreshLines(); };
            q(".f-side").onchange = syncAtLeast;
            q(".quick").onclick = e => {
                const n = e.target.dataset.n;
                if (n) { q(".f-line").value = n; q(".f-line").focus(); }
            };
            st.pl = loadPlayers();
        }
        else if (FIRST_KINDS[kind]) {
            box.innerHTML = `
                <label>Team <select class="f-team">${teamOpts(true)}</select></label>
                <label>${FIRST_KINDS[kind]} <select class="f-player"><option value="">Loading players&hellip;</option></select></label>
                <p class="hint">${FIRST_HINTS[kind]}</p>`;
            q(".f-team").onchange = renderPlayers;
            st.pl = loadPlayers();
        } else if (kind === "anytime") {
            const lg = q(".f-league").value;
            box.innerHTML = `
                <label>Team <select class="f-team">${teamOpts(true)}</select></label>
                <label>Player ${ANYTIME_WORDS[lg] || ""} <select class="f-player"><option value="">Loading players&hellip;</option></select></label>
                <p class="hint">${lg === "nfl" ? "Counts rushing and receiving touchdowns, as sportsbooks do." : lg === "nhl" ? "Wins if the player scores at least one goal." : "Wins if the player hits at least one home run."} It stays pending until the game is final or the player does it.</p>`;
            q(".f-team").onchange = renderPlayers;
            st.pl = loadPlayers();
        }
        refreshLines();
    }

    /* ----- sportsbook lines (see odds.js) ----- */
    const panel = q(".lines");
    // editing any field by hand drops a chosen sportsbook price, since it may no longer match
    function clearUsed() {
        row._price = null; row._book = null; row._oddsAt = null;
        panel.querySelectorAll("tr.used").forEach(t => t.classList.remove("used"));
    }
    q(".kind-fields").addEventListener("input", clearUsed);
    q(".kind-fields").addEventListener("change", clearUsed);

    const NO_SNAPSHOT = "No odds have been pulled yet. Lines are pulled once on game days, 3 hours before the first kickoff.";
    let panelAsOf = null;                         // when the lines on screen were pulled
    const showMsg = t => { panel.innerHTML = `<p class="lines-msg">${esc(t)}</p>`; };

    async function refreshLines() {
        const my = ++token, kind = q(".f-kind").value;
        // the sportsbook feed covers NFL and college football only, and has no team totals
        if (!Odds.enabled || !st.game || !["spread", "ml", "total", "prop"].includes(kind) || q(".f-period")?.value || !["nfl", "ncaaf"].includes(q(".f-league").value)) { panel.hidden = true; return; }
        panel.hidden = false;
        if (isLive(st.game)) return showMsg("Live game: the saved lines are from before kickoff. Enter the line and odds from your sportsbook app.");
        const league = q(".f-league").value;

        try {
            if (kind === "prop") {
                const pid = q(".f-player")?.value;
                if (!pid) return showMsg("Pick a player to see sportsbook lines.");
                const p = st.players.find(x => x.id === pid);
                if (!p) return;
                showMsg("Loading lines…");
                const { event, none } = await Odds.forGame(league, st.game);
                if (my !== token) return;
                if (!event) return showMsg(none ? NO_SNAPSHOT : "No sportsbook lines saved for this game.");
                const r = await Odds.propLines(league, event.id, q(".f-stat").value, p.name);
                if (my !== token) return;
                if (r.unsupported) return showMsg("Sportsbooks don't list this stat.");
                if (!r.books.length) return showMsg("No sportsbook lines for this player and stat yet.");
                renderLines("prop", r.books, r.fetchedAt);
            } else {
                showMsg("Loading lines…");
                const { event, fetchedAt, none } = await Odds.forGame(league, st.game);
                if (my !== token) return;
                if (!event || !event.books.length) return showMsg(none ? NO_SNAPSHOT : "No sportsbook lines saved for this game.");
                renderLines(kind, event.books, fetchedAt);
            }
        } catch (e) {
            console.error("odds", e);
            if (my === token) showMsg(e.message === "credits_low" ? "Sportsbook lines are paused to protect this month's free odds credits."
                : e.message === "prop_limit" ? "Today's player-prop lookups are used up. Enter the prop line by hand."
                : "Sportsbook lines aren't available right now.");
        }
    }

    function renderLines(kind, books, fetchedAt) {
        const f = Odds.fmt, order = Odds.bookKeys();
        const homeId = st.game.teams[1].id, teamId = q(".f-team")?.value;
        const side = teamId === homeId ? "home" : "away";
        const team = st.game.teams.find(t => t.id === teamId);
        const rows = [];
        const sorted = books.slice().sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));

        sorted.forEach(b => {
            const label = Odds.bookLabel(b.key);
            if (kind === "spread" && b.spread?.[side]) {
                const s = b.spread[side];
                rows.push({ label, text: `${f(s.point)} (${f(s.price)})`, score: s.point * 1000 + s.price,
                    uses: [{ text: "Use", d: { line: s.point, price: s.price, book: b.key } }] });
            } else if (kind === "ml" && b.ml?.[side] != null) {
                rows.push({ label, text: f(b.ml[side]), score: b.ml[side],
                    uses: [{ text: "Use", d: { price: b.ml[side], book: b.key } }] });
            } else if (kind === "total" && b.total?.point != null) {
                const t = b.total, uses = [];
                if (t.over != null) uses.push({ text: "Over", d: { line: t.point, side: "over", price: t.over, book: b.key } });
                if (t.under != null) uses.push({ text: "Under", d: { line: t.point, side: "under", price: t.under, book: b.key } });
                rows.push({ label, text: `${t.point} · O ${f(t.over)} / U ${f(t.under)}`, uses });
            } else if (kind === "prop") {
                const uses = [];
                if (b.over != null) uses.push({ text: "Over", d: { line: b.line, side: "over", price: b.over, book: b.key } });
                if (b.under != null) uses.push({ text: "Under", d: { line: b.line, side: "under", price: b.under, book: b.key } });
                rows.push({ label, text: `${b.line} · O ${f(b.over)} / U ${f(b.under)}`, uses });
            }
        });
        if (!rows.length) return showMsg("No sportsbook lines for this selection yet.");

        const best = ["spread", "ml"].includes(kind) ? Math.max(...rows.map(r => r.score)) : null;
        const title = kind === "spread" ? `${team?.name || ""} spread` : kind === "ml" ? `${team?.name || ""} moneyline`
            : kind === "total" ? "Game total" : "Player prop";
        const asOf = Odds.pulledAt(fetchedAt);
        panelAsOf = fetchedAt || null;

        panel.innerHTML = `
            <div class="lines-head"><b>Lines by sportsbook</b> <span class="muted">${esc(title)}${asOf ? " \u00b7 <b>odds pulled " + esc(asOf) + "</b>" : ""}</span></div>
            <table class="lines-table"><tbody>${rows.map(r => `
                <tr>
                    <td class="lb">${esc(r.label)}${r.score === best ? ' <span class="best">Best</span>' : ""}</td>
                    <td class="lt">${esc(r.text)}</td>
                    <td class="la">${r.uses.map(u => `<button type="button" class="btn ghost sm" data-use="${esc(JSON.stringify(u.d))}">${u.text}</button>`).join("")}</td>
                </tr>`).join("")}</tbody></table>
            <p class="lines-note muted">Odds are pulled once on game days, 3 hours before the first kickoff, and can have moved since. Confirm in your app before betting.</p>`;
    }

    panel.addEventListener("click", e => {
        const btn = e.target.closest("[data-use]");
        if (!btn) return;
        const d = JSON.parse(btn.dataset.use);
        const line = q(".f-line"), side = q(".f-side");
        if (d.line != null && line) { line.value = d.line; line.dataset.touched = "1"; }
        if (d.side && side) side.value = d.side;
        row._price = d.price; row._book = d.book; row._oddsAt = panelAsOf;
        panel.querySelectorAll("tr.used").forEach(t => t.classList.remove("used"));
        btn.closest("tr").classList.add("used");
        $("book").value = d.book;
        recomputeOdds();
    });

    // "At least" mode: whole numbers only, with quick buttons for the usual thresholds of the chosen stat
    function syncAtLeast() {
        const side = q(".f-side"), line = q(".f-line"), quick = q(".quick");
        if (!side || !line || !quick || q(".f-kind").value !== "prop") return;
        const atLeast = side.value === "atleast";
        line.step = atLeast ? "1" : "0.5";
        line.placeholder = atLeast ? "50" : "249.5";
        q(".line-label").textContent = atLeast ? "At least" : "Line";
        if (atLeast && line.value && !Number.isInteger(Number(line.value))) line.value = "";
        quick.hidden = !atLeast;
        quick.innerHTML = atLeast
            ? (THRESHOLDS[q(".f-stat").value] || [1, 2, 3]).map(n => `<button type="button" class="btn ghost sm" data-n="${n}">${n}+</button>`).join("")
            : "";
    }

    function prefillSpread() {
        const line = q(".f-line"), g = st.game;
        if (!line || !g || line.dataset.touched) { if (line && !g) line.value = ""; return; }
        const abbr = g.teams.find(t => t.id === q(".f-team").value)?.abbr;
        const s = g.line.spread;
        line.value = s == null || !abbr ? "" : (abbr === g.line.fav ? s : -s);
    }

    async function loadPlayers() {
        const sel = q(".f-player"); if (!sel || !st.game) return;
        try {
            const lists = await Promise.all(st.game.teams.map(t => Live.roster(q(".f-league").value, t)));
            st.players = lists.flat();
        } catch (e) { console.error(e); st.players = []; }
        renderPlayers();
    }
    function renderPlayers() {
        const sel = q(".f-player"); if (!sel) return;
        const team = q(".f-team").value;
        const abbr = st.game?.teams.find(t => t.id === team)?.abbr;
        const list = st.players.filter(p => !abbr || p.team === abbr);
        if (!list.length) { sel.innerHTML = `<option value="">No players found</option>`; return; }
        const by = {};
        list.forEach(p => (by[p.pos] ||= []).push(p));
        const order = Object.keys(by).sort((a, b) => {
            const ia = POS_ORDER.indexOf(a), ib = POS_ORDER.indexOf(b);
            return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
        });
        sel.innerHTML = `<option value="">Select a player&hellip;</option>` + order.map(pos =>
            `<optgroup label="${esc(pos || "Other")}">` +
            by[pos].sort((a, b) => a.name.localeCompare(b.name))
                .map(p => `<option value="${esc(p.id)}" data-pos="${esc(pos)}">${esc(p.name)} (${esc(p.team)})</option>`).join("") +
            `</optgroup>`).join("");
    }
    function suggestStat() {
        const o = q(".f-player").selectedOptions[0];
        const lg = q(".f-league").value;
        const s = lg === "nfl" ? DEFAULT_STAT[o?.dataset.pos] : Live.defaultStat(lg, o?.dataset.pos);
        if (s) q(".f-stat").value = s;
    }

    /* ----- fill the row from a screenshot import (see importSlip below) ----- */
    // Returns "ok", "partial" (matched a game but a field is missing) or "none" (nothing to match; caller makes it a text leg)
    row.applyImport = async leg => {
        await row.ready;                                    // the row's own first game load must not overwrite what we set
        if (leg.kind === "firstscorer") leg = { ...leg, kind: { nfl: "firsttd", nba: "firstbasket", nhl: "firstgoal" }[leg.league] || "" };
        if (!leg.league || !leg.kind) return "none";
        const playerKind = leg.kind === "prop" || !!FIRST_KINDS[leg.kind] || leg.kind === "anytime";
        if (playerKind && !(KIND_LEAGUES[leg.kind] || []).includes(leg.league)) return "none";
        q(".f-league").value = leg.league;
        syncKinds();
        await loadGames();

        const open = st.games.filter(g => !locked(g));
        let g = open.find(x => gameHit(x, leg));
        if (!g && playerKind && leg.player) {      // no usable team name: look for the player on the open games' rosters
            for (const x of open) {
                const lists = await Promise.all(x.teams.map(t => Live.roster(leg.league, t).catch(() => [])));
                if (lists.flat().some(p => nameHit(p.name, leg.player))) { g = x; break; }
            }
        }
        if (!g) return "none";
        q(".f-game").value = String(st.games.indexOf(g));
        pickGame();
        q(".f-kind").value = leg.kind;
        renderFields();
        if (leg.period && q(".f-period") && [...q(".f-period").options].some(o => o.value === leg.period)) { q(".f-period").value = leg.period; periodChanged(); }

        let missing = false;
        const setLine = (value) => {
            const el = q(".f-line");
            if (value == null) { missing = true; return; }
            el.value = value; el.dataset.touched = "1";
        };
        const pickTeam = () => {
            const t = g.teams.find(x => teamHit(x, leg.team));
            if (t) q(".f-team").value = t.id;
            return !!t;
        };

        if (leg.kind === "spread" || leg.kind === "ml" || leg.kind === "teamtotal") {
            if (!pickTeam()) return "none";
            if (leg.kind === "spread") setLine(leg.line);
            if (leg.kind === "teamtotal") { q(".f-side").value = leg.side === "under" ? "under" : "over"; setLine(leg.line); }
        } else if (leg.kind === "total") {
            q(".f-side").value = leg.side === "under" ? "under" : "over";
            setLine(leg.line);
        } else if (FIRST_KINDS[leg.kind] || leg.kind === "anytime") {
            await st.pl;
            const p = st.players.find(x => nameHit(x.name, leg.player));
            if (!p) return "none";
            q(".f-player").value = p.id;
        } else {                                            // prop
            await st.pl;
            const p = st.players.find(x => nameHit(x.name, leg.player));
            if (!p) return "none";
            q(".f-player").value = p.id;
            if (leg.stat && Live.statsFor(leg.league).some(x => x.key === leg.stat)) q(".f-stat").value = leg.stat; else suggestStat();
            q(".f-side").value = ["over", "under", "atleast"].includes(leg.side) ? leg.side : "over";
            syncAtLeast();
            setLine(leg.line);
        }
        refreshLines();
        return missing ? "partial" : "ok";
    };

    // a leg that could not be matched to a real game is kept as plain text (it can still be graded by hand)
    row.setCustom = (text, why) => {
        row._custom = true;
        row.classList.add("unmatched");
        q(".leg-grid").style.display = "none";
        const box = document.createElement("div");
        box.className = "leg-custom";
        box.innerHTML = `<span class="leg-flag">${esc(why)}</span><input class="f-custom" maxlength="160" aria-label="Bet description">`;
        box.querySelector("input").value = text;
        row.insertBefore(box, q(".rm"));
    };

    /* ----- read the row back as a leg ----- */
    row.getLeg = () => {
        if (row._custom) {
            const t = row.querySelector(".f-custom").value.trim();
            if (!t) throw new Error("Describe every leg.");
            return { text: t };
        }
        const kind = q(".f-kind").value;
        if (kind === "custom") {
            const t = q(".f-custom-text").value.trim();
            if (!t) throw new Error("Describe every leg.");
            return { text: t };
        }
        const g = st.game;
        if (!g) throw new Error("Pick a game for every leg.");
        const league = q(".f-league").value;
        const live = isLive(g);
        const period = ["spread", "ml", "total", "teamtotal"].includes(kind) ? (q(".f-period")?.value || "") : "";
        const PL = period ? " " + PERIOD_ADJ[period] : "";
        const base = { kind, league, eventId: g.id, gameLabel: g.label, start: g.start, ...(period ? { period } : {}),
            ...(live ? { live: true, scoreAtBet: g.scoreLine, clockAtBet: g.detail } : {}),
            ...(row._price != null ? { book: row._book, price: row._price, oddsAt: row._oddsAt } : {}) };
        const line = parseFloat(q(".f-line")?.value);
        const needLine = () => { if (!Number.isFinite(line)) throw new Error("Enter a line for every leg."); };
        const team = id => g.teams.find(t => t.id === id);

        if (kind === "spread" || kind === "ml") {
            const t = team(q(".f-team").value), o = g.teams.find(x => x !== t);
            if (kind === "spread") needLine();
            const pick = { ...base, teamId: t.id, teamAbbr: t.abbr, oppId: o.id, ...(kind === "spread" ? { line } : {}) };
            return { pick, text: kind === "spread" ? `${t.name}${PL} ${fmt(line)} (${g.label})` : `${t.name}${PL} ML (${g.label})` };
        }
        if (kind === "result") {
            const outcome = q(".f-outcome").value, [away, home] = g.teams;
            return {
                pick: { ...base, outcome, awayId: away.id, homeId: home.id },
                text: outcome === "draw" ? `Draw (${g.label})` : `${(outcome === "home" ? home : away).name} to win, 3-way (${g.label})`
            };
        }
        if (kind === "dnb") {
            const t = team(q(".f-team").value), o = g.teams.find(x => x !== t);
            return { pick: { ...base, teamId: t.id, teamAbbr: t.abbr, oppId: o.id }, text: `${t.name} Draw No Bet (${g.label})` };
        }
        if (kind === "dc") {
            const outcomes = q(".f-outcome").value.split(","), [away, home] = g.teams;
            const word = o => o === "draw" ? "draw" : (o === "home" ? home : away).name;
            return { pick: { ...base, outcomes, awayId: away.id, homeId: home.id }, text: `Double chance: ${word(outcomes[0])} or ${word(outcomes[1])} (${g.label})` };
        }
        if (kind === "btts") {
            const side = q(".f-side").value;
            return { pick: { ...base, side, awayId: g.teams[0].id, homeId: g.teams[1].id }, text: `Both teams to score: ${side === "yes" ? "Yes" : "No"} (${g.label})` };
        }
        if (kind === "total") {
            needLine();
            const side = q(".f-side").value;
            return {
                pick: { ...base, side, line, awayId: g.teams[0].id, homeId: g.teams[1].id },
                text: `${g.label}${PL} ${side === "over" ? "Over" : "Under"} ${line}`
            };
        }
        if (kind === "teamtotal") {
            needLine();
            const t = team(q(".f-team").value), side = q(".f-side").value;
            return {
                pick: { ...base, side, line, teamId: t.id, teamAbbr: t.abbr },
                text: `${t.name}${PL} Team Total ${side === "over" ? "Over" : "Under"} ${line} (${g.label})`
            };
        }
        if (FIRST_KINDS[kind]) {
            if (!(KIND_LEAGUES[kind] || []).includes(league)) throw new Error("That bet type isn't available for this league.");
            const fid = q(".f-player").value;
            if (!fid) throw new Error("Select a player for the first scorer bet.");
            const fp = st.players.find(x => x.id === fid);
            const what = kind === "firsttd" ? "the first touchdown" : kind === "firstbasket" ? "the first basket" : "the first goal";
            return { pick: { ...base, athleteId: fid, athleteName: fp.name, team: fp.team },
                text: `${fp.name} to score ${what} (${g.label})` };
        }
        if (kind === "anytime") {
            if (!ANYTIME_STAT[league]) throw new Error("That bet type isn't available for this league.");
            const aid = q(".f-player").value;
            if (!aid) throw new Error("Select a player for every anytime scorer bet.");
            const ap = st.players.find(x => x.id === aid), def = Live.statDef(ANYTIME_STAT[league]);
            // saved as "at least 1" of the stat, so it grades from the box score and shows live progress like any prop
            return { pick: { ...base, kind: "prop", athleteId: aid, athleteName: ap.name, team: ap.team, stat: def.key, statLabel: def.label, side: "over", line: 0.5, atLeast: 1, anytime: true },
                text: `${ap.name} ${ANYTIME_WORDS[league]} (${g.label})` };
        }
        // prop
        if (!PROP_LEAGUES.includes(league)) throw new Error("Player props aren't available for this league.");
        const pid = q(".f-player").value;
        if (!pid) throw new Error("Select a player for every prop.");
        needLine();
        const p = st.players.find(x => x.id === pid), def = Live.statDef(q(".f-stat").value), sideVal = q(".f-side").value;
        const atLeast = sideVal === "atleast";
        if (atLeast && (!Number.isInteger(line) || line < 1)) throw new Error("\"At least\" needs a whole number, like 1 or 50.");
        const side = atLeast ? "over" : sideVal;
        return {
            // "50+" is stored as Over 49.5, so grading, progress and the live checks work unchanged
            pick: { ...base, athleteId: pid, athleteName: p.name, team: p.team, stat: def.key, statLabel: def.label, side,
                line: atLeast ? line - 0.5 : line, ...(atLeast ? { atLeast: line } : {}) },
            text: atLeast ? `${p.name} ${line}+ ${def.label} (${g.label})`
                : `${p.name} ${side === "over" ? "Over" : "Under"} ${line} ${def.label} (${g.label})`
        };
    };

    // Player props are not offered for college football (not legal in this state).
    function syncKinds() {
        const sel = q(".f-kind"), cur = sel.value;
        const lg = q(".f-league").value, soccer = SOCCER_LEAGUES.includes(lg);
        // player bets only where they're offered (college is left out on purpose); soccer-only types hide elsewhere, and soccer uses the 3-way result, not a 2-way moneyline
        const allowed = KINDS.filter(([k]) => !(KIND_LEAGUES[k] && !KIND_LEAGUES[k].includes(lg)) && !(SOCCER_ONLY.includes(k) && !soccer) && !(k === "ml" && soccer));
        sel.innerHTML = opts(allowed, allowed.some(([k]) => k === cur) ? cur : "spread");
    }
    q(".f-league").onchange = () => { syncKinds(); loadGames(); };
    q(".f-game").onchange = pickGame;
    q(".f-kind").onchange = renderFields;
    q(".rm").onclick = () => { row.remove(); syncLegs(); };

    syncKinds();                                  // only offer bet types that fit the league (soccer-only types hidden for the NFL)
    renderFields();
    row.ready = loadGames();
    // "+ Bet" on a score card: switch this leg to that league and pick that game
    row.selectEvent = async (league, eventId) => {
        if (![...q(".f-league").options].some(o => o.value === league)) return;
        await row.ready;
        if (q(".f-league").value !== league) { q(".f-league").value = league; syncKinds(); await loadGames(); }
        const i = st.games.findIndex(g => String(g.id) === String(eventId) && !locked(g));
        if (i >= 0) { q(".f-game").value = String(i); pickGame(); }
    };
    return row;
}

/* ---------- Name matching for screenshot import ---------- */
const norm = s => String(s || "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
// "Kansas City Chiefs", "Chiefs" and "KC" all match the same team
function teamHit(t, name) {
    const n = norm(name);
    if (n.length < 2) return false;
    if (norm(t.abbr) === n) return true;
    return [t.name, t.full].some(x => { x = norm(x); return x.length >= 3 && n.length >= 3 && (x === n || n.includes(x) || x.includes(n)); });
}
// a game matches when every team the slip names is one of its two teams (and two names are two different teams)
function gameHit(g, leg) {
    const names = [leg.team, leg.opponent].filter(Boolean);
    if (!names.length) return false;
    const used = new Set();
    return names.every(n => { const i = g.teams.findIndex((t, k) => !used.has(k) && teamHit(t, n)); if (i >= 0) used.add(i); return i >= 0; });
}
// exact name, or same last name with a matching first initial ("J. Allen" = "Josh Allen")
function nameHit(a, b) {
    const x = norm(a).split(" "), y = norm(b).split(" ");
    if (!x[0] || !y[0]) return false;
    if (x.join(" ") === y.join(" ")) return true;
    const sfx = /^(jr|sr|ii|iii|iv)$/;
    const lx = x.filter(w => !sfx.test(w)).pop(), ly = y.filter(w => !sfx.test(w)).pop();
    return lx === ly && x[0][0] === y[0][0];
}

function syncLegs() {
    const rows = [...$("legs").children];
    const min = type === "parlay" ? 2 : 1;
    while (rows.length < min) { const r = legRow(); $("legs").appendChild(r); rows.push(r); }
    if (type === "single") rows.slice(1).forEach(r => r.remove());
    const n = $("legs").children.length;
    [...$("legs").children].forEach(r => r.querySelector(".rm").hidden = type === "single" || n <= 2);
    $("add-leg").hidden = type !== "parlay";
    $("teaser-row").hidden = type !== "parlay";
    if (type !== "parlay") $("teaser").checked = false;
    syncTeaser();
    $("legs-label").textContent = type === "parlay" ? "Parlay legs" : "Your bet";
    $("odds-label").textContent = type === "parlay" ? "Total parlay odds" : "Odds (American)";
}
function syncTeaser() { $("teaser-pts-wrap").hidden = $("teaser-hint").hidden = !$("teaser").checked; }
$("teaser").onchange = syncTeaser;
$("add-leg").onclick = () => { $("legs").appendChild(legRow()); syncLegs(); };

document.querySelectorAll(".seg button").forEach(btn => btn.onclick = () => {
    type = btn.dataset.type;
    document.querySelectorAll(".seg button").forEach(b => {
        b.classList.toggle("on", b === btn);
        b.setAttribute("aria-checked", b === btn);
    });
    if (type === "parlay" && $("odds").value === "-110") $("odds").value = "";
    if (type === "single" && !$("odds").value) $("odds").value = "-110";
    syncLegs(); preview();
});

/* ---------- Sportsbook + odds from chosen lines ---------- */
function fillBooks() {
    $("book").closest("label").hidden = !Odds.enabled;          // sportsbook picker only exists while odds are on
    if (typeof BOOKS === "undefined") return;
    $("book").innerHTML = `<option value="">Not specified</option>` +
        BOOKS.map(([k, l]) => `<option value="${esc(k)}">${esc(l)}</option>`).join("") +
        `<option value="other">Other</option>`;
}

// A single bet takes its leg's price. A parlay combines every leg's price once they all have one.
function recomputeOdds() {
    const prices = [...$("legs").children].map(r => r._price);
    if (type === "single") { if (prices[0] != null) $("odds").value = prices[0]; }
    else if (prices.length && prices.every(p => p != null)) $("odds").value = Odds.combine(prices);
    preview();
}

function preview() {
    const stake = parseFloat($("stake").value), odds = parseInt($("odds").value, 10);
    $("payout-preview").textContent = stake > 0 && Math.abs(odds) >= 100
        ? `To win ${Store.money(stake * Store.multiplier(odds))} · total return ${Store.money(stake * (1 + Store.multiplier(odds)))}`
        : "";
}
$("stake").oninput = $("odds").oninput = preview;

/* ---------- Import from a screenshot ----------
   The picture is shrunk here, sent to the Apps Script (which asks Claude to read it), and the
   result only fills in the form. Nothing is saved until the person reviews it and taps Place Bet. */
const importBox = $("import-box"), importStatus = $("import-status");
importBox.hidden = typeof SHEET_URL === "undefined" || !SHEET_URL;      // needs the shared backend
const say = (text, cls = "") => { importStatus.textContent = text; importStatus.className = "hint " + cls; };

async function shrinkImage(file) {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.85).split(",")[1];
}

const IMPORT_ERRORS = {
    no_key: "Screenshot import isn't set up yet. An admin needs to add the API key to the Apps Script.",
    rate_limited: "Lots of imports this hour. Try again in a bit, or enter the bet by hand.",
    not_a_slip: "That doesn't look like a bet slip. Try a screenshot that shows the selection, odds and stake.",
    bad_image: "Couldn't use that image. Try a regular screenshot (PNG or JPG).",
    read_failed: "Couldn't read that screenshot. Try again, or enter the bet by hand."
};

/* One or several screenshots. A long parlay can be split across screenshots: each is read on its own and the
   legs are combined (the same leg showing in two overlapping screenshots is kept once). */
let lastSlip = null;                                  // what the last import found, so "Add more screenshots" can extend it
const legKey = l => [l.league, l.kind, norm(l.player || l.team), norm(l.opponent), norm(l.stat), l.side || "", l.line ?? "", norm(l.description)].join("|");
function mergeSlips(slips) {
    const legs = [], seen = new Set();
    slips.forEach(s => s.legs.forEach(l => { const k = legKey(l); if (!seen.has(k)) { seen.add(k); legs.push(l); } }));
    const first = f => { for (const s of slips) if (s[f] != null && s[f] !== "") return s[f]; return null; };
    // the combined odds and stake are usually printed on one screenshot only: take the first one that shows them
    const notes = [...new Set(slips.map(s => s.notes).filter(Boolean))].join(" ");
    return { type: legs.length > 1 ? "parlay" : "single", legs, stake: first("stake"), odds: first("odds"), book: first("book") || "", notes };
}
async function readOne(file) {
    let image;
    try { image = await shrinkImage(file); } catch { return { error: "open" }; }
    const res = await fetch(SHEET_URL, {
        method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ secret: SHEET_SECRET, action: "parseSlip", image, mediaType: "image/jpeg" })
    });
    const r = await res.json();
    if (!r.ok) console.warn("parseSlip failed", r.error, r.detail || "");
    return r.ok ? { slip: r.slip } : { error: r.error, detail: r.detail };
}
async function importSlips(files, { add = false } = {}) {
    files = [...files].filter(f => f.type.startsWith("image/")).slice(0, 6);
    if (!files.length) return say("Pick an image file.", "err");
    importBox.classList.add("busy");
    const slips = add && lastSlip ? [lastSlip] : [];
    const failed = [];
    let lastErr = null;
    try {
        for (let i = 0; i < files.length; i++) {
            say(files.length > 1 ? `Reading screenshot ${i + 1} of ${files.length}…` : "Reading your screenshot…");
            const r = await readOne(files[i]);
            if (r.slip) slips.push(r.slip); else { failed.push(i + 1); lastErr = r.error; }
        }
        if (!slips.length || (add && slips.length === 1 && lastSlip)) {
            return say(lastErr === "open" ? "Couldn't open that image. Try a PNG or JPG screenshot."
                : IMPORT_ERRORS[lastErr] || "Screenshot import failed. Try again, or enter the bet by hand.", "err");
        }
        const merged = slips.length === 1 ? slips[0] : mergeSlips(slips);
        lastSlip = merged;
        await applySlip(merged);
        if (failed.length) say(importStatus.textContent + ` (Screenshot${failed.length > 1 ? "s" : ""} ${failed.join(", ")} couldn't be read, so ${failed.length > 1 ? "they were" : "it was"} skipped.)`, "warn");
        $("slip-more-lbl").hidden = false;
    } catch (e) {
        console.error(e);
        say("Screenshot import failed. Check your connection and try again.", "err");
    } finally {
        importBox.classList.remove("busy");
        $("slip-file").value = ""; $("slip-more").value = "";
    }
}
const importSlip = f => importSlips([f]);

// "Copy this bet": turn someone's saved bet back into the same shape a screenshot import produces, so it fills the form the same way
function slipFromBet(b) {
    const abbrs = l => String(l.pick?.gameLabel || "").split("@").map(x => x.trim());
    const legs = b.legs.filter(l => l.status !== "void").map(l => {
        const p = l.pick;
        if (!p || !["spread", "ml", "total", "teamtotal", "prop", "firsttd", "firstbasket", "firstgoal"].includes(p.kind))
            return { description: l.text };                                   // soccer 3-way, both-teams-to-score and text legs copy as text
        const [away, home] = abbrs(l), other = p.teamAbbr === away ? home : away;
        const leg = { league: p.league, kind: p.kind === "firsttd" || p.kind === "firstbasket" || p.kind === "firstgoal" ? p.kind : p.kind, description: l.text, ...(p.period ? { period: p.period } : {}) };
        if (p.kind === "total") return { ...leg, team: away, opponent: home, side: p.side, line: p.line };
        if (p.kind === "prop" || ["firsttd", "firstbasket", "firstgoal"].includes(p.kind))
            return { ...leg, player: p.athleteName, team: p.team, stat: p.stat || "", side: p.atLeast != null ? "atleast" : p.side || "", line: p.atLeast ?? p.line ?? null };
        return { ...leg, team: p.teamAbbr, opponent: other, side: p.side || "", line: p.kind === "ml" ? null : p.line };
    });
    return { type: legs.length > 1 ? "parlay" : "single", legs, stake: null, odds: b.origOdds ?? b.odds, book: b.book || "", notes: "" };
}
async function applySlip(slip, { from } = {}) {
    document.querySelector(`.seg button[data-type="${slip.type}"]`).click();
    $("legs").innerHTML = "";
    const rows = slip.legs.map(() => { const r = legRow(); $("legs").appendChild(r); return r; });
    syncLegs();

    const results = await Promise.all(rows.map((r, i) => r.applyImport(slip.legs[i]).catch(e => { console.error(e); return "none"; })));
    results.forEach((res, i) => {
        if (res === "none") rows[i].setCustom(slip.legs[i].description || "", "Couldn't match this to an upcoming game. It will be saved as text, so mark it won or lost yourself.");
    });

    if (slip.stake != null) $("stake").value = slip.stake; else if (from) $("stake").value = "";
    if (slip.odds != null) $("odds").value = slip.odds; else if (slip.type === "parlay") $("odds").value = "";
    if (slip.book && [...$("book").options].some(o => o.value === slip.book)) $("book").value = slip.book;
    preview();

    const todo = [];
    const loose = results.filter(r => r === "none").length, part = results.filter(r => r === "partial").length;
    if (loose) todo.push(`${loose} leg${loose > 1 ? "s" : ""} couldn't be matched to a game (shown in yellow)`);
    if (part) todo.push(`${part} leg${part > 1 ? "s are" : " is"} missing a line`);
    if (slip.stake == null) todo.push("add your stake");
    if (slip.odds == null) todo.push("add the odds");
    if (slip.notes) todo.push(slip.notes);
    say((from ? `Copied ${slip.legs.length} leg${slip.legs.length > 1 ? "s" : ""} from ${from}'s bet. Add your stake, check everything, then place the bet.` : `Imported ${slip.legs.length} leg${slip.legs.length > 1 ? "s" : ""}. Check everything below, then place the bet.`) +
        (todo.length ? " To check: " + todo.join("; ") + "." : ""), todo.length ? "warn" : "");
    importBox.scrollIntoView({ block: "nearest" });
}

$("slip-file").onchange = e => importSlips(e.target.files);
$("slip-more").onchange = e => importSlips(e.target.files, { add: true });
document.addEventListener("paste", e => {                           // Ctrl+V / long-press paste of a copied screenshot
    const f = [...(e.clipboardData?.files || [])].find(x => x.type.startsWith("image/"));
    if (f && !importBox.hidden && !form.hidden) { e.preventDefault(); importSlip(f); }
});

/* Teaser: every spread and total moves by the same number of points in the bettor's favor (all legs must win) */
function teaseLeg(l, pts) {
    const p = l.pick;
    if (!p || !["spread", "total"].includes(p.kind) || p.period) throw new Error("Teasers only take full-game spreads and totals. Remove the other legs or turn off the teaser.");
    const line = p.kind === "spread" ? p.line + pts : p.side === "over" ? p.line - pts : p.line + pts;
    const pick = { ...p, line, teaser: pts, teaserFrom: p.line };
    delete pick.price; delete pick.book; delete pick.oddsAt;               // a single-leg sportsbook price no longer applies
    return { text: `${l.text} [teaser ${pts} pts: ${p.kind === "spread" ? fmt(line) : line}]`, pick };
}

/* ---------- Submit ---------- */
form.onsubmit = e => {
    e.preventDefault();
    $("form-error").textContent = "";
    try {
        Store.addBet({
            profileId: $("profile").value,
            type,
            stake: parseFloat($("stake").value),
            odds: parseInt($("odds").value, 10),
            privateAmount: $("private").checked,
            shareGlobal: $("share").checked,
            book: $("book").value,
            legs: [...$("legs").children].map(r => {
                let l = r.getLeg();
                if (type === "parlay" && $("teaser").checked) l = teaseLeg(l, Number($("teaser-pts").value));
                return l.pick?.live ?{ ...l, text: `${l.text} [LIVE at ${l.pick.scoreAtBet}, ${l.pick.clockAtBet}]` } : l;
            })
        });
        say("");
        $("legs").innerHTML = ""; $("stake").value = ""; $("private").checked = false; $("teaser").checked = false;
        syncLegs(); preview(); renderBets(); liveTick();
    } catch (err) {
        $("form-error").textContent = err.message;
    }
};

/* ---------- Bet list ---------- */
function renderBets() {
    const open = document.querySelector(".payout-form:not([hidden]), .void-form:not([hidden])");
    if (open && open.contains(document.activeElement) && !renderBets.force) return;       // don't wipe a form someone is typing in
    const drafts = [...document.querySelectorAll(".cmt-in")].map(i => [i.dataset.bet, i.value, i === document.activeElement]).filter(d => d[1] || d[2]);
    drawBets();
    drafts.forEach(([id, value, focus]) => {
        const i = document.querySelector(`.cmt-in[data-bet="${id}"]`);
        if (!i) return;
        i.value = value; if (focus) { i.focus(); i.setSelectionRange(value.length, value.length); }
    });
}
function drawBets() {
    const f = $("filter").value;
    const words = $("search").value.toLowerCase().split(/\s+/).filter(Boolean);
    const KIND_WORDS = { firsttd: "first td touchdown scorer", firstbasket: "first basket scorer", firstgoal: "first goal scorer", dnb: "draw no bet", dc: "double chance", anytime: "anytime scorer touchdown goal home run", result: "match result draw 3-way", btts: "both teams to score", spread: "spread", ml: "moneyline ml", total: "game total over under", teamtotal: "team total over under", prop: "player prop" };
    const hay = b => (profileName(b) + " " + b.legs.map(l => l.text + " " + (KIND_WORDS[l.pick?.kind] || "")).join(" ")).toLowerCase();
    const list = Store.bets().filter(b => (!f || b.profileId === f) && words.every(w => hay(b).includes(w)));
    const x = Store.exposure(list);
    $("exposure").innerHTML = x.count
        ? `Open bets: <b>${x.count}</b> · at risk <b class="neg">${Store.money(x.atRisk)}</b> · to win <b class="pos">${Store.money(x.toWin)}</b>${x.hidden ? ` <span class="muted">(+${x.hidden} private)</span>` : ""}` : "";
    $("bet-list").innerHTML = list.length
        ? list.map(b => UI.betCard(b, { editable: true, canVoid: true, canCopy: true })).join("")
        : `<div class="empty">No bets yet.</div>`;
}
const profileName = b => Store.profile(b.profileId)?.name || "";
$("filter").onchange = renderBets;
$("search").oninput = renderBets;
function postComment(btn) {
    const id = btn.dataset.bet, card = btn.closest(".bet-card");
    const input = card.querySelector(".cmt-in"), err = card.querySelector(".cmt-err");
    const text = btn.dataset.act === "react" ? btn.dataset.emoji : input.value;
    try {
        Store.addComment({ betId: id, text });
        input.value = "";
        renderBets();
    } catch (e) { err.textContent = e.message; }
}
$("bet-list").addEventListener("keydown", e => {
    if (e.key !== "Enter" || !e.target.classList.contains("cmt-in")) return;
    e.preventDefault();
    postComment(e.target.closest(".bet-card").querySelector("[data-act=comment]"));
});
$("bet-list").addEventListener("change", e => {                       // a voided bet needs no amount
    const k = e.target.closest(".payout-form select[name=kind]");
    if (k) k.form.querySelector(".amt-wrap").hidden = k.value === "void";
});
const redrawNow = () => { renderBets.force = true; try { renderBets(); } finally { renderBets.force = false; } };
$("bet-list").addEventListener("submit", e => {
    const f = e.target.closest(".payout-form");
    if (!f) return;
    e.preventDefault();
    const raw = f.amt.value.trim(), amt = raw === "" ? NaN : Number(raw);
    try {
        if (f.kind.value === "void") Store.setPayout(f.dataset.bet, "void", false);
        else {
            if (!Number.isFinite(amt)) throw new Error("Enter the amount you got back, like 45.50 (0 if nothing).");
            Store.setPayout(f.dataset.bet, amt, true);
        }
        redrawNow();
    } catch (err) { f.querySelector(".cmt-err").textContent = err.message; }
});
$("bet-list").addEventListener("submit", e => {
    const f = e.target.closest(".void-form");
    if (!f) return;
    e.preventDefault();
    try { Store.voidLeg(f.dataset.bet, f.dataset.leg, f.odds.value.trim()); redrawNow(); liveTick(); }
    catch (err) { f.querySelector(".cmt-err").textContent = err.message; }
});
$("bet-list").onclick = e => {
    const vo = e.target.closest("button[data-act^=void]");
    if (vo) {
        const f = vo.closest(".leg").querySelector(".void-form");
        if (vo.dataset.act === "void-cancel") { f.hidden = true; return; }
        if (f) { f.hidden = false; f.odds.focus(); }
        return;
    }
    const pay = e.target.closest("button[data-act^=payout]");
    if (pay) {
        const card = pay.closest(".bet-card"), form = card.querySelector(".payout-form");
        if (pay.dataset.act === "payout-clear") { Store.setPayout(pay.dataset.bet, null); redrawNow(); liveTick(); return; }
        if (pay.dataset.act === "payout-cancel") { redrawNow(); return; }
        if (form) { form.hidden = false; form.amt.focus(); }
        return;
    }
    const cp = e.target.closest("button[data-act=copy]");
    if (cp) {
        const src = Store.bets({ all: true }).find(x => x.id === cp.dataset.bet);
        if (!src) return;
        cp.disabled = true;
        applySlip(slipFromBet(src), { from: profileName(src) || "someone" }).finally(() => { cp.disabled = false; form.scrollIntoView({ behavior: "smooth", block: "start" }); });
        return;
    }
    const c = e.target.closest("button[data-act=comment], button[data-act=react]");
    if (c) return postComment(c);
    const b = e.target.closest("button[data-act=leg]");
    if (!b) return;
    Store.setLegStatus(b.dataset.bet, b.dataset.leg, b.dataset.status);
    renderBets();
    if (b.dataset.status === "pending") liveTick();   // handed back to auto-grading
};
window.addEventListener("storage", () => { renderProfiles(); renderBets(); });

/* ---------- Live grading ---------- */
async function liveTick() {
    try { if (await Live.refresh()) renderBets(); } catch (e) { console.error(e); }
}
setInterval(liveTick, 45000);

fillBooks(); renderProfiles(); syncLegs(); renderBets(); liveTick();
{   // arriving from "Copy this bet" on Today's Bets or the Feed
    let id = null; try { id = sessionStorage.getItem("bwmb.copy"); sessionStorage.removeItem("bwmb.copy"); } catch (e) {}
    const src = id && Store.bets({ all: true }).find(x => x.id === id);
    if (src) applySlip(slipFromBet(src), { from: profileName(src) || "someone" }).catch(e => console.error(e));
}
{   // arriving from a score card's "+ Bet"
    const p = new URLSearchParams(location.search), lg = p.get("league"), ev = p.get("event");
    if (lg && ev) { const first = $("legs").children[0]; if (first?.selectEvent) first.selectEvent(lg, ev).catch(e => console.error(e)); }
}
