/* Keeps the page the width of the screen.
   Some iPads open sites in "desktop" mode: the page is laid out about 1000px wide but the portrait screen shows only ~700px,
   so the right side is cut off and the desktop layout is used on a small screen. When the page is wider than what is visible,
   tell the browser to lay it out at the visible width instead, so the phone/tablet layout applies and everything fits.
   Normal desktop browsers are never affected (their layout width equals the window width). */
(function () {
    var meta = document.querySelector('meta[name="viewport"]');
    if (!meta) return;
    var original = meta.getAttribute("content");
    function check() {
        meta.setAttribute("content", original);                       // start from the normal setting each time
        setTimeout(function () {
            var layout = document.documentElement.clientWidth, visible = window.innerWidth;
            if (layout - visible > 40 && visible > 300) meta.setAttribute("content", "width=" + visible + ", initial-scale=1");
        }, 120);
    }
    check();
    window.addEventListener("orientationchange", function () { setTimeout(check, 250); });
})();
