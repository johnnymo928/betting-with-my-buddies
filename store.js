/* ============================================================
   Shared data layer, backed by Firebase (Firestore + Auth).

   Same synchronous API the pages have always used (Store.bets(), Store.addBet(), ...), but the data
   now lives in one group (?g=<groupId>) and the person is whoever is signed in.
   - Nothing runs until `Store.ready` resolves: boot.js loads each page's scripts after it.
   - Reads come from an in-memory copy kept fresh by live Firestore listeners (a "storage" event fires on change).
   - Writes update that copy at once, then go to Firestore; if the server refuses, the copy snaps back and a notice shows.
   - Signed out, not a member, or the group is gone: the page sends you to the home page.
   ============================================================ */
const Store = (() => {
    const SDK = "https://www.gstatic.com/firebasejs/11.10.0/";
    const COLORS = ["#3ea6ff", "#34d399", "#f5b942", "#f87171", "#a78bfa", "#f472b6", "#22d3ee", "#fb923c"];

    const esc = s => String(s ?? "").replace(/[&<>"']/g, c =>
        ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const clean = o => JSON.parse(JSON.stringify(o));                  // Firestore refuses undefined values
    const ms = v => v == null ? null : typeof v === "number" ? v : v.toMillis ? v.toMillis() : Date.parse(v);
    const colorFor = id => { let h = 0; for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return COLORS[h % COLORS.length]; };

    /* ---------- state ---------- */
    let F = null;                                   // firebase modules once loaded
    let myGroupList = [];
    let uidNow = null, gid = null, gdoc = null, role = null, userDoc = null;
    const COLL = ["members", "bets", "comments", "posts", "pulls", "poolPicks", "flags", "squares", "squareClaims", "settings"];
    const raw = {}, ovl = {};                       // raw: last server snapshot; ovl: our writes not yet confirmed
    COLL.forEach(c => { raw[c] = new Map(); ovl[c] = new Map(); });
    const stakes = {};                              // private stakes we are allowed to see: betId -> amount
    const stakeAsked = new Set();
    let sharedMine = new Map();                     // our sharedBets copies: id -> data
    let cache = null, syncStatus = "connecting", pendingN = 0, lastError = "";
    const statusListeners = [];
    const setStatus = s => { syncStatus = s; statusListeners.forEach(f => f(s)); };
    const DEL = Symbol("deleted");

    const view = c => {
        const m = new Map(raw[c]);
        ovl[c].forEach((v, k) => { if (v === DEL) m.delete(k); else m.set(k, v); });
        return m;
    };

    /* ---------- notices ---------- */
    function toast(msg) {
        let el = document.getElementById("store-toast");
        if (!el) {
            el = document.createElement("div"); el.id = "store-toast"; el.setAttribute("role", "alert");
            el.style.cssText = "position:fixed;left:50%;bottom:20px;transform:translateX(-50%);background:#7f1d1d;color:#fff;padding:10px 16px;border-radius:10px;z-index:99;max-width:90vw;font:14px Inter,sans-serif;box-shadow:0 4px 18px #0008";
            document.body.appendChild(el);
        }
        el.textContent = msg; el.hidden = false;
        clearTimeout(el._t); el._t = setTimeout(() => { el.hidden = true; }, 6000);
    }
    const goHome = why => { try { sessionStorage.setItem("bwmb.why", why || ""); } catch {} location.replace("index.html"); };

    /* ---------- change events ---------- */
    let tick = 0;
    function changed() {
        cache = null;
        if (!ready.done) return;
        clearTimeout(tick); tick = setTimeout(() => window.dispatchEvent(new Event("storage")), 40);
    }

    /* ---------- derived lists ---------- */
    // When a leg is voided the sportsbook re-prices the parlay. An admin enters the new odds on the voided leg (adjOdds);
    // the newest one wins. bet.odds is then the odds the bet really pays, and origOdds keeps what was placed.
    const effOdds = (legs, base) => {
        const v = (legs || []).filter(l => l.status === "void" && Number.isFinite(l.adjOdds)).sort((a, b) => (b.settledAt || 0) - (a.settledAt || 0))[0];
        return v ? v.adjOdds : base;
    };
    function build() {
        if (cache) return cache;
        const members = [...view("members")].map(([id, d]) => ({ id, name: d.profileName, symbol: d.symbol || "", color: colorFor(id), role: d.role, joinedAt: ms(d.joinedAt) || 0 }))
            .sort((a, b) => a.joinedAt - b.joinedAt || a.name.localeCompare(b.name));
        const bets = [...view("bets")].map(([id, d]) => ({
            id, profileId: d.authorUid, authorUid: d.authorUid, createdAt: ms(d.createdAt) || 0, kickoff: ms(d.kickoff),
            type: d.type, odds: effOdds(d.legs, d.odds), origOdds: d.odds, legs: d.legs || [], private: !!d.private, book: d.book || "", status: d.status, units: d.units,
            stake: d.private ? (stakes[id] ?? null) : d.stake,
            payoutX: typeof d.payoutX === "number" ? d.payoutX : null, cashedOut: !!d.cashedOut,
            ...(d.deleted ? { deleted: true, deletedAt: ms(d.deletedAt) } : {})
        }));
        const comments = [...view("comments")].map(([id, d]) => ({ id, betId: d.betId, profileId: d.authorUid, text: d.text, createdAt: ms(d.createdAt) || 0 }));
        const posts = [...view("posts")].map(([id, d]) => ({ id, profileId: d.authorUid, text: d.text, createdAt: ms(d.createdAt) || 0 }));
        const picks = [...view("poolPicks")].map(([id, d]) => ({
            ...d, id, profileId: d.authorUid, createdAt: ms(d.createdAt) || 0, start: d.start ? new Date(ms(d.start)).toISOString() : null }));
        const flags = [...view("flags")].map(([id, d]) => ({ ...d, id }));
        const boards = [...view("squares")].map(([id, d]) => ({ ...d, id, mode: "sqboard", createdAt: ms(d.createdAt) || 0 }));
        const claims = [...view("squareClaims")].map(([id, d]) => ({ id, boardId: d.boardId, n: d.n, profileId: d.authorUid }));
        const settings = {}; view("settings").forEach((d, id) => { settings[id] = d; });
        return (cache = { members, bets, comments, posts, picks, flags, boards, claims, settings });
    }

    /* ---------- who and where ---------- */
    const me = () => { const m = build().members.find(x => x.id === uidNow); return { uid: uidNow, name: m?.name || userDoc?.displayName || "", role, shareDefault: !!userDoc?.shareDefault }; };
    const isAdmin = () => role === "owner" || role === "admin";
    const isOwner = () => role === "owner";
    // A group picks the sports it plays (one or several). College is never mixed with pro, and each sport is viewed on its own:
    // the switcher in the nav sets the one you are looking at, and bets, scores and stats show only that sport. Squares ignore it.
    const SPORTS = {
        nfl:   { label: "NFL (pro football)",                   short: "NFL",   leagues: ["nfl"] },
        ncaaf: { label: "College football",                     short: "NCAAF", leagues: ["ncaaf"] },
        nba:   { label: "NBA (pro basketball)",                 short: "NBA",   leagues: ["nba"] },
        ncaab: { label: "College basketball (men's + women's)", short: "NCAAB", leagues: ["ncaam", "ncaaw"] },
        nhl:   { label: "NHL (hockey)",                         short: "NHL",   leagues: ["nhl"] },
        mlb:   { label: "MLB (baseball)",                       short: "MLB",   leagues: ["mlb"] },
        soccer: { label: "Soccer (Premier League, MLS, Champions League, World Cup)", short: "Soccer", leagues: ["epl", "mls", "ucl", "wc"] }
    };
    const LEAGUE_SPORT = { nfl: "nfl", ncaaf: "ncaaf", nba: "nba", ncaam: "ncaab", ncaaw: "ncaab", nhl: "nhl", mlb: "mlb", epl: "soccer", mls: "soccer", ucl: "soccer", wc: "soccer" };
    const sports = () => {
        const list = (Array.isArray(gdoc?.sports) ? gdoc.sports : []).filter(s => SPORTS[s]);
        if (list.length) return list;
        // groups made before this existed: "football" meant NFL and college football together
        return gdoc?.sport === "basketball" ? ["nba", "ncaab"] : SPORTS[gdoc?.sport] ? [gdoc.sport] : ["nfl", "ncaaf"];
    };
    const viewKey = () => "bwmb.view." + gid;
    const viewSport = () => { let v = null; try { v = localStorage.getItem(viewKey()); } catch (e) {} return sports().includes(v) ? v : sports()[0]; };
    // Pages that can redraw themselves set window.__viewInPlace and listen for "bwmb:view"; the rest simply reload.
    const setView = v => {
        if (!sports().includes(v)) return;
        try { localStorage.setItem(viewKey(), v); } catch (e) {}
        if (window.__viewInPlace) window.dispatchEvent(new Event("bwmb:view")); else location.reload();
    };
    const allowsLeague = lg => SPORTS[viewSport()].leagues.includes(lg);
    // the sports a bet belongs to, from its legs. A bet with no league on any leg (typed by hand) shows in every view.
    const betSports = b => [...new Set((b.legs || []).map(l => LEAGUE_SPORT[l.pick?.league]).filter(Boolean))];
    const group = () => ({ id: gid, name: gdoc?.name || "", allowGlobal: !!gdoc?.allowGlobal, inviteCode: gdoc?.inviteCode, sports: sports() });
    const canGrade = bet => !!bet && (isAdmin() || bet.authorUid === uidNow);

    /* ---------- low-level write helpers ---------- */
    const ref = (c, id) => F.doc(F.db, "groups", gid, c, id);
    const col = c => F.collection(F.db, "groups", gid, c);
    const newId = c => F.doc(col(c)).id;
    const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

    // run a write: show it locally now, send it, and undo the local copy if the server says no
    function run(effects, send) {
        effects.forEach(([c, id, v]) => ovl[c].set(id, v));
        changed();
        pendingN++; setStatus(syncStatus);
        const done = () => { effects.forEach(([c, id, v]) => { if (ovl[c].get(id) === v) ovl[c].delete(id); }); pendingN--; changed(); setStatus(syncStatus); };
        return Promise.resolve().then(send).then(() => { done(); if (syncStatus === "error") setStatus("synced"); }, e => {
            done(); console.error("write failed", e);
            const denied = e?.code === "permission-denied";
            toast(denied ? "That change isn't allowed (it may be locked, or you don't have permission)." : "Couldn't save that. Check your connection and try again.");
            if (!denied) setStatus("error");
        });
    }

    // delete many documents of one collection (admin resets): shown locally at once, removed in batches of 400
    function deleteMany(c, ids) {
        if (!ids.length) return Promise.resolve();
        const chunks = []; for (let i = 0; i < ids.length; i += 400) chunks.push(ids.slice(i, i + 400));
        return run(ids.map(id => [c, id, DEL]), async () => {
            for (const part of chunks) { const w = F.writeBatch(F.db); part.forEach(id => w.delete(ref(c, id))); await w.commit(); }
        });
    }

    /* ---------- Profiles (the group's members) ---------- */
    const profiles = () => build().members.slice();
    const profile = id => build().members.find(p => p.id === id);
    // your own symbol: an emoji or a couple of characters shown on the Squares you claim
    function setSymbol(text) {
        if (!uidNow) throw new Error("Sign in first.");
        const sym = Array.from(String(text || "").trim()).slice(0, 3).join("");
        const cur = view("members").get(uidNow);
        run([["members", uidNow, { ...cur, symbol: sym }]], () => F.updateDoc(ref("members", uidNow), { symbol: sym }));
        return sym;
    }
    function updateProfile(id, fields) {                          // you can rename yourself
        if (id !== uidNow) throw new Error("You can only change your own name.");
        const n = String(fields.name || "").trim();
        if (!n) throw new Error("Name is required.");
        if (n.length > 40) throw new Error("Keep it to 40 characters.");
        const cur = view("members").get(id);
        run([["members", id, { ...cur, profileName: n }]], () => F.updateDoc(ref("members", id), { profileName: n }));
    }

    /* ---------- Bets ----------
       bet = { id, profileId (the author's uid), createdAt, type, stake, odds, legs, private, book, status, units, kickoff }
       A private bet keeps its stake in bets/{id}/private/stake: only the author and the group's admins can read it. */
    const byNewest = (a, b) => b.createdAt - a.createdAt;
    const allBets = () => build().bets.filter(b => !b.deleted).sort(byNewest);
    // the bets of the sport being viewed; bets({ all: true }) is every sport (used for grading and the admin page)
    const bets = opt => allBets().filter(b => { if (opt?.all) return true; const s = betSports(b); return !s.length || s.includes(viewSport()); });
    const removedBets = () => build().bets.filter(b => b.deleted).sort((a, b) => (b.deletedAt || 0) - (a.deletedAt || 0));
    const multiplier = odds => odds > 0 ? odds / 100 : 100 / -odds;
    // payoutX = what the sportsbook actually paid, as a multiple of the stake (cash out, or a payout cut by a voided leg).
    // When it is set the bet is settled at that amount; it is a ratio so a private stake is never revealed.
    const betStatus = bet => {
        if (typeof bet.payoutX === "number") return bet.payoutX === 1 ? "void" : bet.payoutX > 1 ? "won" : "lost";     // exactly the stake back = a voided bet
        const live = bet.legs.filter(l => l.status !== "void");            // a voided leg drops out: the rest decide the bet
        if (live.some(l => l.status === "lost")) return "lost";
        if (live.length && live.every(l => l.status === "won")) return "won";
        return "pending";
    };
    // units: what the bet won or lost in "stakes" (a win at +200 is +2, a loss is -1). Same for any stake size, so nothing leaks.
    const unitsOf = bet => { if (typeof bet.payoutX === "number") return Math.round((bet.payoutX - 1) * 1e4) / 1e4; const s = betStatus(bet); return s === "won" ? multiplier(bet.odds) : s === "lost" ? -1 : 0; };
    const betProfit = bet => {
        if (typeof bet.payoutX === "number") return bet.stake * (bet.payoutX - 1);
        const s = betStatus(bet);
        return s === "won" ? bet.stake * multiplier(bet.odds) : s === "lost" ? -bet.stake : 0;
    };

    function addBet({ type, stake, odds, legs, privateAmount, book, shareGlobal }) {
        if (!uidNow) throw new Error("Sign in first.");
        const clean_ = legs.map(l => typeof l === "string" ? { text: l.trim() } : { text: String(l.text).trim(), pick: l.pick }).filter(l => l.text);
        if (clean_.some(l => l.pick?.start && !l.pick.live && Date.parse(l.pick.start) <= Date.now()))
            throw new Error("A game in this bet has already kicked off. Pick it from the live games to place a live bet.");
        if (type === "parlay" && clean_.length < 2) throw new Error("A parlay needs at least 2 legs.");
        if (type === "single" && clean_.length < 1) throw new Error("Describe your bet.");
        if (!(stake > 0)) throw new Error("Enter a stake above 0.");
        if (!Number.isFinite(odds) || Math.abs(odds) < 100) throw new Error("Odds must be American, like -110 or +250.");

        const id = newId("bets"), now = Date.now(), priv = !!privateAmount;
        const finalLegs = (type === "single" ? clean_.slice(0, 1) : clean_).map(l => ({ id: uid(), text: l.text, status: "pending", ...(l.pick ? { pick: l.pick } : {}) }));
        // the author can fix details until the first game starts (at least 5 minutes, so a typo on a live bet is fixable)
        const starts = finalLegs.map(l => Date.parse(l.pick?.start)).filter(Number.isFinite);
        const kickoff = Math.max(starts.length ? Math.min(...starts) : 0, now + 5 * 60000);
        const doc = clean({ authorUid: uidNow, groupId: gid, createdAt: now, type, odds, legs: finalLegs, private: priv, book: book || "", status: "pending", units: 0, stake: priv ? null : stake });
        const effects = [["bets", id, { ...doc, kickoff: new Date(kickoff) }]];
        if (priv) stakes[id] = stake;
        const share = !!shareGlobal && !!gdoc?.allowGlobal;
        run(effects, async () => {
            const b = F.writeBatch(F.db);
            b.set(ref("bets", id), { ...doc, kickoff: F.Timestamp.fromMillis(kickoff) });
            if (priv) b.set(F.doc(F.db, "groups", gid, "bets", id, "private", "stake"), { amount: stake });
            if (share) b.set(F.doc(F.db, "sharedBets", id), sharedCopy(id, doc));
            await b.commit();
        });
        return { id, profileId: uidNow, createdAt: now, type, stake, odds, legs: finalLegs, private: priv };
    }
    const sharedCopy = (id, d) => ({ authorUid: uidNow, authorName: me().name || "Someone", groupId: gid, createdAt: d.createdAt, type: d.type, odds: d.odds, status: d.status, units: d.units });

    // Change (or mark) one leg. Only the bet's author or a group admin can grade; everyone else's screen just waits for them.
    // Manual changes lock a leg so live grading never overrides them; resetting to pending hands it back to auto-grading.
    function setLegStatus(betId, legId, status, opts = {}) {
        const b = build().bets.find(x => x.id === betId);
        if (!b || !canGrade(b)) return;
        const target = b.legs.find(l => l.id === legId);
        if (!target || ((status === "void" || target.status === "void") && !isAdmin())) return;   // voiding (and undoing it) is admin-only for now
        if (status === "void") return;                                                              // use voidLeg, which also records the new odds
        const legs = b.legs.map(l => {
            if (l.id !== legId) return l;
            const n = { ...l, status };
            delete n.adjOdds;
            if (opts.auto) { n.manual = false; n.actual = opts.actual; } else { n.manual = status !== "pending"; delete n.actual; }
            if (status === "pending") delete n.settledAt; else n.settledAt = Date.now();     // when it was settled, so every device can announce recent hits
            return n;
        });
        const next = { ...b, legs, odds: effOdds(legs, b.origOdds) }, st = betStatus(next), un = unitsOf(next);
        const cur = view("bets").get(betId);
        const patch = clean({ legs, status: st, units: un });
        run([["bets", betId, { ...cur, ...patch }]], async () => {
            const w = F.writeBatch(F.db);
            w.update(ref("bets", betId), patch);
            if (sharedMine.has(betId) && b.authorUid === uidNow) w.update(F.doc(F.db, "sharedBets", betId), { status: st, units: un, odds: next.odds });
            await w.commit();
        });
    }

    // Admin only (for now): a leg was voided by the sportsbook (postponed game, player didn't play, etc.).
    // The parlay then pays on the remaining legs. newOdds is the parlay's new American odds from the slip; leave it empty
    // to keep the old odds, and the payout can still be corrected with "paid a different amount".
    function voidLeg(betId, legId, newOdds) {
        if (!isAdmin()) throw new Error("Only admins can void a leg.");
        const b = build().bets.find(x => x.id === betId);
        if (!b) return;
        const target = b.legs.find(l => l.id === legId);
        if (!target) return;
        if (b.legs.filter(l => l.status !== "void" && l.id !== legId).length < 1) throw new Error("A bet needs at least one leg that isn't voided. If the whole bet was refunded, use \"paid a different amount\" and enter the stake.");
        const odds = newOdds == null || newOdds === "" ? null : Number(newOdds);
        if (odds !== null && (!Number.isFinite(odds) || Math.abs(odds) < 100)) throw new Error("New odds must be American, like +182 or -110.");
        const legs = b.legs.map(l => {
            if (l.id !== legId) return l;
            const n = { ...l, status: "void", manual: true, settledAt: Date.now() };
            delete n.actual; if (odds !== null) n.adjOdds = Math.round(odds); else delete n.adjOdds;
            return n;
        });
        const next = { ...b, legs, odds: effOdds(legs, b.origOdds) }, st = betStatus(next), un = unitsOf(next);
        const cur = view("bets").get(betId);
        const patch = clean({ legs, status: st, units: un });
        run([["bets", betId, { ...cur, ...patch }]], async () => {
            const w = F.writeBatch(F.db);
            w.update(ref("bets", betId), patch);
            if (sharedMine.has(betId) && b.authorUid === uidNow) w.update(F.doc(F.db, "sharedBets", betId), { status: st, units: un, odds: next.odds });
            await w.commit();
        });
    }

    // Record what the sportsbook really paid (a cash out, or a payout that changed because a leg was voided).
    // amount is the total money returned, in dollars; null removes it and the bet goes back to normal grading.
    function setPayout(betId, amount, cashedOut) {
        const b = build().bets.find(x => x.id === betId);
        if (!b || !canGrade(b)) return;
        let patch;
        if (amount == null) patch = { payoutX: null, cashedOut: false };
        else if (amount === "void") patch = { payoutX: 1, cashedOut: false };                     // the whole bet was voided: stake refunded, no win or loss
        else {
            if (!(b.stake > 0)) throw new Error("This bet's stake isn't visible to you, so the payout can't be set.");
            if (!Number.isFinite(amount) || amount < 0) throw new Error("Enter the amount you got back, like 45.50 (0 if nothing).");
            patch = { payoutX: Math.round(amount / b.stake * 1e4) / 1e4, cashedOut: !!cashedOut };
        }
        const next = { ...b, ...patch }, st = betStatus(next), un = unitsOf(next);
        patch = { ...patch, status: st, units: un };
        const cur = view("bets").get(betId);
        run([["bets", betId, { ...cur, ...patch }]], async () => {
            const w = F.writeBatch(F.db);
            w.update(ref("bets", betId), patch);
            if (sharedMine.has(betId) && b.authorUid === uidNow) w.update(F.doc(F.db, "sharedBets", betId), { status: st, units: un, odds: b.odds });
            await w.commit();
        });
    }

    // Bets lost within the last `windowMs`. A bet is lost the moment a leg loses; `legs` are the ones that missed.
    function recentLosses(windowMs) {
        const cutoff = Date.now() - windowMs;
        return bets().filter(b => betStatus(b) === "lost").map(b => {
            const missed = b.legs.filter(l => l.status === "lost");
            if (!missed.every(l => l.settledAt)) return null;          // settled before times were recorded: don't announce
            return { bet: b, missed, at: Math.min(...missed.map(l => l.settledAt)) };
        }).filter(x => x && x.at >= cutoff).sort((a, b) => b.at - a.at);
    }
    // Hits settled within the last `windowMs`: individual legs, and whole bets that have fully hit.
    function recentHits(windowMs) {
        const cutoff = Date.now() - windowMs, legs = [], full = [];
        bets().forEach(b => {
            b.legs.forEach(l => { if (l.status === "won" && l.settledAt && l.settledAt >= cutoff) legs.push({ bet: b, leg: l, at: l.settledAt }); });
            if (betStatus(b) === "won" && b.legs.every(l => l.settledAt)) {
                const at = Math.max(...b.legs.map(l => l.settledAt));
                if (at >= cutoff) full.push({ bet: b, at });
            }
        });
        const newest = (a, b) => b.at - a.at;
        return { legs: legs.sort(newest), full: full.sort(newest) };
    }

    function softDelete(id, on) {                                    // admin: hide a bet everywhere (restorable)
        const cur = view("bets").get(id); if (!cur) return;
        const next = { ...cur };
        if (on) { next.deleted = true; next.deletedAt = Date.now(); } else { delete next.deleted; delete next.deletedAt; }
        run([["bets", id, next]], async () => {
            const w = F.writeBatch(F.db);
            w.update(ref("bets", id), on ? { deleted: true, deletedAt: Date.now() } : { deleted: F.deleteField(), deletedAt: F.deleteField() });
            if (on && sharedMine.has(id)) w.delete(F.doc(F.db, "sharedBets", id));
            await w.commit();
        });
    }
    const removeBet = id => softDelete(id, true);
    const restoreBet = id => softDelete(id, false);
    function deleteBet(id) {                                          // permanent (admin)
        run([["bets", id, DEL]], async () => {
            const w = F.writeBatch(F.db);
            w.delete(ref("bets", id));
            w.delete(F.doc(F.db, "groups", gid, "bets", id, "private", "stake"));
            if (sharedMine.has(id)) w.delete(F.doc(F.db, "sharedBets", id));
            await w.commit();
        });
    }

    // Money still on the line: stake at risk and what it would pay if everything hits.
    // Private bets count toward `count` but never add to the dollar totals.
    const exposure = list => list.filter(b => betStatus(b) === "pending").reduce(
        (a, b) => b.private
            ? { ...a, count: a.count + 1, hidden: a.hidden + 1 }
            : { ...a, atRisk: a.atRisk + b.stake, toWin: a.toWin + b.stake * multiplier(b.odds), count: a.count + 1 },
        { atRisk: 0, toWin: 0, count: 0, hidden: 0 });
    const fmtOdds = o => (o > 0 ? "+" : "") + o;
    const money = n => (n < 0 ? "-$" : "$") + Math.abs(n).toFixed(2);

    /* ---------- Comments ---------- */
    const comments = betId => build().comments.filter(c => c.betId === betId).sort((a, b) => a.createdAt - b.createdAt);
    const allComments = () => build().comments.slice().sort((a, b) => b.createdAt - a.createdAt);
    function addComment({ betId, text }) {
        text = String(text || "").trim().slice(0, 200);
        if (!uidNow) throw new Error("Sign in first.");
        if (!build().bets.some(b => b.id === betId && !b.deleted)) throw new Error("That bet is gone.");
        if (!text) throw new Error("Write something first.");
        const id = newId("comments"), d = { betId, authorUid: uidNow, text, createdAt: Date.now() };
        run([["comments", id, d]], () => F.setDoc(ref("comments", id), d));
        return { id, betId, profileId: uidNow, text, createdAt: d.createdAt };
    }
    /* ---------- Group feed posts ---------- */
    const posts = () => build().posts.slice().sort((a, b) => b.createdAt - a.createdAt);
    function addPost(text) {
        text = String(text || "").trim().slice(0, 500);
        if (!uidNow) throw new Error("Sign in first.");
        if (!text) throw new Error("Write something first.");
        const id = newId("posts"), d = { authorUid: uidNow, text, createdAt: Date.now() };
        run([["posts", id, d]], () => F.setDoc(ref("posts", id), d));
        return { id, profileId: uidNow, text, createdAt: d.createdAt };
    }
    function removePost(id) { run([["posts", id, DEL]], () => F.deleteDoc(ref("posts", id))); }
    function removeComment(id) { run([["comments", id, DEL]], () => F.deleteDoc(ref("comments", id))); }

    /* ---------- Pool picks ----------
       pick = { id, mode: "survivor"|"pickem", profileId, season, week, eventId, teamId, teamAbbr, teamName, gameLabel, start, createdAt }
       survivor: one pick per player per week (choosing again replaces it).  pickem: one pick per player per game. */
    const picks = () => build().picks;
    const poolHidden = () => { const s = build().settings.pool; return !s || s.hidden !== false; };      // hidden unless an admin has shown it
    function setPoolHidden(hidden) {
        const d = { hidden: !!hidden };
        run([["settings", "pool", d]], () => F.setDoc(ref("settings", "pool"), d));
    }
    const pickId = r => r.mode === "survivor" ? `sv:${uidNow}:${r.season}:${r.week}` : `pe:${uidNow}:${r.eventId}`;
    function setPick(r) {
        if (!uidNow) throw new Error("Sign in first.");
        if (Date.parse(r.start) <= Date.now()) throw new Error("That game has already kicked off.");
        const id = pickId(r), old = picks().find(p => p.id === id);
        if (old && old.eventId !== r.eventId && Date.parse(old.start) <= Date.now())
            throw new Error("Your pick for this week is locked: its game already kicked off.");
        if (r.mode === "survivor" && picks().some(p => p.mode === "survivor" && p.profileId === uidNow &&
                p.season === r.season && p.week !== r.week && p.teamId === r.teamId))
            throw new Error(`You already used ${r.teamName} in an earlier week.`);
        const d = clean({ mode: r.mode, authorUid: uidNow, season: r.season, week: r.week, eventId: r.eventId, teamId: r.teamId, teamAbbr: r.teamAbbr,
                          teamName: r.teamName, gameLabel: r.gameLabel, createdAt: Date.now() });
        const shown = { ...d, start: F.Timestamp.fromMillis(Date.parse(r.start)) };
        run([["poolPicks", id, shown]], () => F.setDoc(ref("poolPicks", id), shown));
        return { ...d, id, profileId: uidNow, start: r.start };
    }
    function clearPick(r) {                                           // un-pick a game
        const id = pickId(r), old = picks().find(p => p.id === id);
        if (!old || old.eventId !== r.eventId) return;
        if (Date.parse(old.start) <= Date.now()) throw new Error("That game has already kicked off, so the pick is locked.");
        run([["poolPicks", id, DEL]], () => F.deleteDoc(ref("poolPicks", id)));
    }

    // admin: clear pool picks. mode "survivor" or "pickem" (or "both"), optionally for one season only
    function clearPoolPicks(mode, season) {
        const ids = picks().filter(p => (mode === "both" || p.mode === mode) && (season == null || p.season === season)).map(p => p.id);
        return deleteMany("poolPicks", ids).then(() => ids.length);
    }

    /* ---------- Tournament brackets (March Madness, World Cup...) ----------
       The superadmin builds each tournament once in the top-level tournaments collection. A group's admins "pull" a published one
       (groups/{g}/pulls/{t}); everyone then picks in groups/{g}/pulls/{t}/entries/{uid}: { authorUid, picks, tiebreak, updatedAt }.
       Teams, lock time and official results always come from the one shared tournament doc. Members see only their own entry until the lock. */
    let tMap = new Map(), bracketTimer = 0, tLoaded = false;
    /* Sportsbook partners (set by the superadmin): shown only while the master switch is on and the partner is active with an https link. */
    let offerDocs = [], offersOn = true, offersLoaded = false;
    const offers = () => (offersOn ? offerDocs.filter(o => o.active && /^https:\/\//.test(o.url || "")).sort((a, b) => (a.order || 0) - (b.order || 0) || String(a.name).localeCompare(b.name)) : []);
    const entryMaps = new Map(), entryUnsubs = new Map(), entryModes = new Map();
    const tdoc = (id, d) => d ? { id, kind: d.kind, name: d.name, year: d.year, regions: d.regions || [], lock: ms(d.lock), results: d.results || {}, finalScore: d.finalScore ?? null } : null;
    const tournaments = () => [...tMap].map(([id, d]) => tdoc(id, d)).sort((a, b) => (b.year || 0) - (a.year || 0) || String(a.name).localeCompare(b.name));
    const tournament = id => tdoc(id, tMap.get(id));
    const pulledIds = () => [...view("pulls").keys()];
    const pulledTournaments = () => pulledIds().map(tournament).filter(Boolean).sort((a, b) => (b.year || 0) - (a.year || 0) || String(a.name).localeCompare(b.name));
    const availableTournaments = () => { const have = new Set(pulledIds()); return tournaments().filter(t => !have.has(t.id)); };
    const bracketLocked = id => { const t = tournament(id); return !!t && Date.now() >= t.lock; };
    // the Bracket page exists only when the group has one, or an admin has a published one to add
    const bracketEnabled = () => pulledIds().length > 0 || (isAdmin() && availableTournaments().length > 0);
    const bracketsLoaded = () => tLoaded;
    const entriesPath = id => ["groups", gid, "pulls", id, "entries"];
    function watchBrackets() {
        if (!ready.done || !F) return;
        const want = new Set(pulledIds().filter(id => tMap.has(id)));
        entryUnsubs.forEach((u, id) => { if (!want.has(id)) { u(); entryUnsubs.delete(id); entryModes.delete(id); entryMaps.delete(id); } });
        clearTimeout(bracketTimer);
        let next = Infinity;
        want.forEach(id => {
            const t = tournament(id), mode = (isAdmin() || bracketLocked(id)) ? "all" : "mine";
            if (mode === "mine" && t.lock - Date.now() < 2e9) next = Math.min(next, t.lock);    // others' entries open at the lock
            if (entryModes.get(id) === mode) return;
            entryModes.set(id, mode);
            if (entryUnsubs.has(id)) entryUnsubs.get(id)();
            const c = F.collection(F.db, ...entriesPath(id));
            const q = mode === "all" ? c : F.query(c, F.where("authorUid", "==", uidNow));
            entryUnsubs.set(id, F.onSnapshot(q, s => { entryMaps.set(id, new Map(s.docs.map(d => [d.id, d.data()]))); changed(); }, e => console.error("entries", id, e)));
        });
        if (next < Infinity) bracketTimer = setTimeout(watchBrackets, Math.max(1000, next - Date.now() + 1500));
        changed();
    }
    const bracketEntries = id => [...(entryMaps.get(id) || [])].map(([u, d]) => ({ id: u, profileId: d.authorUid, picks: d.picks || {}, tiebreak: d.tiebreak ?? null, updatedAt: ms(d.updatedAt) || 0 }));
    function saveBracketEntry(id, picks, tiebreak) {
        const t = tournament(id);
        if (!t) throw new Error("That bracket isn't available.");
        if (Date.now() >= t.lock) throw new Error("The bracket is locked.");
        const d = clean({ authorUid: uidNow, picks, tiebreak: tiebreak == null ? null : tiebreak, updatedAt: Date.now() });
        const m = entryMaps.get(id) || new Map(); m.set(uidNow, d); entryMaps.set(id, m); changed();
        return F.setDoc(F.doc(F.db, ...entriesPath(id), uidNow), d);
    }
    function deleteBracketEntry(id, u) { const m = entryMaps.get(id); if (m) { m.delete(u); changed(); } return F.deleteDoc(F.doc(F.db, ...entriesPath(id), u)); }
    function pullTournament(id) {                                       // admins: add a published tournament to this group
        if (!isAdmin()) throw new Error("Only admins can add a bracket.");
        const d = { pulledAt: Date.now(), pulledBy: uidNow };
        run([["pulls", id, d]], () => F.setDoc(ref("pulls", id), d));
    }
    function unpullTournament(id) { if (!isAdmin()) return; run([["pulls", id, DEL]], () => F.deleteDoc(ref("pulls", id))); }

    /* ---------- Fantasy leagues (Sleeper) ----------
       settings/fantasy = { leagues: [{ id, name }] }. The leagues live in Sleeper; we only keep their IDs. */
    const fantasyLeagues = () => (build().settings.fantasy?.leagues || []).filter(l => l && l.id).map(l => ({ id: String(l.id), name: String(l.name || "Fantasy league") }));
    const fantasyEnabled = () => build().settings.fantasy?.enabled === true;       // off until an owner or admin turns it on
    function saveFantasyLeagues(list) {
        if (!isAdmin()) throw new Error("Only admins can change the fantasy leagues.");
        const d = { enabled: fantasyEnabled(), leagues: list.map(l => ({ id: String(l.id), name: String(l.name).slice(0, 60) })) };
        run([["settings", "fantasy", d]], () => F.setDoc(ref("settings", "fantasy"), d));
    }

    /* ---------- Flags ---------- generic shared records, one per flag game / player */
    const recs = mode => build().flags.filter(p => p.mode === mode);
    function putRec(r) {
        const id = r.id || uid(), d = clean({ createdAt: Date.now(), ...r, id: undefined, authorUid: r.authorUid || uidNow });
        run([["flags", id, d]], () => F.setDoc(ref("flags", id), d));
        return { ...d, id };
    }

    function deleteRec(id) { run([["flags", id, DEL]], () => F.deleteDoc(ref("flags", id))); }                 // admin
    // admin: empty a flag game for a do-over. Zero the count and winner, and stop ESPN from filling the count back in.
    function resetFlagGame(id) {
        const g = recs("flaggame").find(x => x.id === id); if (!g) return;
        const { id: _i, ...rest } = g;
        putRec({ ...rest, id, flags: 0, winner: null, autoSync: false });
    }
    const deleteFlagPlayers = gameId => deleteMany("flags", recs("flagplayer").filter(p => p.gameId === gameId).map(p => p.id));   // admin

    /* ---------- Squares boards ----------
       board = { id, name, price, league, gameId, away, home, start, intervals, numbers: null | { away: [..], home: [..] }, manual, drawAt }
       claim: one doc per square, id "<boardId>_<n>", so a square can only be taken once. n = row * 10 + col. */
    const squareBoards = () => build().boards.slice().sort((a, b) => b.createdAt - a.createdAt);
    const squareBoard = id => build().boards.find(b => b.id === id);
    const squareClaims = bid => { const m = {}; build().claims.forEach(c => { if (c.boardId === bid) m[c.n] = c.profileId; }); return m; };
    function saveSquareBoard(b) {                                      // admin: create or change a board
        const id = b.id || "sqb:" + uid();
        const d = clean({ createdAt: Date.now(), ...b, id: undefined, mode: undefined });
        run([["squares", id, d]], () => F.setDoc(ref("squares", id), d));
        return { ...d, id };
    }
    // a board locks when its numbers are drawn, or once its auto-draw time (a day before the game) has come
    const sqLocked = b => !!b.numbers || (!!b.drawAt && Date.now() >= b.drawAt);
    const shuffle10 = () => { const a = [...Array(10).keys()]; for (let i = 9; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
    // Admins' browsers draw the numbers for boards whose draw time has passed (members cannot write a board).
    async function autoDrawSquares() {
        if (!isAdmin()) return;
        squareBoards().filter(b => !b.numbers && b.drawAt && Date.now() >= b.drawAt)
            .forEach(b => saveSquareBoard({ ...b, numbers: { away: shuffle10(), home: shuffle10() } }));
    }
    function claimSquare(bid, n) {
        const b = squareBoard(bid);
        if (!b) throw new Error("That board is gone.");
        if (sqLocked(b)) throw new Error("The numbers are drawn, so the squares are locked.");
        if (squareClaims(bid)[n] != null) throw new Error("Somebody already took that square.");
        const id = `${bid}_${n}`, d = { boardId: bid, n, authorUid: uidNow, createdAt: Date.now() };
        run([["squareClaims", id, d]], () => F.setDoc(ref("squareClaims", id), d));
    }
    function releaseSquare(bid, n) {
        const b = squareBoard(bid);
        if (b && sqLocked(b)) throw new Error("The numbers are drawn, so the squares are locked.");
        const id = `${bid}_${n}`;
        if (squareClaims(bid)[n] !== uidNow && !isAdmin()) return;
        run([["squareClaims", id, DEL]], () => F.deleteDoc(ref("squareClaims", id)));
    }
    // admin: take every claimed square off a board and reopen it (numbers cleared, so people can pick again)
    function clearSquareClaims(bid) {
        const b = squareBoard(bid); if (!b) return;
        deleteMany("squareClaims", build().claims.filter(c => c.boardId === bid).map(c => c.id));
        saveSquareBoard({ ...b, numbers: null, drawAt: null, manual: {} });
    }
    function deleteSquareBoard(bid) {                                  // admin
        const mine = build().claims.filter(c => c.boardId === bid);
        run([["squares", bid, DEL], ...mine.map(c => ["squareClaims", c.id, DEL])], async () => {
            const w = F.writeBatch(F.db);
            mine.forEach(c => w.delete(ref("squareClaims", c.id)));
            w.delete(ref("squares", bid));
            await w.commit();
        });
    }

    /* ---------- Global leaderboard ---------- */
    // The group owner turns sharing on or off. Turning it off also takes this person's shared bets down;
    // each person's own shared copies are removed by their browser the next time they open the site.
    function shareBet(id, on) {
        const b = build().bets.find(x => x.id === id);
        if (!b || b.authorUid !== uidNow) return;
        if (on && !gdoc?.allowGlobal) throw new Error("This group hasn't turned on global sharing.");
        if (on) { const d = sharedCopy(id, { createdAt: b.createdAt, type: b.type, odds: b.odds, status: betStatus(b), units: unitsOf(b) });
            sharedMine.set(id, d); return F.setDoc(F.doc(F.db, "sharedBets", id), d); }
        sharedMine.delete(id); return F.deleteDoc(F.doc(F.db, "sharedBets", id));
    }
    const isShared = id => sharedMine.has(id);
    // keep our shared copies true to the real bets, and drop them if sharing was turned off or the bet is gone
    async function reconcileShared() {
        const list = build().bets;
        for (const [id, s] of [...sharedMine]) {
            const b = list.find(x => x.id === id);
            try {
                if (!b || b.deleted || !gdoc?.allowGlobal) { sharedMine.delete(id); await F.deleteDoc(F.doc(F.db, "sharedBets", id)); continue; }
                const st = betStatus(b), un = unitsOf(b);
                if (s.status !== st || s.units !== un || s.odds !== b.odds) {
                    await F.updateDoc(F.doc(F.db, "sharedBets", id), { status: st, units: un, odds: b.odds });
                    sharedMine.set(id, { ...s, status: st, units: un, odds: b.odds });
                }
            } catch (e) { console.warn("shared sync", id, e.code || e); }
        }
    }

    /* ---------- Feedback ---------- */
    const fbCol = () => F.collection(F.db, "groups", gid, "feedback");
    async function sendFeedback({ name, category, text }) {
        await F.addDoc(fbCol(), clean({ authorUid: uidNow, name: name || "", category, text, status: "New", createdAt: Date.now() }));
    }
    async function feedbackList() {
        const snap = await F.getDocs(F.query(fbCol()));
        return snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => ms(b.createdAt) - ms(a.createdAt));
    }
    const setFeedbackStatus = (id, status) => F.updateDoc(F.doc(F.db, "groups", gid, "feedback", id), { status });

    /* ---------- Odds service (still the Apps Script; its admin calls ask for the old PIN) ---------- */
    async function adminPost(body) {
        if (typeof SHEET_URL === "undefined" || !SHEET_URL) throw new Error("no_sheet");
        const pin = prompt("Odds service PIN:");
        if (!pin) throw new Error("forbidden");
        const res = await fetch(SHEET_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: JSON.stringify({ secret: SHEET_SECRET, pin, ...body }) });
        const j = await res.json();
        if (j.error) throw new Error(j.error);
        return j;
    }

    /* ---------- Backup (a readable copy of the group's data) ---------- */
    const exportData = () => JSON.stringify({
        exportedAt: new Date().toISOString(), group: group(), members: build().members, bets: build().bets, comments: build().comments,
        poolPicks: build().picks, flags: build().flags, squares: build().boards, squareClaims: build().claims, settings: build().settings
    }, null, 2);

    const signOut = async () => { await F.signOut(F.auth); location.replace("index.html"); };

    /* ---------- start up ---------- */
    let resolveReady;
    const ready = new Promise(res => { resolveReady = res; });
    ready.done = false;

    async function start() {
        const params = new URLSearchParams(location.search);
        gid = params.get("g") || localStorage.getItem("bwmb.group");
        if (!gid) return goHome("Open a group first.");
        const [app, fa, fs, fb] = await Promise.all([import(SDK + "firebase-app.js"), import(SDK + "firebase-auth.js"), import(SDK + "firebase-firestore.js"), import("./fb.js")]);
        F = { ...fs, signOut: fa.signOut, onAuthStateChanged: fa.onAuthStateChanged, auth: fb.auth, db: fb.db };

        const user = await new Promise(r => { const off = F.onAuthStateChanged(F.auth, u => { off(); r(u); }); });
        if (!user) return goHome("Please sign in.");
        uidNow = user.uid;

        const mem = await F.getDoc(F.doc(F.db, "groups", gid, "members", uidNow)).catch(() => null);
        if (!mem || !mem.exists()) {
            const su = await F.getDoc(F.doc(F.db, "users", uidNow)).catch(() => null);        // a suspended account is locked out by the rules
            return goHome(su?.exists() && su.data().suspended === true ? "Your account is suspended. Contact the site admin." : "You're not a member of that group.");
        }
        role = mem.data().role;
        localStorage.setItem("bwmb.group", gid);

        const u = await F.getDoc(F.doc(F.db, "users", uidNow)).catch(() => null);
        userDoc = u && u.exists() ? u.data() : null;

        // the groups you belong to (for the group switcher in the menu)
        F.onSnapshot(F.collection(F.db, "users", uidNow, "memberships"), snap => {
            myGroupList = snap.docs.map(d => ({ id: d.id, name: d.data().groupName || d.id, role: d.data().role }))
                .sort((a, b) => String(a.name).localeCompare(String(b.name)));
            changed();
        }, () => {});

        const want = new Set(["group", ...COLL]);
        const got = () => { if (want.size === 0 && !ready.done) { ready.done = true; resolveReady(); setStatus("synced"); } };
        const fail = (c, e) => { console.error("listen", c, e); lastError = c + ": " + (e?.code || e?.message || "error"); if (e?.code === "permission-denied" && c === "group") return goHome("That group isn't available."); setStatus("error"); };

        F.onSnapshot(F.doc(F.db, "groups", gid), s => {
            gdoc = s.data();
            if (!gdoc || gdoc.status !== "active") return goHome("That group isn't available.");
            want.delete("group"); got(); changed();
        }, e => fail("group", e));

        F.onSnapshot(F.query(F.collection(F.db, "tournaments"), F.where("published", "==", true)),
            s => { tMap = new Map(s.docs.map(d => [d.id, d.data()])); tLoaded = true; changed(); watchBrackets(); }, e => { console.error("tournaments", e); tLoaded = true; changed(); });

        F.onSnapshot(F.collection(F.db, "offers"), s => { offerDocs = s.docs.map(d => ({ id: d.id, ...d.data() })); offersLoaded = true; changed(); }, e => { console.error("offers", e); offersLoaded = true; changed(); });
        F.onSnapshot(F.doc(F.db, "siteConfig", "offers"), s => { offersOn = !s.exists() || s.data().on !== false; changed(); }, e => console.error("siteConfig", e));

        COLL.forEach(c => F.onSnapshot(col(c), s => {
            raw[c] = new Map(s.docs.map(d => [d.id, d.data()]));
            // overlay entries the server has now confirmed (same data) are dropped when their write finishes; stale ones fall away there
            want.delete(c); got(); changed();
            if (c === "bets") { loadStakes(); if (ready.done) reconcileShared(); }
            if (c === "members") { const m = raw.members.get(uidNow); if (m) role = m.role; }
            if (c === "pulls" || c === "members") watchBrackets();
        }, e => fail(c, e)));

        // our own shared leaderboard copies
        F.onSnapshot(F.query(F.collection(F.db, "sharedBets"), F.where("authorUid", "==", uidNow), F.where("groupId", "==", gid)), s => {
            sharedMine = new Map(s.docs.map(d => [d.id, d.data()]));
        }, () => {});

        ready.then(watchBrackets);
        setTimeout(() => { if (!ready.done) { ready.done = true; resolveReady(); setStatus("error"); toast("Slow connection: some data may be missing."); } }, 20000);
        window.addEventListener("offline", () => setStatus("error"));
        window.addEventListener("online", () => setStatus("synced"));
    }

    // private stakes we are allowed to read: our own, and everyone's if we are an admin
    function loadStakes() {
        build().bets.forEach(b => {
            if (!b.private || stakes[b.id] != null || stakeAsked.has(b.id)) return;
            if (b.authorUid !== uidNow && !isAdmin()) return;
            stakeAsked.add(b.id);
            F.getDoc(F.doc(F.db, "groups", gid, "bets", b.id, "private", "stake")).then(s => {
                if (s.exists()) { stakes[b.id] = s.data().amount; changed(); }
            }).catch(() => stakeAsked.delete(b.id));
        });
    }

    start().catch(e => { console.error("store start", e); toast("Couldn't start. Check your connection and reload."); });

    return {
        ready, sync: { enabled: true, status: () => syncStatus, lastError: () => lastError, pending: () => pendingN, onStatus: f => statusListeners.push(f), pull: async () => {} },
        COLORS, esc, uid, me, group, myGroups: () => myGroupList.slice(), SPORTS, sports, view: viewSport, setView, allowsLeague, betSports, isAdmin, isOwner, canGrade, signOut,
        profiles, profile, updateProfile, setSymbol,
        comments, allComments, addComment, removeComment, posts, addPost, removePost,
        picks, setPick, clearPick, clearPoolPicks, poolHidden, setPoolHidden, recs, putRec, deleteRec, resetFlagGame, deleteFlagPlayers,
        offers, fantasyLeagues, fantasyEnabled, saveFantasyLeagues, tournaments, tournament, pulledTournaments, availableTournaments, bracketLocked, bracketEnabled, bracketsLoaded, bracketEntries, saveBracketEntry, deleteBracketEntry, pullTournament, unpullTournament,
        squareBoards, squareBoard, squareClaims, autoDrawSquares, sqLocked, saveSquareBoard, claimSquare, releaseSquare, deleteSquareBoard, clearSquareClaims,
        bets, removedBets, addBet, setLegStatus, voidLeg, setPayout, recentHits, recentLosses, removeBet, restoreBet, deleteBet,
        betStatus, betProfit, multiplier, exposure, fmtOdds, money, unitsOf,
        shareBet, isShared, sendFeedback, feedbackList, setFeedbackStatus,
        adminPost, exportData,
        reload() {}
    };
})();
