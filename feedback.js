/* Feedback page: ideas are saved with the group (Firestore). Everyone in the group can read them; admins set the status. */
const $ = id => document.getElementById(id);
const { esc } = Store;

const DRAFT_KEY = "bwmb.feedbackDraft";
const ERRORS = {
    too_short: "Please write a little more (at least 3 characters).",
    rate_limited: "Lots of ideas came in just now. Please try again in a few minutes.",
    unauthorized: "The site isn't set up correctly (bad sheet password)."
};
const enabled = true;

/* ---------- Form ---------- */
function fillNames() {
    const names = [Store.me().name];                  // you can post as yourself or anonymously
    const last = (() => { try { return localStorage.getItem("bwmb.feedbackName"); } catch { return null; } })();
    $("fb-name").innerHTML = `<option value="">Anonymous</option>` + names.map(n => `<option>${esc(n)}</option>`).join("");
    if (last && names.includes(last)) $("fb-name").value = last;
}
const count = () => { $("fb-count").textContent = `${$("fb-text").value.length} / 1000`; };

try { $("fb-text").value = localStorage.getItem(DRAFT_KEY) || ""; } catch {}
$("fb-text").oninput = () => { count(); try { localStorage.setItem(DRAFT_KEY, $("fb-text").value); } catch {} };

$("fb-form").onsubmit = async e => {
    e.preventDefault();
    const text = $("fb-text").value.trim(), msg = $("fb-msg"), btn = $("fb-send");
    msg.textContent = ""; msg.classList.add("form-error"); msg.classList.remove("ok");
    if (!enabled) return void (msg.textContent = "Feedback needs the shared sheet, which isn't connected.");
    if (text.length < 3) return void (msg.textContent = ERRORS.too_short);
    btn.disabled = true; btn.textContent = "Sending…";
    try {
        await Store.sendFeedback({ name: $("fb-name").value, category: $("fb-cat").value, text });
        try { localStorage.setItem("bwmb.feedbackName", $("fb-name").value); localStorage.removeItem(DRAFT_KEY); } catch {}
        $("fb-text").value = ""; count();
        msg.classList.remove("form-error"); msg.classList.add("ok");
        msg.textContent = "Thanks! Your idea was saved.";
        load();
    } catch (err) {
        // your text stays in the box (and is kept as a draft) so nothing is lost
        msg.textContent = ERRORS[err.message] || "Couldn't send right now. Your idea is still here, so please try again.";
    }
    btn.disabled = false; btn.textContent = "Send idea";
};

/* ---------- List ---------- */
const STATUS_CLASS = { new: "new", planned: "planned", "in progress": "doing", done: "done", "won't do": "no", "wont do": "no" };

async function load() {
    if (!enabled) { $("fb-list").innerHTML = `<div class="empty">Feedback isn't connected.</div>`; return; }
    try {
        const items = (await Store.feedbackList()).map(i => ({ ...i, at: i.createdAt?.toMillis ? i.createdAt.toMillis() : i.createdAt }));
        $("fb-total").textContent = items.length ? `${items.length} idea${items.length > 1 ? "s" : ""}` : "";
        $("fb-list").innerHTML = items.length ? items.map(i => `
            <article class="fb-item">
                <header>
                    <span class="badge pre">${esc(i.category)}</span>
                    ${Store.isAdmin() ? `<select class="fb-set" data-id="${esc(i.id)}" aria-label="Status">${["New", "Planned", "In progress", "Done", "Won't do"].map(o => `<option ${o.toLowerCase() === String(i.status || "new").toLowerCase() ? "selected" : ""}>${esc(o)}</option>`).join("")}</select>` : `<span class="fb-status ${STATUS_CLASS[String(i.status).toLowerCase()] || "new"}">${esc(i.status || "New")}</span>`}
                </header>
                <p>${esc(i.text)}</p>
                <footer class="muted">${esc(i.name)} · ${new Date(i.at).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" })}</footer>
            </article>`).join("")
            : `<div class="empty">No ideas yet. Be the first!</div>`;
    } catch (err) {
        console.error(err);
        $("fb-list").innerHTML = `<div class="empty error">Couldn't load the ideas right now.</div>`;
    }
}

window.addEventListener("storage", fillNames);
fillNames(); count(); load();

$("fb-list").onchange = async e => { const id = e.target.dataset.id; if (!id) return; try { await Store.setFeedbackStatus(id, e.target.value); } catch { load(); } };
