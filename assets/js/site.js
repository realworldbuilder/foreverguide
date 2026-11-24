// Forever Guide site: menu, scroll reveals, the word by word tagline, the questions accordion.
// No scroll listeners: everything that reacts to scrolling uses IntersectionObserver.
(function () {
  var root = document.documentElement;
  var still = root.classList.contains("static") ||
    (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  var hasIO = "IntersectionObserver" in window;

  // ---- Menu ----
  var burger = document.querySelector(".burger");
  var menu = document.getElementById("menu");
  function setMenu(open) {
    if (!burger || !menu) return;
    root.classList.toggle("menu-open", open);
    burger.setAttribute("aria-expanded", open ? "true" : "false");
    burger.setAttribute("aria-label", open ? "Close menu" : "Open menu");
    if (open) { menu.removeAttribute("inert"); } else { menu.setAttribute("inert", ""); }
    if (open) {
      var first = menu.querySelector("a");
      if (first) setTimeout(function () { first.focus({ preventScroll: true }); }, 150);
    }
  }
  if (burger && menu) {
    menu.setAttribute("inert", "");
    burger.addEventListener("click", function () {
      setMenu(!root.classList.contains("menu-open"));
    });
    menu.addEventListener("click", function (e) {
      if (e.target.closest("a")) setMenu(false);
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && root.classList.contains("menu-open")) { setMenu(false); burger.focus(); }
    });
    if (window.matchMedia) {
      var wide = window.matchMedia("(min-width: 768px)");
      var onWide = function () { if (wide.matches) setMenu(false); };
      if (wide.addEventListener) wide.addEventListener("change", onWide);
    }
  }

  // ---- Reveal on scroll ----
  var reveals = document.querySelectorAll(".reveal");
  if (still || !hasIO) {
    reveals.forEach(function (el) { el.classList.add("in"); });
  } else {
    var ro = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { en.target.classList.add("in"); ro.unobserve(en.target); }
      });
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.12 });
    reveals.forEach(function (el) { ro.observe(el); });
  }

  // ---- Tagline, word by word ----
  document.querySelectorAll("[data-words]").forEach(function (block) {
    var words = [];
    block.querySelectorAll(".line").forEach(function (line) {
      var parts = line.textContent.trim().split(/\s+/);
      line.textContent = "";
      parts.forEach(function (w, i) {
        var s = document.createElement("span");
        s.className = "word";
        s.textContent = w;
        line.appendChild(s);
        if (i < parts.length - 1) line.appendChild(document.createTextNode(" "));
        words.push(s);
      });
    });
    if (still || !hasIO) { words.forEach(function (w) { w.classList.add("lit"); }); return; }
    words.forEach(function (w, i) { w.dataset.i = i; });
    // A word lights when it rises past a line 40% up from the bottom of the screen, and dims again
    // if you scroll back down past it. Words that cross together light one after another in reading order.
    var wo = new IntersectionObserver(function (entries) {
      var on = [], off = [];
      entries.forEach(function (en) {
        if (en.isIntersecting) on.push(en.target);
        else if (en.boundingClientRect.top > (en.rootBounds ? en.rootBounds.bottom : 0)) off.push(en.target);
      });
      on.sort(function (a, b) { return a.dataset.i - b.dataset.i; });
      on.forEach(function (w, k) { w.style.transitionDelay = (k * 70) + "ms"; w.classList.add("lit"); });
      off.forEach(function (w) { w.style.transitionDelay = "0ms"; w.classList.remove("lit"); });
    }, { rootMargin: "0px 0px -40% 0px", threshold: 0 });
    words.forEach(function (w) { wo.observe(w); });
  });

  // ---- Questions ----
  document.querySelectorAll(".faq-q").forEach(function (btn) {
    var item = btn.closest(".faq-item");
    var panel = document.getElementById(btn.getAttribute("aria-controls"));
    function sync(open) {
      item.classList.toggle("open", open);
      btn.setAttribute("aria-expanded", open ? "true" : "false");
      if (open) panel.removeAttribute("inert"); else panel.setAttribute("inert", "");
    }
    sync(btn.getAttribute("aria-expanded") === "true");
    btn.addEventListener("click", function () { sync(btn.getAttribute("aria-expanded") !== "true"); });
  });

  // ---- Current section in the nav ----
  var navLinks = document.querySelectorAll('.nav-links a[href^="#"]');
  if (hasIO && navLinks.length) {
    var byId = {};
    navLinks.forEach(function (a) { byId[a.getAttribute("href").slice(1)] = a; });
    var so = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        var a = byId[en.target.id];
        if (!a) return;
        if (en.isIntersecting) {
          navLinks.forEach(function (x) { x.removeAttribute("aria-current"); });
          a.setAttribute("aria-current", "location");
        } else if (a.getAttribute("aria-current")) {
          a.removeAttribute("aria-current");
        }
      });
    }, { rootMargin: "-45% 0px -50% 0px", threshold: 0 });
    Object.keys(byId).forEach(function (id) {
      var s = document.getElementById(id);
      if (s) so.observe(s);
    });
  }
})();
