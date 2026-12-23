/* ============================================================
   Bracket engine shared by the group's bracket page and the superadmin builder.
   A tournament is { kind: "ncaam" | "worldcup", name, year, regions: [{ name, teams: [...] }], lock, results, finalScore }.
   Single elimination over regions x teams-per-region teams (a power of two). Games are named "<round>-<index>";
   game (r, i) is fed by (r-1, 2i) and (r-1, 2i+1). Teams are named "<region>-<position>" (position 1..n), so renaming
   a team never breaks anyone's picks.  "ncaam": 4 regions x 16, standard seed pairing (1v16, 8v9 ...).
   "worldcup": one list of 8/16/32/64 teams in bracket order (neighbours meet in the first round).
   ============================================================ */
const BK = (() => {
    const SEED16 = [[1, 16], [8, 9], [5, 12], [4, 13], [6, 11], [3, 14], [7, 10], [2, 15]];
    const NCAA = { 1: "Championship", 2: "Final Four", 4: "Elite 8", 8: "Sweet 16", 16: "Round of 32", 32: "Round of 64" };
    const GEN = { 1: "Final", 2: "Semifinals", 4: "Quarterfinals", 8: "Round of 16", 16: "Round of 32", 32: "Round of 64", 64: "Round of 128" };
    const KINDS = {
        ncaam: { label: "March Madness (men's)", seeded: true, regionCounts: [4], teamsPer: [16], defaultNames: ["East", "West", "South", "Midwest"] },
        worldcup: { label: "World Cup knockout", seeded: false, regionCounts: [1], teamsPer: [8, 16, 32, 64], defaultNames: ["Knockout stage"] }
    };
    const gid = (r, i) => `${r}-${i}`;
    const isPow2 = n => n >= 2 && (n & (n - 1)) === 0;

    function structure(t) {
        const R = t.regions.length, n = t.regions[0].teams.length, N = R * n;
        const total = Math.round(Math.log2(N)), m = Math.round(Math.log2(n));
        const gamesIn = r => N / 2 ** r, all = [];
        for (let r = 1; r <= total; r++) for (let i = 0; i < gamesIn(r); i++) all.push(gid(r, i));
        return { R, n, N, m, total, gamesIn, all, seeded: !!KINDS[t.kind]?.seeded, champ: gid(total, 0) };
    }
    const pts = r => 2 ** (r - 1);
    const roundName = (t, S, r) => ((t.kind === "ncaam" ? NCAA : GEN)[S.gamesIn(r)]) || `Round ${r}`;
    const posOf = key => Number(key.split("-")[1]);
    const teamName = (t, key) => { if (!key) return ""; const [r, s] = key.split("-").map(Number); return t.regions[r]?.teams?.[s - 1] || `#${s}`; };

    function teamsOf(S, g, picks) {                       // the two teams that meet in game g, given the winners so far (null = not known yet)
        const [r, i] = g.split("-").map(Number);
        if (r === 1) {
            const per = S.n / 2, reg = Math.floor(i / per), j = i % per;
            const [a, b] = S.seeded ? SEED16[j] : [2 * j + 1, 2 * j + 2];
            return [`${reg}-${a}`, `${reg}-${b}`];
        }
        return [picks[gid(r - 1, 2 * i)] || null, picks[gid(r - 1, 2 * i + 1)] || null];
    }
    function tidy(S, picks) {                             // drop any pick whose team is no longer in that game
        for (let r = 2; r <= S.total; r++) for (let i = 0; i < S.gamesIn(r); i++) {
            const g = gid(r, i);
            if (picks[g] && !teamsOf(S, g, picks).includes(picks[g])) delete picks[g];
        }
        return picks;
    }
    function eliminated(S, results) {
        const out = new Set();
        S.all.forEach(g => { if (results[g]) teamsOf(S, g, results).forEach(x => { if (x && x !== results[g]) out.add(x); }); });
        return out;
    }
    function score(S, picks, results) {
        const dead = eliminated(S, results);
        let p = 0, best = 0;
        S.all.forEach(g => {
            const r = Number(g.split("-")[0]);
            if (results[g]) { if (picks[g] === results[g]) { p += pts(r); best += pts(r); } }
            else if (picks[g] && !dead.has(picks[g])) best += pts(r);
        });
        return { pts: p, best };
    }

    // ----- drawing -----
    const range = (n, start) => Array.from({ length: n }, (_, k) => start + k);
    function game(esc, t, S, g, picks, results, dead, editable, resultsMode) {
        const [a, b] = teamsOf(S, g, resultsMode ? results : picks);
        const btn = key => {
            if (!key) return `<button type="button" class="bk-team tbd" disabled><span class="bk-seed"></span><span class="bk-name">TBD</span></button>`;
            const chosen = picks[g] === key, official = results[g];
            let cls = chosen ? " picked" : "";
            if (!resultsMode) { if (chosen && official) cls += official === key ? " right" : " wrong"; else if (dead.has(key)) cls += " dead"; }
            return `<button type="button" class="bk-team${cls}" data-g="${g}" data-t="${key}" ${editable ? "" : "disabled"} aria-pressed="${chosen}"><span class="bk-seed">${S.seeded ? posOf(key) : ""}</span><span class="bk-name">${esc(teamName(t, key))}</span></button>`;
        };
        return `<div class="bk-game">${btn(a)}${btn(b)}</div>`;
    }
    function column(esc, t, S, r, idxs, picks, results, dead, editable, resultsMode) {
        return `<div class="bk-col r${Math.min(r, 6)}"><div class="bk-col-h">${esc(roundName(t, S, r))} <small>${pts(r)} pt${pts(r) > 1 ? "s" : ""}</small></div><div class="bk-col-body">` +
            idxs.map(i => game(esc, t, S, gid(r, i), picks, results, dead, editable, resultsMode)).join("") + `</div></div>`;
    }
    const champCol = (esc, t, S, picks) => { const c = picks[S.champ]; return `<div class="bk-col r7"><div class="bk-col-h">Champion</div><div class="bk-col-body"><div class="bk-champ">${c ? `<b>${esc(teamName(t, c))}</b>${S.seeded ? `<span>${posOf(c)} seed</span>` : ""}` : "<span>Not picked yet</span>"}</div></div></div>`; };
    // tab k: a region (rounds inside it). With several regions the last tab holds the rounds after the regions meet.
    function tabNames(t, S) { const names = t.regions.map(x => x.name || "Region"); return S.R > 1 ? [...names, S.R === 2 ? "Final" : "Final Four"] : names; }
    function board(esc, t, S, tab, picks, results, editable, resultsMode) {
        const dead = eliminated(S, results), col = (r, idxs) => column(esc, t, S, r, idxs, picks, results, dead, editable, resultsMode);
        let html = "";
        if (tab < S.R) {
            for (let r = 1; r <= S.m; r++) { const per = S.n / 2 ** r; html += col(r, range(per, tab * per)); }
            if (S.R === 1) html += champCol(esc, t, S, picks);
        } else {
            for (let r = S.m + 1; r <= S.total; r++) html += col(r, range(S.gamesIn(r), 0));
            html += champCol(esc, t, S, picks);
        }
        return html;
    }
    return { KINDS, structure, pts, roundName, teamName, posOf, teamsOf, tidy, eliminated, score, board, tabNames, isPow2, gid };
})();
