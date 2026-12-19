/* Add-your-email page: saves to a private "Emails" tab of the Google Sheet (through the Apps Script). Emails are never sent back to the site. */
const $ = id => document.getElementById(id);
const { esc } = Store;
const enabled = typeof SHEET_URL !== "undefined" && !!SHEET_URL;
const ERRORS = {
    bad_email: "That doesn't look like a valid email address.",
    no_profile: "Pick your name from the list.",
    rate_limited: "Lots of people are saving at once. Please try again in a few minutes.",
    unauthorized: "The site isn't set up correctly (bad sheet password)."
};

function fillNames() {
    const sel = $("em-name"), keep = sel.value;
    const last = (() => { try { return localStorage.getItem("bwmb.emailName"); } catch { return null; } })();
    sel.innerHTML = `<option value="">Choose your name</option>` +
        Store.profiles().slice().sort((a, b) => a.name.localeCompare(b.name)).map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("");
    const want = keep || last;
    if (want && Store.profile(want)) sel.value = want;
}
fillNames();
window.addEventListener("storage", fillNames);          // profiles arrive after the first sync

$("em-form").onsubmit = async e => {
    e.preventDefault();
    const msg = $("em-msg"), btn = $("em-send");
    msg.textContent = ""; msg.classList.add("form-error"); msg.classList.remove("ok");
    const profileId = $("em-name").value, email = $("em-email").value.trim();
    if (!enabled) return void (msg.textContent = "Needs the shared sheet, which isn't connected.");
    if (!profileId) return void (msg.textContent = ERRORS.no_profile);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return void (msg.textContent = ERRORS.bad_email);
    btn.disabled = true; btn.textContent = "Saving…";
    try {
        const res = await fetch(SHEET_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: JSON.stringify({ secret: SHEET_SECRET, action: "saveEmail", profileId, email }) });
        const j = await res.json();
        if (j.error) throw new Error(j.error);
        try { localStorage.setItem("bwmb.emailName", profileId); localStorage.setItem("bwmb.emailDone", "1"); } catch {}
        msg.classList.remove("form-error"); msg.classList.add("ok");
        msg.textContent = j.status === "already_set"
            ? "We already have an email saved for that name. If it's wrong, tell the admin and they'll sort it out."
            : "Thanks! Your email is saved. You'll get a link to set up your login soon.";
        if (j.status !== "already_set") $("em-email").value = "";
    } catch (err) {
        msg.textContent = ERRORS[err.message] || "Couldn't save right now. Please try again.";
    }
    btn.disabled = false; btn.textContent = "Save my email";
};
