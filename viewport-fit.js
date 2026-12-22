/* Keeps the page the width of the screen, in portrait only.
   Some iPads open sites in "desktop" mode: the page is laid out about 1000px wide but the portrait screen shows only ~700px,
   so the right side is cut off. In portrait, when the page is clearly wider than what is visible, tell the browser to lay it out
   at the visible width instead, so the narrow layout applies and everything fits.
   Landscape, desktop browsers and phones are never touched: the viewport setting stays exactly as the page declares it.
   It re-checks whenever the screen is turned or resized, so the layout expands or collapses to the space it has. */
(function () {
    var meta = document.querySelector('meta[name="viewport"]');
    if (!meta) return;
    var original = meta.getAttribute("content");
    var portraitQuery = window.matchMedia ? window.matchMedia("(orientation: portrait)") : null;
    var timers = [];
    function portrait() { return portraitQuery ? portraitQuery.matches : window.innerHeight > window.innerWidth; }
    function measure() {
        if (!portrait()) { meta.setAttribute("content", original); return; }          // landscape: leave the page alone
        var layout = document.documentElement.clientWidth, visible = window.innerWidth;
        if (layout - visible > 40 && visible > 300) meta.setAttribute("content", "width=" + visible + ", initial-scale=1");
    }
    function check() {
        timers.forEach(clearTimeout); timers = [];
        meta.setAttribute("content", original);                          // always start from the page's own setting
        if (!portrait()) return;
        timers.push(setTimeout(measure, 150), setTimeout(measure, 700));  // iOS can report stale sizes right after a turn
    }
    check();
    if (portraitQuery && portraitQuery.addEventListener) portraitQuery.addEventListener("change", check);
    window.addEventListener("orientationchange", function () { setTimeout(check, 200); });
    window.addEventListener("resize", function () { clearTimeout(check.t); check.t = setTimeout(function () { if (!portrait()) meta.setAttribute("content", original); }, 200); });
})();
