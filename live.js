/* ============================================================
   Live data + prop grading (ESPN's free, unofficial API).
   - games(league)           upcoming/live games for the prop builder
   - roster(league, teamId)  players for the prop builder
   - refresh()               fetches box scores for pending prop legs,
                             records live progress, and auto-grades legs
   ============================================================ */
const Live = (() => {
    const API = "https://site.api.espn.com/apis/site/v2/sports/";
    // Spreads, moneylines and totals work for every league. Player props: NFL, NBA, NHL and MLB (not college).
    const LEAGUES = {
        nfl:   { sport: "football",   path: "nfl",              label: "NFL",   board: "nfl/scoreboard" },
        ncaaf: { sport: "football",   path: "college-football", label: "NCAAF", board: "college-football/scoreboard?groups=80&limit=100" },
        nba:   { sport: "basketball", path: "nba",              label: "NBA",   board: "nba/scoreboard" },
        // college basketball: groups=50 is all of Division I (without it ESPN shows only a handful of featured games)
        ncaam: { sport: "basketball", path: "mens-college-basketball",   label: "NCAAM", board: "mens-college-basketball/scoreboard?groups=50" },
        ncaaw: { sport: "basketball", path: "womens-college-basketball", label: "NCAAW", board: "womens-college-basketball/scoreboard?groups=50" },
        nhl:   { sport: "hockey",     path: "nhl",              label: "NHL",   board: "nhl/scoreboard" },
        mlb:   { sport: "baseball",   path: "mlb",              label: "MLB",   board: "mlb/scoreboard" },
        // soccer: ESPN's league slugs. More leagues are one line each (slug, e.g. "esp.1" for La Liga).
        epl:   { sport: "soccer", path: "eng.1",          label: "Premier League",   board: "eng.1/scoreboard" },
        mls:   { sport: "soccer", path: "usa.1",          label: "MLS",              board: "usa.1/scoreboard" },
        ucl:   { sport: "soccer", path: "uefa.champions", label: "Champions League", board: "uefa.champions/scoreboard" },
        wc:    { sport: "soccer", path: "fifa.world",     label: "World Cup",        board: "fifa.world/scoreboard" }
    };
    const url = (lg, tail) => `${API}${LEAGUES[lg].sport}/${tail}`;
    // ESPN's plain scoreboard for NBA, NHL and MLB shows one calendar day and flips late, so early in the day it can be
    // yesterday's finals only. So these leagues are asked for each day separately (a range is refused) and merged:
    // from yesterday to a couple of days ahead, which always includes tonight's and tomorrow's games.
    const ymd = d => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
    const boards = (lg, back = 1, ahead = 2) => {
        if (LEAGUES[lg].sport === "football") return [LEAGUES[lg].board];
        const out = [];
        for (let i = -back; i <= ahead; i++) { const d = new Date(); d.setDate(d.getDate() + i); out.push(`${LEAGUES[lg].board}${LEAGUES[lg].board.includes("?") ? "&" : "?"}dates=${ymd(d)}&limit=100`); }
        return out;
    };
    const events = async (lg, back, ahead) => {
        // soccer plays on a few days a week, so look about a week ahead or the list is often empty
        if (LEAGUES[lg].sport === "soccer" && ahead === undefined) ahead = 6;
        const parts = await Promise.all(boards(lg, back, ahead).map(t => getJSON(url(lg, t), 60000)));
        const seen = new Set();
        return parts.flatMap(d => d.events || []).filter(e => !seen.has(e.id) && seen.add(e.id));
    };

    /* Each stat is a sum of box-score columns. [category, column label, sub-index]
       sub-index splits "16/26" style values (0 = made, 1 = attempted). */
    const STATS = [
        { key: "pass_yds",  group: "Passing",   label: "Pass Yds",         parts: [["passing", "YDS"]] },
        { key: "pass_tds",  group: "Passing",   label: "Pass TDs",         parts: [["passing", "TD"]] },
        { key: "pass_cmp",  group: "Passing",   label: "Completions",      parts: [["passing", "C/ATT", 0]] },
        { key: "pass_att",  group: "Passing",   label: "Pass Attempts",    parts: [["passing", "C/ATT", 1]] },
        { key: "ints",      group: "Passing",   label: "INTs Thrown",      parts: [["passing", "INT"]] },
        { key: "rush_yds",  group: "Rushing",   label: "Rush Yds",         parts: [["rushing", "YDS"]] },
        { key: "rush_att",  group: "Rushing",   label: "Rush Attempts",    parts: [["rushing", "CAR"]] },
        { key: "rush_tds",  group: "Rushing",   label: "Rush TDs",         parts: [["rushing", "TD"]] },
        { key: "rec_yds",   group: "Receiving", label: "Rec Yds",          parts: [["receiving", "YDS"]] },
        { key: "rec",       group: "Receiving", label: "Receptions",       parts: [["receiving", "REC"]] },
        { key: "rec_tds",   group: "Receiving", label: "Rec TDs",          parts: [["receiving", "TD"]] },
        { key: "rr_yds",    group: "Combos",    label: "Rush+Rec Yds",     parts: [["rushing", "YDS"], ["receiving", "YDS"]] },
        { key: "pr_yds",    group: "Combos",    label: "Pass+Rush Yds",    parts: [["passing", "YDS"], ["rushing", "YDS"]] },
        { key: "td_any",    group: "Combos",    label: "Rush+Rec TDs",     parts: [["rushing", "TD"], ["receiving", "TD"]] },
        { key: "fg",        group: "Other",     label: "Field Goals Made", parts: [["kicking", "FG", 0]] },
        { key: "sacks",     group: "Other",     label: "Sacks",            parts: [["defensive", "SACKS"]] },
        { key: "tackles",   group: "Other",     label: "Tackles",          parts: [["defensive", "TOT"]] }
    ];
    /* Other sports. Category "*" matches the only box-score table (basketball); "skater" matches forwards, defensemen and skaters.
       Baseball tables are told apart by type ("batting" / "pitching"). A value like "2-3" counts its first number when sub-index is 0. */
    const BASKETBALL = [
        { key: "bk_pts",  group: "Scoring",  label: "Points",           parts: [["*", "PTS"]] },
        { key: "bk_reb",  group: "Scoring",  label: "Rebounds",         parts: [["*", "REB"]] },
        { key: "bk_ast",  group: "Scoring",  label: "Assists",          parts: [["*", "AST"]] },
        { key: "bk_3pm",  group: "Scoring",  label: "3-Pointers Made",  parts: [["*", "3PT", 0]] },
        { key: "bk_stl",  group: "Other",    label: "Steals",           parts: [["*", "STL"]] },
        { key: "bk_blk",  group: "Other",    label: "Blocks",           parts: [["*", "BLK"]] },
        { key: "bk_to",   group: "Other",    label: "Turnovers",        parts: [["*", "TO"]] },
        { key: "bk_pra",  group: "Combos",   label: "Pts+Reb+Ast",      parts: [["*", "PTS"], ["*", "REB"], ["*", "AST"]] },
        { key: "bk_pr",   group: "Combos",   label: "Pts+Reb",          parts: [["*", "PTS"], ["*", "REB"]] },
        { key: "bk_pa",   group: "Combos",   label: "Pts+Ast",          parts: [["*", "PTS"], ["*", "AST"]] },
        { key: "bk_ra",   group: "Combos",   label: "Reb+Ast",          parts: [["*", "REB"], ["*", "AST"]] }
    ];
    const HOCKEY = [
        { key: "hk_goals",  group: "Skaters", label: "Goals",         parts: [["skater", "G"]] },
        { key: "hk_ast",    group: "Skaters", label: "Assists",       parts: [["skater", "A"]] },
        { key: "hk_pts",    group: "Skaters", label: "Points (G+A)",  parts: [["skater", "G"], ["skater", "A"]] },
        { key: "hk_sog",    group: "Skaters", label: "Shots on Goal", parts: [["skater", "S"]] },
        { key: "hk_hits",   group: "Skaters", label: "Hits",          parts: [["skater", "HT"]] },
        { key: "hk_blk",    group: "Skaters", label: "Blocked Shots", parts: [["skater", "BS"]] },
        { key: "hk_saves",  group: "Goalies", label: "Saves",         parts: [["goalies", "SV"]] }
    ];
    const BASEBALL = [
        { key: "bs_hits",  group: "Batters",  label: "Hits",          parts: [["batting", "H"]] },
        { key: "bs_hr",    group: "Batters",  label: "Home Runs",     parts: [["batting", "HR"]] },
        { key: "bs_rbi",   group: "Batters",  label: "RBIs",          parts: [["batting", "RBI"]] },
        { key: "bs_runs",  group: "Batters",  label: "Runs",          parts: [["batting", "R"]] },
        { key: "bs_bb",    group: "Batters",  label: "Walks",         parts: [["batting", "BB"]] },
        { key: "bs_so",    group: "Batters",  label: "Strikeouts (batter)", parts: [["batting", "K"]] },
        { key: "bs_hrr",   group: "Batters",  label: "Hits+Runs+RBIs", parts: [["batting", "H"], ["batting", "R"], ["batting", "RBI"]] },
        { key: "bs_k",     group: "Pitchers", label: "Strikeouts (pitcher)", parts: [["pitching", "K"]] },
        { key: "bs_ha",    group: "Pitchers", label: "Hits Allowed",  parts: [["pitching", "H"]] },
        { key: "bs_er",    group: "Pitchers", label: "Earned Runs",   parts: [["pitching", "ER"]] },
        { key: "bs_bba",   group: "Pitchers", label: "Walks Allowed", parts: [["pitching", "BB"]] }
    ];
    const PROP_SPORTS = { nfl: STATS, nba: BASKETBALL, nhl: HOCKEY, mlb: BASEBALL };
    const propLeagues = Object.keys(PROP_SPORTS);
    const statsFor = lg => PROP_SPORTS[lg] || [];
    const ALL_STATS = [...STATS, ...BASKETBALL, ...HOCKEY, ...BASEBALL];
    const statDef = key => ALL_STATS.find(s => s.key === key);
    // sensible stat when a player is picked: by league and position
    const defaultStat = (lg, pos) => lg === "nba" ? "bk_pts"
        : lg === "nhl" ? (pos === "G" ? "hk_saves" : "hk_sog")
        : lg === "mlb" ? (pos === "P" || pos === "SP" || pos === "RP" ? "bs_k" : "bs_hits")
        : null;

    const cache = new Map();           // url -> { t, data }
    async function getJSON(url, ttl) {
        const hit = cache.get(url);
        if (hit && Date.now() - hit.t < ttl) return hit.data;
        const res = await fetch(url);
        if (!res.ok) throw new Error("ESPN " + res.status);
        const data = await res.json();
        cache.set(url, { t: Date.now(), data });
        return data;
    }

    /* ---------- Prop builder helpers ---------- */
    async function games(league) {
        const all = await events(league);
        return all
            .filter(e => e.status?.type?.state !== "post")
            .map(e => {
                const comp = e.competitions[0];
                const side = ha => comp.competitors.find(c => c.homeAway === ha)?.team || {};
                const away = side("away"), home = side("home");
                const odds = comp.odds?.[0];
                // ESPN's "details" is the point spread in football and basketball. In hockey and baseball it is a
                // moneyline (e.g. "NYY -150"), which would be wrong to prefill as a spread, so it is ignored there.
                const m = ["hockey", "baseball", "soccer"].includes(LEAGUES[league].sport) ? null
                    : /^(\S+)\s+(-?\d+(?:\.\d+)?)$/.exec(odds?.details || "");   // e.g. "KC -6.5"
                const tm = t => ({
                    id: String(t.id), abbr: t.abbreviation || t.shortDisplayName,
                    name: t.shortDisplayName || t.displayName, full: t.displayName
                });
                return {
                    id: e.id, state: e.status.type.state, detail: e.status.type.shortDetail, start: e.date || null,
                    // current score, saved on a live bet so everyone can see the game state when it was placed
                    scoreLine: e.status.type.state === "in"
                        ? [away, home].map(t => `${tm(t).abbr} ${comp.competitors.find(c => String(c.team?.id) === String(t.id))?.score ?? 0}`).join(" – ")
                        : "",
                    label: `${tm(away).abbr} @ ${tm(home).abbr}`,
                    teams: [tm(away), tm(home)],
                    // ESPN's current line, used to prefill the form
                    line: { fav: m ? m[1] : null, spread: m ? Number(m[2]) : null, total: odds?.overUnder ?? null }
                };
            });
    }

    async function roster(league, team) {
        const d = await getJSON(url(league, `${LEAGUES[league].path}/teams/${team.id}/roster`), 6 * 3600000);
        const out = [], add = a => out.push({ id: String(a.id), name: a.displayName || a.fullName, pos: a.position?.abbreviation || "", team: team.abbr });
        (d.athletes || []).forEach(g => {
            if (!g.items) return add(g);                                        // basketball: one flat list
            if (LEAGUES[league].sport === "football" && !["offense", "defense", "specialTeam"].includes(g.position)) return;
            g.items.forEach(add);                                               // football, hockey, baseball: grouped by position
        });
        return out;
    }

    /* ---------- Box score + grading ---------- */
    function statValue(box, athleteId, def) {
        let played = false, total = 0;
        for (const team of box?.players || []) {
            for (const cat of team.statistics || []) {
                const row = (cat.athletes || []).find(a => String(a.athlete?.id) === String(athleteId));
                if (row && !row.didNotPlay && row.stats?.length) played = true;      // a scratched or benched player has no line
                const cn = cat.name || cat.type || "";
                for (const [catName, label, sub] of def.parts) {
                    const hit = catName === "*" || cn === catName || (catName === "skater" && ["forwards", "defenses", "skaters"].includes(cn));
                    if (!hit || !row || row.didNotPlay) continue;
                    const raw = row.stats?.[cat.labels.indexOf(label)];
                    const n = parseFloat(sub === undefined ? raw : String(raw).split(/[\/-]/)[sub]);
                    if (Number.isFinite(n)) total += n;
                }
            }
        }
        return { played, value: total };
    }

    const fmt = n => (n > 0 ? "+" : "") + n;
    const PUSH = "Landed exactly on the line (push). Grade it by hand.";

    /* Grades one structured pick (spread / moneyline / total / player prop)
       against a game summary. grade: "won" | "lost" | "pending". */
    function gradePick(pick, summary) {
        const comp = summary.header?.competitions?.[0];
        const state = comp?.status?.type?.state || "pre";
        const detail = comp?.status?.type?.shortDetail || "";
        const fullScore = id => Number(comp?.competitors?.find(c => String(c.id) === String(id))?.score);
        let score = fullScore;
        // A half / quarter / period / first-5 bet is graded on that stretch of the game only (ESPN's per-period linescores)
        let periodDone = null;
        if (pick.period && ["spread", "ml", "total", "teamtotal"].includes(pick.kind)) {
            const sport = LEAGUES[pick.league]?.sport, soccer = sport === "soccer";
            const n = /^[qp](\d)$/.exec(pick.period)?.[1];
            const idx = n ? [Number(n) - 1] : pick.period === "h1" ? (soccer ? [0] : [0, 1]) : pick.period === "h2" ? (soccer ? [1] : [2, 3])
                : pick.period === "f5" ? [0, 1, 2, 3, 4] : null;
            if (!idx) return { kind: pick.kind, line: pick.line, state, detail, scoreLine: "", value: null, grade: "pending" };
            const lines = id => comp?.competitors?.find(c => String(c.id) === String(id))?.linescores || [];
            const last = Math.max(...idx);
            // the stretch is over once the game is final or the next period has started
            periodDone = state === "post" || [pick.teamId, pick.oppId, pick.awayId, pick.homeId].filter(Boolean).every(id => lines(id).length > last + 1);
            score = id => {
                const ls = lines(id);
                if (ls.length <= idx[0]) return NaN;                           // that period hasn't started
                return idx.reduce((s, i) => s + (i < ls.length ? Number(ls[i].displayValue ?? ls[i].value ?? 0) : 0), 0);
            };
        }
        // game clock + score for the bet slip, e.g. "4:12 - 3rd" and "BAL 10 – JAX 21"
        const teams = (comp?.competitors || []).slice().sort((a, b) => (a.homeAway === "away" ? -1 : 1) - (b.homeAway === "away" ? -1 : 1));
        const scoreLine = state === "pre" || teams.length < 2 ? "" :
            teams.map(c => `${c.team?.abbreviation || "?"} ${c.score ?? 0}`).join(" – ");
        const base = { kind: pick.kind, line: pick.line, state, detail, scoreLine };
        if (state === "pre") return { ...base, value: null, grade: "pending" };
        const final = periodDone !== null ? periodDone : state === "post";

        if (pick.kind === "firstbasket" || pick.kind === "firstgoal") {
            // the first made basket (not a free throw) or the first goal, from the play-by-play; the scorer is the first participant
            const goals = (summary.plays || []).filter(p => p.scoringPlay && (pick.kind === "firstgoal" || (p.scoreValue || 0) >= 2))
                .sort((a, b) => Number(a.sequenceNumber) - Number(b.sequenceNumber));
            if (!goals.length) return { ...base, value: null, text: pick.kind === "firstgoal" ? "No goal yet" : "No basket yet", grade: "pending" };
            const id = goals[0].participants?.[0]?.athlete?.id;
            if (id == null) return { ...base, value: null, text: "First scorer unknown", grade: "pending", note: "Couldn't tell who scored first. Grade it by hand." };
            const mine = String(id) === String(pick.athleteId);
            return { ...base, value: mine ? 1 : 0, text: mine ? "Scored first" : "Someone else scored first", grade: mine ? "won" : "lost" };
        }

        if (pick.kind === "dnb" || pick.kind === "dc") {                  // soccer: draw no bet, double chance
            const mine = pick.kind === "dnb" ? score(pick.teamId) : score(pick.awayId), theirs = pick.kind === "dnb" ? score(pick.oppId) : score(pick.homeId);
            if (![mine, theirs].every(Number.isFinite)) return { ...base, value: null, grade: "pending" };
            const r = { ...base, value: mine - theirs, text: `${mine}\u2013${theirs}` };
            if (!final) return { ...r, grade: "pending" };
            if (pick.kind === "dnb") return mine === theirs ? { ...r, grade: "pending", note: "Draw: your stake is refunded. Grade it by hand." } : { ...r, grade: mine > theirs ? "won" : "lost" };
            const now = theirs > mine ? "home" : theirs < mine ? "away" : "draw";      // awayId/homeId were read into mine/theirs
            return { ...r, grade: (pick.outcomes || []).includes(now) ? "won" : "lost" };
        }

        if (pick.kind === "firsttd") {
            // the first touchdown in ESPN's scoring plays; the scorer's name starts the play text ("Foster Moreau 16 Yd pass from ...")
            const tds = (summary.scoringPlays || []).filter(p => (p.scoringType?.name || "").toLowerCase() === "touchdown" || (p.type?.abbreviation === "TD"));
            const nm = s => String(s || "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
            if (!tds.length) {
                return final ? { ...base, value: null, text: "No touchdown scored", grade: "pending", note: "No touchdown was scored. Grade it by hand (most books refund)." }
                    : { ...base, value: null, text: "No touchdown yet", grade: "pending" };
            }
            const first = tds[0], raw = String(first.text || "");
            const m = /^(.*?)\s+\d+\s*(?:yd|yard)/i.exec(raw) || /^(.*?)\s+\d/.exec(raw);
            if (!m) return { ...base, value: null, text: "First TD: " + raw.slice(0, 40), grade: "pending", note: "Couldn't tell who scored the first touchdown. Grade it by hand." };
            const scorer = nm(m[1]).split(" "), want = nm(pick.athleteName).split(" ");
            const sfx = /^(jr|sr|ii|iii|iv)$/, last = a => a.filter(w => !sfx.test(w)).pop();
            const mine = scorer.join(" ") === want.join(" ") || (last(scorer) === last(want) && scorer[0][0] === want[0][0]);
            const r = { ...base, value: mine ? 1 : 0, text: mine ? "Scored the first TD" : "First TD: " + m[1] };
            return { ...r, grade: mine ? "won" : "lost" };
        }

        if (pick.kind === "prop") {
            const def = statDef(pick.stat);
            if (!def) return { ...base, value: null, grade: "pending" };
            const { played, value } = statValue(summary.boxscore, pick.athleteId, def);
            const over = pick.side === "over", exceeded = value > pick.line;
            const target = pick.atLeast ?? pick.line;          // an "At least 50" prop shows progress toward 50
            const r = { ...base, value, text: `${value} / ${target}`, ratio: Math.min(1, value / (target || 1)) };
            // Live: an over that clears the line is a lock; an under that passes it is dead.
            if (!final) return { ...r, grade: exceeded ? (over ? "won" : "lost") : "pending" };
            if (!played) return { ...r, grade: "pending", note: "No stats recorded for this player. Grade it by hand." };
            if (value === pick.line) return { ...r, grade: "pending", note: PUSH };
            return { ...r, grade: (over ? exceeded : !exceeded) ? "won" : "lost" };
        }

        if (pick.kind === "result") {                 // soccer 3-way: home win, draw or away win (as ESPN scores the match)
            const a = score(pick.awayId), h = score(pick.homeId);
            if (![a, h].every(Number.isFinite)) return { ...base, value: null, grade: "pending" };
            const now = h > a ? "home" : h < a ? "away" : "draw";
            const r = { ...base, value: h - a, text: `${h}\u2013${a}` };
            if (!final) return { ...r, grade: "pending" };
            return { ...r, grade: now === pick.outcome ? "won" : "lost" };
        }

        if (pick.kind === "btts") {                   // both teams to score
            const a = score(pick.awayId), h = score(pick.homeId);
            if (![a, h].every(Number.isFinite)) return { ...base, value: null, grade: "pending" };
            const both = a > 0 && h > 0, yes = pick.side === "yes";
            const r = { ...base, value: both ? 1 : 0, text: `${h}\u2013${a}` };
            if (!final) return { ...r, grade: both ? (yes ? "won" : "lost") : "pending" };   // once both have scored it is settled
            return { ...r, grade: yes === both ? "won" : "lost" };
        }

        if (pick.kind === "total") {
            const a = score(pick.awayId), h = score(pick.homeId), sum = a + h;
            if (![a, h].every(Number.isFinite)) return { ...base, value: null, grade: "pending" };
            const over = pick.side === "over", exceeded = sum > pick.line;
            const r = { ...base, value: sum, text: `${sum} / ${pick.line}`, ratio: Math.min(1, sum / pick.line) };
            if (!final) return { ...r, grade: exceeded ? (over ? "won" : "lost") : "pending" };
            if (sum === pick.line) return { ...r, grade: "pending", note: PUSH };
            return { ...r, grade: (over ? exceeded : !exceeded) ? "won" : "lost" };
        }

        if (pick.kind === "teamtotal") {
            const pts = score(pick.teamId);
            if (!Number.isFinite(pts)) return { ...base, value: null, grade: "pending" };
            const over = pick.side === "over", exceeded = pts > pick.line;
            const r = { ...base, value: pts, text: `${pick.teamAbbr} ${pts} / ${pick.line}`, ratio: Math.min(1, pts / pick.line) };
            if (!final) return { ...r, grade: exceeded ? (over ? "won" : "lost") : "pending" };
            if (pts === pick.line) return { ...r, grade: "pending", note: PUSH };
            return { ...r, grade: (over ? exceeded : !exceeded) ? "won" : "lost" };
        }

        // spread / moneyline: compare the picked team to its opponent
        const mine = score(pick.teamId), theirs = score(pick.oppId);
        if (![mine, theirs].every(Number.isFinite)) return { ...base, value: null, grade: "pending" };
        const margin = mine - theirs;
        if (pick.kind === "ml") {
            const r = { ...base, value: margin, text: `${pick.teamAbbr} ${mine}–${theirs}`, cover: margin > 0 };
            if (!final) return { ...r, grade: "pending" };
            return margin === 0 ? { ...r, grade: "pending", note: "Tie. Grade it by hand." } : { ...r, grade: margin > 0 ? "won" : "lost" };
        }
        const adj = margin + pick.line;               // > 0 means the pick covers
        const r = { ...base, value: margin, text: `${pick.teamAbbr} ${fmt(margin)} · needs to cover ${fmt(pick.line)}`, cover: adj > 0 };
        if (!final) return { ...r, grade: "pending" };
        return adj === 0 ? { ...r, grade: "pending", note: PUSH } : { ...r, grade: adj > 0 ? "won" : "lost" };
    }

    const progress = {};   // legId -> result of gradeProp

    /* Fetch box scores for every pending prop leg, record progress, auto-grade.
       Returns how many legs were checked (0 means nothing to render). */
    async function refresh() {
        const targets = [];
        Store.bets({ all: true }).forEach(b => b.legs.forEach(l => {
            if (l.pick && l.status === "pending") targets.push({ bet: b, leg: l });
        }));
        if (!targets.length) return 0;

        const keys = [...new Set(targets.map(t => `${t.leg.pick.league}:${t.leg.pick.eventId}`))];
        const summaries = {};
        await Promise.all(keys.map(async k => {
            const [lg, id] = k.split(":");
            try { summaries[k] = await getJSON(url(lg, `${LEAGUES[lg].path}/summary?event=${id}`), 30000); }
            catch (e) { console.error("live", k, e); }
        }));

        for (const { bet, leg } of targets) {
            const sum = summaries[`${leg.pick.league}:${leg.pick.eventId}`];
            if (!sum) continue;
            const r = gradePick(leg.pick, sum);
            progress[leg.id] = r;
            if (r.grade !== "pending" && !leg.manual) {
                Store.setLegStatus(bet.id, leg.id, r.grade, { auto: true, actual: r.value });
            }
        }
        return targets.length;
    }

    return { LEAGUES, STATS, statsFor, propLeagues, defaultStat, statDef, games, roster, refresh, progress, gradePick, getJSON, url, events };
})();
