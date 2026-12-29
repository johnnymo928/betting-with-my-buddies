/* Shared bet-card renderer used by the home and bet pages */
const UI = (() => {
    const { esc, profile, betStatus, betProfit, fmtOdds, money, multiplier } = Store;
    const ICON = { won: "✓", lost: "✗", pending: "•", void: "⊘" };

    function betCard(bet, { editable = false, canVoid = false, canCopy = false } = {}) {
        const p = profile(bet.profileId);
        const status = betStatus(bet);
        const wholeVoid = status === "void";
        const hit = bet.legs.filter(l => l.status === "won").length;
        const settledX = typeof bet.payoutX === "number";
        const payout = bet.stake * multiplier(bet.odds);

        // live progress / auto-grade note for structured legs
        const oddsNote = l => {
            const k = l.pick;
            if (!k?.book) return "";
            const when = k.oddsAt && typeof Odds !== "undefined" ? " \u00b7 odds pulled " + Odds.pulledAt(k.oddsAt) : "";
            const label = typeof Odds !== "undefined" ? Odds.bookLabel(k.book) : k.book;
            return `<span class="prog muted">${esc(label)} ${k.price != null ? (k.price > 0 ? "+" : "") + k.price : ""}${esc(when)}</span>`;
        };
        const progress = l => {
            if (!l.pick) return "";
            if (l.status !== "pending") {
                const shown = l.actual != null && ["prop", "total", "teamtotal"].includes(l.pick.kind) ? `Final: ${l.actual}` : "";
                return l.manual === false ? `<span class="prog muted">Auto-graded${shown ? " · " + esc(shown) : ""}</span>` : "";
            }
            const pr = typeof Live !== "undefined" ? Live.progress[l.id] : null;
            // running game clock + score, shown for every structured leg whose game has data
            const clock = !pr ? "" : pr.state === "in"
                ? `<span class="prog gameclock"><b class="live-tag">LIVE</b> ${esc(pr.detail)}${pr.scoreLine ? " · " + esc(pr.scoreLine) : ""}</span>`
                : pr.state === "pre" ? (pr.detail ? `<span class="prog gameclock muted">Kickoff ${esc(pr.detail)}</span>` : "")
                : `<span class="prog gameclock muted">${esc(pr.detail || "Final")}${pr.scoreLine ? " · " + esc(pr.scoreLine) : ""}</span>`;
            if (!pr || pr.state === "pre" || !pr.text)
                return clock || `<span class="prog muted">Waiting for game</span>`;
            return clock + `<span class="prog ${pr.cover === false ? "behind" : pr.cover ? "ahead" : ""}">
                ${esc(pr.text)} 
                ${pr.ratio != null ? `<span class="prog-bar"><i style="width:${Math.round(pr.ratio * 100)}%"></i></span>` : ""}
                ${pr.note ? `<span class="prog warn">${esc(pr.note)}</span>` : ""}
            </span>`;
        };

        // voiding a leg (the sportsbook cancelled it) is admin-only for now: the bet pays on its other legs
        const mayVoid = canVoid && Store.isAdmin() && bet.type === "parlay";
        const liveLegs = bet.legs.filter(l => l.status !== "void").length;
        const legs = bet.legs.map(l => `
            <li class="leg ${l.status}">
                <span class="leg-icon">${ICON[l.status] || "•"}</span>
                <span class="leg-text">${esc(l.text)}${l.status === "void" ? `<span class="prog muted">Voided by the sportsbook. The bet pays on the other legs${Number.isFinite(l.adjOdds) ? " at " + fmtOdds(l.adjOdds) : ""}.</span>` : ""}${oddsNote(l)}${progress(l)}</span>
                ${editable && Store.canGrade(bet) && (l.status !== "void" || Store.isAdmin()) ? `
                <span class="leg-actions" role="group" aria-label="Mark result">
                    <button data-act="leg" data-bet="${bet.id}" data-leg="${l.id}" data-status="won" class="${l.status === "won" ? "on-won" : ""}" title="Hit">✓</button>
                    <button data-act="leg" data-bet="${bet.id}" data-leg="${l.id}" data-status="lost" class="${l.status === "lost" ? "on-lost" : ""}" title="Missed">✗</button>
                    <button data-act="leg" data-bet="${bet.id}" data-leg="${l.id}" data-status="pending" class="${l.status === "pending" ? "on-pending" : ""}" title="${l.status === "void" ? "Undo void" : "Pending"}">↺</button>
                    ${mayVoid && l.status !== "void" && liveLegs > 1 ? `<button data-act="void-open" data-bet="${bet.id}" data-leg="${l.id}" title="Void this leg (admin)">⊘</button>` : ""}
                </span>` : ""}
                ${mayVoid && l.status !== "void" && liveLegs > 1 ? `
                <form class="void-form" data-bet="${bet.id}" data-leg="${l.id}" hidden>
                    <label>New parlay odds after the void <input name="odds" inputmode="numeric" placeholder="+182" autocomplete="off"></label>
                    <div class="row"><button class="btn sm" type="submit">Void leg</button> <button class="btn ghost sm" type="button" data-act="void-cancel">Cancel</button></div>
                    <p class="muted payout-hint">Admins only. Use when the sportsbook voided this leg (game postponed, player didn't play). Enter the parlay's new odds from the slip; leave blank to keep the old odds. If the payout still isn't right, use "paid a different amount" under the bet.</p>
                    <div class="cmt-err" role="alert"></div>
                </form>` : ""}
            </li>`).join("");

        // what the sportsbook really paid (cash out, or a payout changed by a voided leg), set by the author or an admin
        const canPay = editable && Store.canGrade(bet) && bet.stake > 0;
        const paidLine = settledX && bet.stake > 0
            ? `<div class="payout-note">${wholeVoid ? "Bet voided: the stake was refunded." : (bet.cashedOut ? "Cashed out" : "Paid") + " " + money(bet.stake * bet.payoutX) + " instead of the full " + money(bet.stake * (1 + multiplier(bet.odds))) + "."}` +
              (canPay ? ` <button type="button" class="linkish" data-act="payout-edit" data-bet="${bet.id}">Edit</button> <button type="button" class="linkish" data-act="payout-clear" data-bet="${bet.id}">Remove</button>` : "") + `</div>`
            : settledX ? `<div class="payout-note">${wholeVoid ? "Bet voided: the stake was refunded." : bet.cashedOut ? "Cashed out early." : "Paid a different amount."}</div>`
            : canPay ? `<div class="payout-note"><button type="button" class="linkish" data-act="payout-edit" data-bet="${bet.id}">Cash out or void this bet?</button></div>` : "";
        const canPayAny = editable && Store.canGrade(bet);
        const payForm = canPayAny ? `
            <form class="payout-form" data-bet="${bet.id}" hidden>
                <label>What happened <select name="kind"><option value="cash" ${wholeVoid ? "" : "selected"}>Cash out</option><option value="void" ${wholeVoid ? "selected" : ""}>Voided bet (stake refunded)</option></select></label>
                <label class="amt-wrap" ${wholeVoid ? "hidden" : ""}>Money you got back <input name="amt" type="number" step="0.01" min="0" inputmode="decimal" placeholder="45.50" value="${settledX && !wholeVoid && bet.stake > 0 ? (bet.stake * bet.payoutX).toFixed(2) : ""}"></label>
                <div class="row"><button class="btn sm" type="submit">Save</button> <button class="btn ghost sm" type="button" data-act="payout-cancel">Cancel</button></div>
                <p class="muted payout-hint">Cash out: enter the total you got back, stake included. Voided bet: the stake is refunded and it counts as neither a win nor a loss.</p>
                <div class="cmt-err" role="alert"></div>
            </form>` : "";

        const result = wholeVoid ? `<span class="muted">Voided \u00b7 stake refunded</span>`
            : bet.private ? `<span class="status-word ${status}">${status === "pending" ? "Stake hidden" : status === "won" ? "Won" : "Lost"}</span>`
            : status === "won" ?`<b class="pos">+${money(betProfit(bet))}</b>`
            : status === "lost" ? `<b class="neg">${money(betProfit(bet))}</b>`
            : `<span>To win ${money(payout)}</span>`;

        // trash talk: the Place Bet page shows the whole thread with a box to post; Home shows the latest line
        const cs = typeof Store.comments === "function" ? Store.comments(bet.id) : [];
        const line = c => `<div class="cmt"><b style="color:${esc(profile(c.profileId)?.color || "#aaa")}">${esc(profile(c.profileId)?.name || "Someone")}</b> ${esc(c.text)}</div>`;
        const chat = editable ? `
            <div class="thread">
                ${cs.map(line).join("")}
                <div class="cmt-form">
                    ${["\uD83D\uDD25", "\uD83D\uDE02", "\uD83D\uDC80", "\uD83D\uDC4F"].map(e => `<button type="button" class="react" data-act="react" data-bet="${bet.id}" data-emoji="${e}" aria-label="React ${e}">${e}</button>`).join("")}
                    <input class="cmt-in" data-bet="${bet.id}" maxlength="200" placeholder="Say something\u2026" aria-label="Comment">
                    <button type="button" class="btn ghost sm" data-act="comment" data-bet="${bet.id}">Post</button>
                </div>
                <div class="cmt-err" data-err="${bet.id}" role="alert"></div>
            </div>`
            : `<div class="thread home">${cs.length ? line(cs[cs.length - 1]) : ""}<a class="cmt-link" href="feed.html?g=${encodeURIComponent(Store.group().id)}#bet-${bet.id}">\uD83D\uDCAC ${cs.length ? cs.length + (cs.length === 1 ? " comment" : " comments") : "Comment"}</a></div>`;

        return `
        <article class="bet-card ${status}" data-bet="${bet.id}">
            <header>
                <span class="who"><i style="background:${esc(p?.color || "#888")}"></i>${esc(p?.name || "Unknown")}</span>
                <span class="badge ${bet.type}">${bet.type === "parlay" ? bet.legs.length + "-Leg Parlay" : "Single"}</span>
                <span class="status-pill ${status}">${status}</span>
            </header>
            <ul class="legs">${legs}</ul>
            <footer>
                <span>${bet.private ? "🔒 Private" : money(bet.stake)} @ ${fmtOdds(bet.odds)}${bet.origOdds != null && bet.origOdds !== bet.odds ? ` <span class="muted">(was ${fmtOdds(bet.origOdds)} before a voided leg)</span>` : ""}${bet.book ? " · " + esc(typeof Odds !== "undefined" ? Odds.bookLabel(bet.book) : bet.book) : ""}</span>
                ${bet.type === "parlay" && status === "pending" ? `<span>${hit}/${liveLegs} hit${liveLegs < bet.legs.length ? " (" + (bet.legs.length - liveLegs) + " voided)" : ""}</span>` : ""}
                ${result}
            </footer>
            ${canCopy && status === "pending" && bet.authorUid !== Store.me().uid ? `<div class="copy-row"><button type="button" class="btn ghost sm" data-act="copy" data-bet="${bet.id}">Copy this bet</button> <span class="muted">Fills the bet form with these legs. You add your own stake.</span></div>` : ""}
            ${paidLine}${payForm}
            ${chat}
        </article>`;
    }

    // "Copy this bet" from any page other than Place Bet: remember which bet and open the bet form, which fills itself in
    const copyBet = id => {
        try { sessionStorage.setItem("bwmb.copy", id); } catch (e) {}
        location.href = "bet.html?g=" + encodeURIComponent(Store.group().id);
    };
    return { betCard, copyBet };
})();
