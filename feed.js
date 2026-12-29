/* Group feed: members' posts and every bet in one timeline, newest first. Each bet carries its own comment thread. */
const $ = id => document.getElementById(id);
const esc = Store.esc, PAGE = 25;
let filter = "all", shown = PAGE;

const ago = t => {
    const s = Math.max(0, (Date.now() - t) / 1000);
    if (s < 60) return "just now";
    if (s < 3600) return Math.floor(s / 60) + "m ago";
    if (s < 86400) return Math.floor(s / 3600) + "h ago";
    if (s < 86400 * 7) return Math.floor(s / 86400) + "d ago";
    return new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" });
};
const person = id => Store.profile(id);

function items() {
    const out = [];
    if (filter !== "bets") Store.posts().forEach(p => out.push({ kind: "post", t: p.createdAt, p }));
    if (filter !== "posts") Store.bets().forEach(b => out.push({ kind: "bet", t: b.createdAt || 0, b }));
    return out.sort((a, b) => b.t - a.t);
}

function render() {
    const box = $("feed-list");
    // keep what is being typed in a bet's comment box across redraws
    const a = document.activeElement, keep = a && a.classList && a.classList.contains("cmt-in") && box.contains(a)
        ? { bet: a.dataset.bet, value: a.value, pos: a.selectionStart } : null;
    const all = items(), list = all.slice(0, shown);
    box.innerHTML = list.length ? list.map(it => {
        if (it.kind === "post") {
            const p = it.p, who = person(p.profileId), mine = p.profileId === Store.uid(), can = mine || Store.isAdmin();
            return `<article class="feed-post">
                <header><span class="who"><i style="background:${esc(who?.color || "#888")}"></i>${esc(who?.name || "Someone")}</span>
                    <time class="muted">${ago(p.createdAt)}</time>
                    ${can ? `<button type="button" class="feed-del" data-del="${p.id}" aria-label="Delete post" title="Delete">&times;</button>` : ""}</header>
                <p>${esc(p.text)}</p></article>`;
        }
        const b = it.b, who = person(b.profileId);
        return `<div class="feed-bet" id="bet-${b.id}">
            <div class="feed-by"><b>${esc(who?.name || "Someone")}</b> placed ${b.type === "parlay" ? "a " + b.legs.length + "-leg parlay" : "a bet"} <time class="muted">${ago(it.t)}</time></div>
            ${UI.betCard(b, { editable: true, canCopy: true })}</div>`;
    }).join("") : `<div class="empty">Nothing here yet. Post something or place a bet.</div>`;
    $("feed-more").hidden = all.length <= shown;
    if (keep) {
        const el = box.querySelector(`.cmt-in[data-bet="${keep.bet}"]`);
        if (el) { el.value = keep.value; el.focus(); try { el.setSelectionRange(keep.pos, keep.pos); } catch (e) {} }
    }
}

$("feed-more").onclick = () => { shown += PAGE; render(); };
document.querySelector(".feed-filter").onclick = e => {
    const b = e.target.closest("button[data-f]"); if (!b) return;
    filter = b.dataset.f; shown = PAGE;
    document.querySelectorAll(".feed-filter button").forEach(x => x.classList.toggle("on", x === b));
    render();
};

// new post
$("post-in").oninput = () => { $("post-count").textContent = $("post-in").value.length + " / 500"; };
function post() {
    const input = $("post-in");
    try { Store.addPost(input.value); input.value = ""; $("post-err").textContent = ""; $("post-count").textContent = "0 / 500"; render(); }
    catch (e) { $("post-err").textContent = e.message; }
}
$("post-btn").onclick = post;
$("post-in").addEventListener("keydown", e => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); post(); } });

// delete a post; comment / react / grade on bets (same controls as Place Bet)
function postComment(btn) {
    const card = btn.closest(".bet-card"), input = card.querySelector(".cmt-in"), err = card.querySelector(".cmt-err");
    const text = btn.dataset.act === "react" ? btn.dataset.emoji : input.value;
    try { Store.addComment({ betId: btn.dataset.bet, text }); input.value = ""; render(); } catch (e) { err.textContent = e.message; }
}
$("feed-list").onclick = e => {
    const d = e.target.closest("[data-del]");
    if (d) { Store.removePost(d.dataset.del); render(); return; }
    const c = e.target.closest("button[data-act=comment], button[data-act=react]");
    if (c) return postComment(c);
    const cp = e.target.closest("button[data-act=copy]");
    if (cp) return UI.copyBet(cp.dataset.bet);
    const g = e.target.closest("button[data-act=leg]");
    if (g) { Store.setLegStatus(g.dataset.bet, g.dataset.leg, g.dataset.status); render(); }
};
$("feed-list").addEventListener("keydown", e => {
    if (e.key !== "Enter" || !e.target.classList.contains("cmt-in")) return;
    e.preventDefault();
    postComment(e.target.closest(".bet-card").querySelector("[data-act=comment]"));
});

window.addEventListener("storage", render);
render();
// open straight to a bet (link from the Scores page)
if (location.hash.startsWith("#bet-")) {
    const el = document.getElementById(location.hash.slice(1));
    if (el) { el.scrollIntoView({ block: "center" }); el.classList.add("feed-hit"); }
}
