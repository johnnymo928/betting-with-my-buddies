/* Your profile in this group: display name and the symbol that marks your squares. */
const $ = id => document.getElementById(id);
const { esc } = Store;
const SYMBOLS = ["\u{1F525}", "\u{1F410}", "\u{1F451}", "\u{1F4B0}", "\u{1F340}", "\u{1F3AF}", "\u{1F985}", "\u{1F43B}", "\u{1F42F}", "\u2B50", "\u{1F480}", "\u{1F3C8}"];
const me = () => Store.profile(Store.me().uid) || {};
const flash = t => { $("pf-saved").textContent = t; setTimeout(() => { if ($("pf-saved").textContent === t) $("pf-saved").textContent = ""; }, 2500); };

function draw() {
    const p = me(), mine = p.symbol || "";
    $("pf-title").textContent = Store.group().name;
    $("pf-role").textContent = Store.me().role;
    if (document.activeElement !== $("pf-name")) $("pf-name").value = p.name || "";
    if (document.activeElement !== $("pf-sym")) $("pf-sym").value = mine;
    $("pf-picks").innerHTML = SYMBOLS.map(s => `<button type="button" class="sq-pick ${s === mine ? "on" : ""}" data-s="${s}" aria-label="Use ${s}">${s}</button>`).join("") +
        (mine ? `<button type="button" class="sq-pick clr" data-s="" aria-label="Clear symbol">Clear</button>` : "");
    const cell = $("pf-cell");
    cell.style.setProperty("--c", p.color || "#10b981");
    cell.innerHTML = mine ? `<span class="sym">${esc(mine)}</span>` : esc((p.name || "").slice(0, 3));
}
function saveSymbol(v) {
    $("pf-error").textContent = "";
    try { Store.setSymbol(v); flash(v ? "Symbol saved." : "Symbol cleared."); } catch (e) { $("pf-error").textContent = e.message; }
    draw();
}
$("pf-picks").onclick = e => { const b = e.target.closest("button[data-s]"); if (b) saveSymbol(b.dataset.s); };
$("pf-sym").onchange = () => saveSymbol($("pf-sym").value);
$("pf-sym").onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); saveSymbol($("pf-sym").value); } };
$("pf-name-form").onsubmit = e => {
    e.preventDefault(); $("pf-error").textContent = "";
    try { Store.updateProfile(Store.me().uid, { name: $("pf-name").value }); flash("Name saved."); } catch (er) { $("pf-error").textContent = er.message; }
    draw();
};
window.addEventListener("storage", draw);
draw();
