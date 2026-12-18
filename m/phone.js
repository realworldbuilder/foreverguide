/* Forever Guide phone page. Reads a /fg phone link (the addon's Phone.lua; shape in the addon's docs/contract.md
   section 6) from the part after "#", keeps it on this phone (localStorage) and shows the path, the quest log,
   a look-up over the guide's facts (data.json, scripts/phone-data) and an OpenXP report card for the Discord.
   Nothing about the character is ever sent anywhere: the "#" part never reaches the site. */
(function () {
  "use strict";

  const CLASSES = ["", "Warrior", "Paladin", "Hunter", "Rogue", "Priest", "Death Knight", "Shaman", "Mage",
    "Warlock", "Monk", "Druid", "Demon Hunter", "Evoker"];
  const STORE = "fg-phone-v1";

  // ---------- the link ----------

  const dec = (s) => { try { return decodeURIComponent(String(s || "").replace(/_/g, " ")); } catch { return String(s || ""); } };
  const b36 = (s) => (s ? parseInt(s, 36) : NaN);
  const xy = (s) => (s && s.length === 2 ? b36(s) / 10 : null);

  function parseStep(s) {
    const tasks = [];
    let map = null, go = null, i = 0;
    while (i < s.length) {
      const c = s[i++];
      if (c === "X") {
        if (s[i] === "=") i++;
        const end = s.indexOf(".", i);
        const text = s.slice(i, end < 0 ? s.length : end);
        i = end < 0 ? s.length : end + 1;
        tasks.push({ k: "X", text: dec(text) });
        continue;
      }
      let j = i;
      while (j < s.length && /[0-9a-z]/.test(s[j])) j++;
      const arg = s.slice(i, j);
      i = j;
      if (c === "M") map = b36(arg);
      else if (c === "G") go = { map, x: xy(arg.slice(0, 2)), y: xy(arg.slice(2, 4)) };
      else if (c === "F") tasks.push({ k: "F", map: b36(arg) });
      else if (c === "T" || c === "A" || c === "C") tasks.push({ k: c, id: b36(arg), map });
    }
    return { map, go, tasks };
  }

  function parse(raw) {
    const f = String(raw || "").replace(/^#/, "").split("~");
    if (f[0] !== "1" || f.length < 10) return null;
    const [xpPct, restPct] = (f[5] || "").split(".").map(Number);
    const [m, x, y] = (f[6] || "").split(".");
    const c = {
      name: dec(f[1]) || "Your character", level: Number(f[2]) || 0, cls: CLASSES[Number(f[3])] || "",
      faction: f[4] === "H" ? "Horde" : "Alliance", xp: xpPct || 0, rested: restPct || 0,
      map: b36(m), x: xy(x), y: xy(y), at: b36(f[7]) || 0,
    };
    // a step's map carries on from the one before it, starting where the character stands
    let map = c.map;
    const steps = [];
    for (const s of (f[8] ? f[8].split("-") : [])) {
      const st = parseStep(s);
      if (st.map == null) st.map = map;
      for (const t of st.tasks) if (t.k !== "F" && t.map == null) t.map = st.map;
      if (st.go && st.go.map == null) st.go.map = st.map;
      map = st.map;
      for (const t of st.tasks) if (t.k === "F") map = t.map;
      steps.push(st);
    }
    const log = [];
    for (const tok of (f[9] ? f[9].split(".") : [])) {
      const mm = /^([0-9a-z]+)(!)?(?::([0-9/,]+))?((?:\*[^*=]*)*)(?:=(.*))?$/.exec(tok);
      if (!mm) continue;
      log.push({
        id: b36(mm[1]), complete: !!mm[2], title: mm[5] ? dec(mm[5]) : null,
        progress: mm[3] ? mm[3].split(",").map((p) => p.split("/").map(Number)) : null,
        names: mm[4] ? mm[4].slice(1).split("*").map(dec) : null,
      });
    }
    return { c, steps, log };
  }

  // ---------- the guide's facts ----------

  let DATA = null;
  const dataReady = fetch("data.json").then((r) => r.json()).then((d) => { DATA = d; return d; }).catch(() => null);
  const Q = (id) => (DATA && DATA.quests[String(id)]) || null;
  const HOW = (id) => (DATA && DATA.how[String(id)]) || null;
  const zoneName = (map) => (DATA && DATA.zones[String(map)] && DATA.zones[String(map)][0]) || "";

  let S = null;            // the parsed link on show
  let logById = new Map();
  const questName = (id) => (logById.get(id) && logById.get(id).title) || (Q(id) && Q(id)[0]) || `Quest ${id}`;

  function greyLevel(L) {
    if (L <= 5) return 0;
    if (L <= 39) return L - 5 - Math.floor(L / 10);
    if (L <= 59) return L - 1 - Math.floor(L / 5);
    return L - 9;
  }
  function ease(q, L) {
    if (!q || !L) return "";
    if (q >= L + 5) return "red";
    if (q >= L + 3) return "orange";
    if (q >= L - 2) return "yellow";
    if (q <= greyLevel(L)) return "grey";
    return "green";
  }
  const fmt = (n) => Number(n).toLocaleString("en-US");
  const pt = (x, y) => (x != null && y != null ? `${x.toFixed(1)}, ${y.toFixed(1)}` : "");

  // ---------- drawing ----------

  const $ = (id) => document.getElementById(id);
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function stepTitle(st) {
    const t = st.tasks[0];
    if (!t) return "Next stop";
    if (t.k === "F") return `On to ${zoneName(t.map) || "the next zone"}`;
    if (t.k === "X") return t.text;
    const q = Q(t.id);
    if (t.k === "T") { const T = st.tasks.find((x) => x.k === "T"); const e = Q(T.id) && Q(T.id)[7]; return (e && e[0]) || `Hand in ${questName(T.id)}`; }
    if (t.k === "A") { const g = q && q[6]; return (g && g[0]) || `Pick up ${questName(t.id)}`; }
    return questName(t.id);
  }

  function sourceText(o) {
    const [kind, , , , src] = o;
    if (!src || !src.length) return "";
    const one = (s) => {
      const [name, pct, sample, lo, hi, elite] = s;
      const lv = lo ? ` lv ${lo}${hi && hi !== lo ? `-${hi}` : ""}${elite ? " elite" : ""}` : "";
      if (kind === "item" && pct != null) return `${name}${lv}: ${Math.round(pct)}%${sample ? ` of ${sample}` : ""}`;
      return `${name}${lv}`;
    };
    return src.slice(0, kind === "item" ? 2 : 1).map(one).join(" · ");
  }

  function objectiveLines(id, li) {
    const out = [];
    const how = HOW(id) || [];
    const prog = (li && li.progress) || [];
    // the game's own objectives when the scan has them; the guide's notes fill in what it knows
    const n = prog.length || how.length;
    const names = (li && li.names) || [];
    for (let i = 0; i < n; i++) {
      const o = how[i];
      const p = prog[i];
      const need = p ? p[1] : o && o[2];
      const have = p ? p[0] : null;
      const name = names[i] || (o ? o[1] : `Objective ${i + 1}`);
      const line = el("div", "obj");
      if (have != null && need != null) line.append(el("span", "n", `${have}/${need} `));
      else if (need > 1) line.append(el("span", "n", `${need} `));
      line.append(document.createTextNode(name));
      const bits = [];
      if (o) { const s = sourceText(o); if (s) bits.push(s); }
      if (o && o[3]) { const z = zoneName(o[3][0]); bits.push(`${z ? z + " " : ""}${pt(o[3][1], o[3][2])}`); }
      if (bits.length) line.append(el("div", "note", bits.join(" · ")));
      out.push(line);
    }
    return out;
  }

  function taskNode(t, title) {
    const li = el("li", "task");
    const verb = { T: "Hand in", A: "Pick up", C: "Do", F: "Travel", X: "Then" }[t.k];
    li.append(el("span", `verb v-${t.k}`, verb));
    if (t.k === "F") { li.append(document.createTextNode(`Fly to ${zoneName(t.map) || "the next zone"}`)); return li; }
    if (t.k === "X") { li.append(document.createTextNode(t.text)); return li; }
    const q = Q(t.id);
    li.append(document.createTextNode(questName(t.id)));
    if (t.k === "T" && q && q[7] && q[7][0] && q[7][0] !== title) li.append(el("span", "note", ` to ${q[7][0]}`));
    if (t.k === "A" && q && q[6] && q[6][0] && q[6][0] !== title) li.append(el("span", "note", ` from ${q[6][0]}`));
    if (t.k === "T" && q && q[3]) li.append(el("span", "note", ` · ${fmt(q[3])} xp`));
    if (t.k === "C") for (const line of objectiveLines(t.id, logById.get(t.id))) li.append(line);
    return li;
  }

  function drawPath() {
    const list = $("steps");
    list.replaceChildren();
    let turn = 0, pick = 0, xp = 0, unknown = 0;
    S.steps.forEach((st, i) => {
      const li = el("li", "step" + (i === 0 ? " first" : ""));
      const head = el("div", "step-head");
      const title = stepTitle(st);
      head.append(el("span", "step-title", title));
      li.append(head);
      const where = [zoneName(st.map), st.go ? pt(st.go.x, st.go.y) : ""].filter(Boolean).join(" · ");
      if (where) li.append(el("p", "where", where));
      const tasks = el("ul", "tasks");
      for (const t of st.tasks) {
        tasks.append(taskNode(t, title));
        if (t.k === "T") { turn++; const q = Q(t.id); if (q && q[3]) xp += q[3]; else unknown++; }
        if (t.k === "A") pick++;
      }
      li.append(tasks);
      list.append(li);
    });
    const bits = [];
    if (turn) bits.push(`${turn} to hand in`);
    if (pick) bits.push(`${pick} to pick up`);
    $("summary").textContent = S.steps.length
      ? `${bits.join(", ") || `${S.steps.length} stops`}${xp ? `, ${unknown ? "at least" : "about"} ${fmt(Math.round(xp / 100) * 100)} xp` : ""}.`
      : "No path in this scan. Open the guide in the game (/fg) so it builds one, then scan again.";
  }

  function questItem(item, L) {
    const li = el("li");
    const q = Q(item.id);
    const row = el("div", "qrow");
    const a = el("a", "qname", questName(item.id));
    a.href = `https://forever.warcraftdb.com/data/quest/${item.id}`;
    a.target = "_blank"; a.rel = "noopener";
    a.style.color = "inherit"; a.style.textDecoration = "none";
    row.append(a);
    if (q && q[1]) row.append(el("span", `lvl e-${ease(q[1], L)}`, `${q[1]}${q[5] ? ` ${q[5]}` : ""}`));
    li.append(row);
    const chips = el("div", "chips");
    if (item.complete) chips.append(el("span", "e-green", `Ready${q && q[7] && q[7][0] ? ` for ${q[7][0]}` : ""}`));
    else if (item.progress) chips.append(el("span", "", item.progress.map((p) => `${p[0]}/${p[1]}`).join(" · ")));
    const z = q && (q[7] || q[6]) && zoneName((q[7] || q[6])[1]);
    if (z) chips.append(el("span", "", z));
    if (q && q[3]) chips.append(el("span", "", `${fmt(q[3])} xp`));
    li.append(chips);
    return li;
  }

  function drawLog() {
    const box = $("log");
    box.replaceChildren();
    const L = S.c.level;
    const onPath = new Set();
    for (const st of S.steps) for (const t of st.tasks) if (t.id) onPath.add(t.id);
    const groups = [
      ["Ready to hand in", S.log.filter((x) => x.complete)],
      ["On your path", S.log.filter((x) => !x.complete && onPath.has(x.id))],
      ["The rest of your log", S.log.filter((x) => !x.complete && !onPath.has(x.id))
        .sort((a, b) => ((Q(a.id) || [])[1] || 0) - ((Q(b.id) || [])[1] || 0))],
    ];
    for (const [title, items] of groups) {
      if (!items.length) continue;
      box.append(el("h3", "group-title", `${title} · ${items.length}`));
      const ul = el("ul", "qlist");
      for (const it of items) ul.append(questItem(it, L));
      box.append(ul);
    }
    if (!S.log.length) box.append(el("p", "muted", "Your quest log was empty in this scan."));
  }

  // ---------- look up ----------

  let index = null;
  function buildIndex() {
    index = [];
    for (const [id, q] of Object.entries(DATA.quests)) {
      const words = [q[0]];
      for (const o of DATA.how[id] || []) { words.push(o[1]); for (const s of o[4] || []) words.push(s[0]); }
      index.push([Number(id), words.join(" | ").toLowerCase()]);
    }
  }
  function drawFind() {
    const term = $("q").value.trim().toLowerCase();
    const box = $("results");
    box.replaceChildren();
    if (!DATA) { $("find-note").textContent = "Loading the guide's facts…"; dataReady.then(() => drawFind()); return; }
    if (!index) { buildIndex(); $("find-note").textContent = "Quests, the mobs they send you after and what drops their items. Works offline once loaded."; }
    if (term.length < 2) return;
    const side = S && S.c.faction === "Horde" ? 2 : 1;
    const hits = index.filter(([id, t]) => t.includes(term) && (!Q(id)[4] || Q(id)[4] === side))
      .map(([id, t]) => [id, t.startsWith(term) ? 0 : t.split(" | ")[0].includes(term) ? 1 : 2])
      .sort((a, b) => a[1] - b[1] || (Q(a[0])[1] || 0) - (Q(b[0])[1] || 0)).slice(0, 25);
    if (!hits.length) { box.append(el("p", "muted", "Nothing in the guide's facts by that name.")); return; }
    for (const [id] of hits) box.append(findCard(id));
  }
  function findCard(id) {
    const q = Q(id);
    const card = el("div", "card");
    const row = el("div", "qrow");
    const a = el("a", "qname", q[0]);
    a.href = `https://forever.warcraftdb.com/data/quest/${id}`; a.target = "_blank"; a.rel = "noopener";
    a.style.color = "inherit"; a.style.textDecoration = "none";
    row.append(a);
    if (q[1]) row.append(el("span", `lvl e-${ease(q[1], S ? S.c.level : 0)}`, `Level ${q[1]}${q[5] ? ` ${q[5]}` : ""}`));
    card.append(row);
    const facts = el("div", "chips");
    const where = (p, label) => p && p[0] ? `${label} ${p[0]}${p[1] ? `, ${zoneName(p[1])} ${pt(p[2], p[3])}` : ""}` : "";
    for (const s of [where(q[6], "From"), where(q[7], "To"), q[3] ? `${fmt(q[3])} xp` : "", q[2] ? `Needs level ${q[2]}` : ""]) if (s) facts.append(el("span", "", s));
    card.append(facts);
    const li = logById.get(id);
    for (const line of objectiveLines(id, li)) card.append(line);
    return card;
  }

  // ---------- OpenXP report ----------

  function fillReportQuests() {
    const sel = $("r-quest");
    sel.replaceChildren();
    const none = el("option", "", "Not about one quest"); none.value = ""; sel.append(none);
    const first = S.steps.flatMap((s) => s.tasks).find((t) => t.id);
    for (const it of S.log) {
      const o = el("option", "", questName(it.id)); o.value = String(it.id);
      if (first && first.id === it.id) o.selected = true;
      sel.append(o);
    }
  }
  function reportCard() {
    const text = $("r-text").value.replace(/["|[\]]/g, "'").replace(/\s+/g, " ").trim();
    if (text.length < 12) return { error: "Say a little more: what did the guide get wrong?" };
    const id = Number($("r-quest").value) || 0;
    const c = S.c;
    const lines = ["Forever Guide report", `"${text}"`];
    if (id) lines.push(`On: ${questName(id)}`);
    const z = zoneName(c.map);
    lines.push(`Where: ${z || "somewhere"}${c.x != null ? ` ${pt(c.x, c.y)}` : ""}, level ${c.level}`);
    if (id) {
      const li = logById.get(id);
      const how = HOW(id) || [];
      (li && li.progress || []).forEach((p, i) => {
        const o = how[i];
        const note = o ? sourceText(o) : "";
        lines.push(`- ${p[0]}/${p[1]} ${o ? o[1] : "objective"}${note ? ` (note: ${note})` : ""}`);
      });
    }
    const tag = { t: Math.floor(Date.now() / 1000), q: id || "", m: c.map || "", x: c.x != null ? c.x.toFixed(1) : "",
      y: c.y != null ? c.y.toFixed(1) : "", l: c.level, k: "phone", v: "phone-1" };
    lines.push(`[fg1 ${Object.entries(tag).filter(([, v]) => v !== "").map(([k, v]) => `${k}=${v}`).join(" ")}]`);
    return { card: lines.join("\n") };
  }

  // ---------- the page ----------

  function load() {
    let st;
    try { st = JSON.parse(localStorage.getItem(STORE) || "{}"); } catch { st = {}; }
    st.chars = st.chars || {};
    return st;
  }
  function save(st) { try { localStorage.setItem(STORE, JSON.stringify(st)); } catch { /* private mode: this visit only */ } }

  function ago(t) {
    if (!t) return "";
    const s = Math.max(0, Date.now() / 1000 - t);
    if (s < 90) return "just now";
    if (s < 3600) return `${Math.round(s / 60)} min ago`;
    if (s < 86400 * 2) return `${Math.round(s / 3600)} h ago`;
    return `${Math.round(s / 86400)} days ago`;
  }

  function show(raw) {
    S = parse(raw);
    if (!S) return false;
    logById = new Map(S.log.map((x) => [x.id, x]));
    const c = S.c;
    $("name").textContent = c.name;
    document.title = `${c.name}: Forever Guide`;
    const sub = [`Level ${c.level}${c.cls ? ` ${c.cls}` : ""}`, zoneName(c.map)].filter(Boolean).join(" · ");
    $("sub").textContent = sub;
    $("xp").hidden = false;
    $("xp-fill").style.width = `${Math.min(100, c.xp)}%`;
    $("xp-rest").style.left = `${Math.min(100, c.xp)}%`;
    $("xp-rest").style.width = `${Math.max(0, Math.min(100 - c.xp, c.rested))}%`;
    $("synced").textContent = `${c.xp}% into level ${c.level}${c.rested ? `, ${c.rested}% rested` : ""} · scanned ${ago(c.at)}`;
    $("empty").hidden = true;
    $("tabs").hidden = false;
    drawPath(); drawLog(); fillReportQuests();
    if ($("q").value) drawFind();
    return true;
  }

  function tab(name) {
    for (const b of document.querySelectorAll(".tabs button")) {
      if (b.dataset.tab === name) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
    }
    for (const p of ["path", "log", "find", "report"]) $(`pane-${p}`).hidden = p !== name;
    window.scrollTo(0, 0);
  }

  function switcher(st) {
    const sel = $("switch");
    const names = Object.keys(st.chars);
    sel.hidden = names.length < 2;
    sel.replaceChildren();
    for (const n of names) { const o = el("option", "", n); o.value = n; o.selected = n === st.last; sel.append(o); }
  }

  function start() {
    const st = load();
    const raw = location.hash.slice(1);
    const fresh = raw ? parse(raw) : null;
    if (fresh) {
      st.chars[fresh.c.name] = raw;
      st.last = fresh.c.name;
      save(st);
      // the link's facts now live on this phone; keep them out of the address bar, history and any share
      history.replaceState(null, "", location.pathname + location.search);
    }
    switcher(st);
    const current = st.last && st.chars[st.last];
    if (!current || !show(current)) {
      $("empty").hidden = false;
      $("tabs").hidden = true;
      return;
    }
    const want = new URLSearchParams(location.search).get("tab");
    tab(["path", "log", "find", "report"].includes(want) ? want : "path");
    const look = new URLSearchParams(location.search).get("q");
    if (look) { $("q").value = look; drawFind(); }
    dataReady.then(() => { if (S) show(st.chars[st.last]); });
  }

  if (typeof document !== "undefined") {
    document.addEventListener("DOMContentLoaded", () => {
      for (const b of document.querySelectorAll(".tabs button")) b.addEventListener("click", () => tab(b.dataset.tab));
      $("switch").addEventListener("change", (e) => {
        const st = load(); st.last = e.target.value; save(st); show(st.chars[st.last]);
      });
      let t = 0;
      $("q").addEventListener("input", () => { clearTimeout(t); t = setTimeout(drawFind, 120); });
      $("r-text").addEventListener("input", () => { $("r-error").hidden = true; });
      $("r-copy").addEventListener("click", async () => {
        const r = reportCard();
        if (r.error) { $("r-error").textContent = r.error; $("r-error").hidden = false; return; }
        $("r-card").textContent = r.card;
        try { await navigator.clipboard.writeText(r.card); } catch { /* shown below to copy by hand */ }
        $("r-done").hidden = false;
      });
      window.addEventListener("hashchange", start);
      start();
    });
  }
  if (typeof module !== "undefined") module.exports = { parse, parseStep, greyLevel, ease };
})();
