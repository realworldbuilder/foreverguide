// Forever Guide setup page: Windows or Mac, the Done ticks (kept in this browser), Copy buttons.
// Loaded in <head> without defer: the first part runs before the page paints, so the right system's steps
// show from the start. Everything else waits for the page. With JavaScript off the page shows both systems.
(function () {
  var root = document.documentElement;
  var KEY_DONE = "fg.start.done:" + location.pathname;   // the one-line page and the by-hand page tick apart
  var KEY_OS = "fg.start.os";

  function get(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function set(k, v) { try { window.localStorage.setItem(k, v); } catch (e) { /* private window: not kept */ } }
  function del(k) { try { window.localStorage.removeItem(k); } catch (e) { /* nothing to clear */ } }

  function detectOs() {
    var p = "";
    try { p = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || ""; } catch (e) { p = ""; }
    var ua = navigator.userAgent || "";
    if (/iPhone|iPad|iPod|Android/i.test(ua)) return "win";       // a phone: most players are on Windows
    if (/mac/i.test(p) || /Macintosh|Mac OS X/.test(ua)) return "mac";
    return "win";
  }

  var os = get(KEY_OS);
  if (os !== "win" && os !== "mac") os = detectOs();
  root.classList.add("js");
  root.setAttribute("data-os", os);

  function readDone() {
    try {
      var a = JSON.parse(get(KEY_DONE) || "[]");
      var max = document.querySelectorAll(".step[data-step]").length || 4;
      return Array.isArray(a) ? a.filter(function (n) { return n >= 1 && n <= max; }) : [];
    } catch (e) { return []; }
  }

  function ready() {
    var steps = Array.prototype.slice.call(document.querySelectorAll(".step[data-step]"));
    var ticks = Array.prototype.slice.call(document.querySelectorAll("[data-tick]"));
    var count = document.getElementById("done-count");
    var done = readDone();

    function render() {
      var next = null;
      steps.forEach(function (s) {
        var n = Number(s.getAttribute("data-step"));
        var on = done.indexOf(n) !== -1;
        s.classList.toggle("done", on);
        s.classList.remove("next");
        if (!on && next === null) next = s;
      });
      if (next && done.length) next.classList.add("next");
      ticks.forEach(function (t) {
        var n = Number(t.getAttribute("data-tick"));
        t.setAttribute("aria-pressed", done.indexOf(n) !== -1 ? "true" : "false");
      });
      if (count) count.textContent = String(done.length);
    }

    ticks.forEach(function (t) {
      t.addEventListener("click", function () {
        var n = Number(t.getAttribute("data-tick"));
        var i = done.indexOf(n);
        if (i === -1) done.push(n); else done.splice(i, 1);
        done.sort();
        set(KEY_DONE, JSON.stringify(done));
        render();
      });
    });

    var over = document.getElementById("start-over");
    var overNote = document.getElementById("restart-note");
    if (over) {
      over.addEventListener("click", function () {
        done = [];
        del(KEY_DONE);
        render();
        if (overNote) overNote.textContent = "Cleared. Back to step 1.";
        var first = document.getElementById("step-1");
        if (first) first.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }

    // Windows or Mac
    var osButtons = Array.prototype.slice.call(document.querySelectorAll("[data-os-pick]"));
    function showOs(next, remember) {
      os = next;
      root.setAttribute("data-os", os);
      osButtons.forEach(function (b) { b.setAttribute("aria-pressed", b.getAttribute("data-os-pick") === os ? "true" : "false"); });
      if (remember) set(KEY_OS, os);
    }
    osButtons.forEach(function (b) {
      b.addEventListener("click", function () { showOs(b.getAttribute("data-os-pick"), true); });
    });
    showOs(os, false);
    // "Get the Mac app in step 1" switches to the Mac steps first, so the app block is there to land on.
    document.querySelectorAll("[data-show-os]").forEach(function (a) {
      a.addEventListener("click", function () { showOs(a.getAttribute("data-show-os"), true); });
    });

    // Copy buttons
    function fallbackCopy(text) {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.top = "-1000px";
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
      document.body.removeChild(ta);
      return ok;
    }
    document.querySelectorAll("[data-copy]").forEach(function (b) {
      var label = b.querySelector(".copy-label");
      var timer = null;
      function flash(text, cls) {
        if (label) label.textContent = text;
        b.classList.remove("copied", "failed");
        b.classList.add(cls);
        clearTimeout(timer);
        timer = setTimeout(function () {
          if (label) label.textContent = "Copy";
          b.classList.remove("copied", "failed");
        }, 2400);
      }
      b.setAttribute("aria-live", "polite");
      b.addEventListener("click", function () {
        var src = document.getElementById(b.getAttribute("data-copy"));
        var text = src ? src.textContent.trim() : "";
        var good = function () { flash("Copied", "copied"); };
        var bad = function () {
          if (fallbackCopy(text)) { good(); return; }
          flash("Select it and copy", "failed");
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(good, bad);
        } else {
          bad();
        }
      });
    });

    render();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ready);
  else ready();
})();
