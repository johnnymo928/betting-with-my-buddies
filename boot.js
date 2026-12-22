/* Page loader. Waits until the data layer (store.js) has signed you in and loaded your group,
   then runs the page's own scripts in order. List them in data-scripts, comma separated.
   If you are signed out or not in the group, store.js sends you to the home page and nothing else runs. */
(function () {
    const me = document.currentScript;
    const ver = ((me.src.match(/[?]v=([^&]+)/) || [])[1]) || "";
    const list = (me.dataset.scripts || "").split(",").map(s => s.trim()).filter(Boolean);
    const load = src => new Promise((ok, bad) => {
        const s = document.createElement("script");
        s.src = src + (ver ? "?v=" + ver : ""); s.async = false; s.onload = ok; s.onerror = () => bad(new Error("could not load " + src));
        document.body.appendChild(s);
    });
    document.documentElement.classList.add("booting");
    Store.ready.then(async () => {
        for (const src of list) await load(src);
        document.documentElement.classList.remove("booting");
    }).catch(e => console.error("boot", e));
})();
