// Forever Guide planning page, local mode: loaded by app.js only when the companion (`fg app`) serves the
// page and has set window.FOREVERGUIDE_LOCAL. It fills #local-panels with the setup (game folder, addon,
// AI, automatic planning) and plans through the companion: keys go to the companion's store, and the AI is
// asked by the companion, never by this page. The public page never loads this file.
//
// Every call carries the per launch token in a header. The token arrives once in the address (#fg=...),
// is kept for this tab only, and is taken out of the address bar at once.
import {
  takeToken, wowView, addonView, savedText, aiView, jobView, lastPlanText, providerName, chatgptView,
  USAGE_URL, CHATGPT_COPY,
} from "./lib.js";

const TOKEN_KEY = "fg.localToken";
const AUTO_SENTENCE = "When you log out or type /reload, a new path is written. Type /reload once more to see it.";

function sessionGet(k) { try { return window.sessionStorage.getItem(k); } catch { return null; } }
function sessionSet(k, v) { try { window.sessionStorage.setItem(k, v); } catch { /* kept in memory only */ } }

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k === "text") e.textContent = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids) if (kid != null) e.append(kid);
  return e;
}

export function mount(ctx) {
  const $ = (id) => document.getElementById(id);
  const panel = $("local-panels");
  if (!panel) return;

  // ---- token ----
  const taken = takeToken(window.location.hash);
  let token = taken.token || sessionGet(TOKEN_KEY);
  if (taken.token) {
    sessionSet(TOKEN_KEY, taken.token);
    window.history.replaceState(null, "", window.location.pathname + window.location.search + taken.hash);
  }

  panel.hidden = false;
  document.body.classList.add("local");
  const h1 = document.querySelector("h1");
  const lead = document.querySelector(".lead");
  if (h1) h1.textContent = "Set up Forever Guide";
  if (lead) lead.textContent = "Find your game, connect an AI once, and new paths appear in the game by themselves.";
  panel.setAttribute("aria-labelledby", "lp-title");
  panel.append(el("h2", { id: "lp-title", text: "Your setup" }));
  if (!token) {
    panel.append(el("p", { class: "hint", text: "Open this page from the Forever Guide window: press Open setup there." }));
    return;
  }

  // In local mode the companion asks the AI, so the browser's own connect and plan steps step aside.
  for (const id of ["s2", "s3"]) { const h = $(id); if (h) h.closest("section").hidden = true; }

  async function api(path, body) {
    let res;
    try {
      res = await fetch(`/api/${path}`, {
        method: body ? "POST" : "GET",
        headers: { "X-ForeverGuide-Token": token, ...(body ? { "Content-Type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        cache: "no-store",
        credentials: "omit",
      });
    } catch {
      throw new Error("Forever Guide is not running. Start it again, then press Open setup.");
    }
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    if (res.status === 403 && data && /token/.test(data.error || "")) {
      throw new Error("This page is from an earlier start. Press Open setup in the Forever Guide window.");
    }
    if (!res.ok || !data || data.ok === false) {
      const err = new Error((data && data.error) || "That did not work. Try again.");
      err.data = data;
      throw err;
    }
    return data;
  }

  // ---- ChatGPT plan pieces (OpenAI's UI guidelines for Sign in with ChatGPT) ----
  function usageLine(id) {
    return el("p", { id, class: "small inuse", hidden: true }, el("span", { text: CHATGPT_COPY.inUse }), " · ",
      el("a", { class: "text-link", href: USAGE_URL, target: "_blank", rel: "noopener", text: "Manage usage" }));
  }
  function limitBox(id) {
    return el("div", { id, class: "notice notice-err", hidden: true, role: "alert" },
      el("p", { class: "eyebrow", text: "ChatGPT" }),
      el("h3", { text: CHATGPT_COPY.limitTitle }),
      el("p", { text: CHATGPT_COPY.limitBody }),
      el("div", { class: "row" },
        el("a", { class: "btn btn-primary btn-sm", href: USAGE_URL, target: "_blank", rel: "noopener", text: "Manage usage" })));
  }

  // ---- layout ----
  const row = (title, ...kids) => el("div", { class: "lrow" }, el("h3", { text: title }), ...kids);
  const line = (id) => el("p", { id, class: "lline" });
  const btn = (id, text, primary, on) => el("button", { id, type: "button", class: `btn ${primary ? "btn-primary" : "btn-ghost"} btn-sm`, text, onclick: on });

  // Game folder
  const wowForm = el("form", { id: "lp-wow-form", class: "keyform", hidden: true, novalidate: true },
    el("label", { for: "lp-wow-dir", text: "Game folder" }),
    el("input", { id: "lp-wow-dir", type: "text", autocomplete: "off", spellcheck: "false", placeholder: "/Applications/World of Warcraft" }),
    el("p", { class: "small muted", text: "The folder that holds _forever_, or _forever_ itself." }),
    el("div", { class: "row" }, el("button", { id: "lp-wow-save", type: "submit", class: "btn btn-primary btn-sm", text: "Use this folder" })));
  wowForm.addEventListener("submit", (e) => { e.preventDefault(); saveWow(); });

  // Connection
  const keyForm = el("form", { id: "lp-key-form", class: "keyform", hidden: true, novalidate: true },
    el("label", { for: "lp-key-provider", text: "Service" }),
    el("select", { id: "lp-key-provider" },
      el("option", { value: "anthropic", text: "Anthropic (Claude)" }),
      el("option", { value: "openai", text: "OpenAI (ChatGPT)" }),
      el("option", { value: "gemini", text: "Google Gemini" }),
      el("option", { value: "openrouter", text: "OpenRouter" })),
    el("label", { for: "lp-key-value", text: "Key" }),
    el("input", { id: "lp-key-value", type: "password", autocomplete: "off", spellcheck: "false" }),
    el("label", { for: "lp-key-model", text: "Model (if you want a particular one)" }),
    el("input", { id: "lp-key-model", type: "text", autocomplete: "off", spellcheck: "false" }),
    el("p", { class: "small muted", text: "Your key is kept by Forever Guide on this computer, and sent only to the service you picked." }),
    el("div", { class: "row" }, el("button", { type: "submit", class: "btn btn-primary btn-sm", text: "Save and connect" })));
  keyForm.addEventListener("submit", (e) => { e.preventDefault(); saveKey(); });

  const modelWrap = el("div", { id: "lp-model-wrap", hidden: true },
    el("label", { for: "lp-model", text: "Model" }),
    el("select", { id: "lp-model", onchange: () => saveModel() }));

  const autoBox = el("input", { id: "lp-auto", type: "checkbox", class: "switch", onchange: () => setAuto() });

  panel.append(
    row("Game", line("lp-wow"), el("p", { id: "lp-wow-path", class: "small path", hidden: true }), line("lp-saved"),
      el("div", { class: "row" }, btn("lp-wow-change", "Choose the folder", false, () => toggle(wowForm, $("lp-wow-dir")))),
      wowForm),
    row("Addon", line("lp-addon"),
      el("div", { id: "lp-install-row", class: "row" }, btn("lp-install", "Install the addon", true, () => install())),
      el("p", { id: "lp-addon-note", class: "small muted", hidden: true,
        text: "Log out to the character screen and back in so the game sees it." })),
    row("AI", line("lp-ai"), el("p", { id: "lp-ai-note", class: "small muted", hidden: true }),
      el("div", { id: "lp-conn-off", class: "row" },
        btn("lp-or", "Sign in with OpenRouter", true, () => signIn()),
        btn("lp-key-open", "Use a key I already have", false, () => toggle(keyForm, $("lp-key-provider"))),
        // OpenAI's label, text only (no logo: no licence for one is published). data-oai-siwc-button as asked.
        el("button", { id: "lp-chatgpt", type: "button", class: "btn btn-ghost btn-sm", disabled: true,
          "data-oai-siwc-button": true, onclick: () => chatgpt() }, "Sign in with ChatGPT")),
      el("p", { id: "lp-chatgpt-note", class: "small muted", hidden: true, text: "Sign in with ChatGPT is not ready in this copy yet." }),
      el("p", { id: "lp-or-link", class: "small muted", hidden: true }),
      el("div", { id: "lp-chatgpt-first", class: "notice", hidden: true },
        el("h3", { text: CHATGPT_COPY.firstTitle }),
        el("p", { text: CHATGPT_COPY.firstBody }),
        el("div", { class: "row" },
          btn("lp-chatgpt-gotit", "Got it", true, () => dismissNotice()),
          el("a", { class: "btn btn-ghost btn-sm", href: USAGE_URL, target: "_blank", rel: "noopener", text: "Manage usage" }))),
      usageLine("lp-chatgpt-inuse"),
      keyForm, modelWrap,
      el("div", { id: "lp-conn-on", class: "row", hidden: true },
        btn("lp-test", "Test my AI", false, () => testAi()),
        btn("lp-forget", "Sign out", false, () => forget())),
      el("p", { id: "lp-test-out", class: "small", "aria-live": "polite" })),
    row("Automatic planning",
      el("label", { class: "switchrow", for: "lp-auto" }, autoBox, el("span", { text: "Make a new path by itself" })),
      el("p", { class: "small muted", text: AUTO_SENTENCE })),
    row("Plan",
      el("p", { id: "lp-last", class: "lline" }),
      el("div", { class: "row" }, btn("lp-plan", "Plan now", true, () => planNow())),
      usageLine("lp-plan-inuse"),
      el("p", { id: "lp-status", class: "status", role: "status", "aria-live": "polite" }),
      limitBox("lp-limit")),
  );

  // The paste box still works: the companion asks its AI with the pasted text.
  const s1 = $("s1") && $("s1").closest("section");
  if (s1) {
    const hint = s1.querySelector(".hint");
    if (hint) hint.textContent = "You can skip this: Forever Guide reads what the addon saved. Paste only to plan from text you copied with /fg export.";
    const title = $("s1");
    if (title) { const n = title.querySelector(".n"); if (n) n.remove(); title.lastChild.textContent = "Or paste an export"; }
    s1.append(el("div", { class: "row" }, btn("lp-paste-plan", "Make a plan from this text", false, () => planFromPaste())));
  }

  // ---- state ----
  let st = null;
  let pasteWanted = false;
  let timer = null;

  function toggle(form, focus) {
    form.hidden = !form.hidden;
    if (!form.hidden && focus) focus.focus();
  }

  function say(id, text, mode = "") {
    const e = $(id);
    e.textContent = text;
    e.className = (e.classList.contains("status") ? "status" : e.className.split(" ")[0]) + (mode ? " " + mode : "");
  }

  function paint() {
    if (!st) return;
    const w = wowView(st.wow);
    say("lp-wow", w.text, w.ok ? "ok" : "err");
    $("lp-wow-path").textContent = w.path || "";
    $("lp-wow-path").hidden = !w.path;
    $("lp-saved").textContent = st.wow && st.wow.found ? savedText(st.saved) : "";
    $("lp-wow-change").textContent = w.ok ? "Change the folder" : "Choose the folder";
    $("lp-wow-change").hidden = !!(st.wow && st.wow.locked);
    if (st.wow && st.wow.setting && !$("lp-wow-dir").value) $("lp-wow-dir").value = st.wow.setting;
    if (!w.ok && !st.wow.locked && wowForm.hidden && !paint.opened) { wowForm.hidden = false; paint.opened = true; }

    const a = addonView(st.addon, !!(st.wow && st.wow.found));
    say("lp-addon", a.text, a.ok ? "ok" : (a.action ? "" : "err"));
    $("lp-install-row").hidden = !a.action;
    $("lp-install").textContent = a.action === "update" ? "Update the addon" : "Install the addon";

    const ai = aiView(st.ai);
    say("lp-ai", ai.text, ai.ok ? "ok" : "");
    $("lp-ai-note").textContent = ai.note;
    $("lp-ai-note").hidden = !ai.note;
    const connected = !!(st.ai && st.ai.connected && st.ai.connected.provider);
    $("lp-conn-on").hidden = !ai.ok;
    $("lp-forget").hidden = !connected;
    $("lp-forget").textContent = ["openrouter", "chatgpt"].includes(st.ai.connected.provider) ? "Sign out" : "Forget this key";
    $("lp-conn-off").hidden = connected && ai.ok && !ai.note;
    const cg = chatgptView(st.ai);
    $("lp-chatgpt").disabled = !cg.available || (st.connect && st.connect.state === "waiting");
    $("lp-chatgpt-note").hidden = cg.available || $("lp-conn-off").hidden;
    $("lp-chatgpt-first").hidden = !cg.notice;
    $("lp-chatgpt-inuse").hidden = !cg.inUse || cg.notice;
    $("lp-plan-inuse").hidden = !cg.inUse;
    if (st.ai.provider === "openrouter") loadModels(); else modelWrap.hidden = true;

    const c = st.connect || {};
    if (c.state === "waiting") {
      const who = c.provider === "chatgpt" ? "ChatGPT" : "OpenRouter";
      $("lp-or").disabled = true;
      $("lp-or-link").hidden = false;
      $("lp-or-link").textContent = "";
      $("lp-or-link").append(`Finish signing in on the ${who} tab. If nothing opened, `,
        el("a", { class: "text-link", href: c.url, target: "_blank", rel: "noopener", text: `open ${who} here` }), ".");
    } else {
      $("lp-or").disabled = false;
      if (c.state === "failed") { $("lp-or-link").hidden = false; $("lp-or-link").textContent = c.error || "Sign in did not finish."; }
      else $("lp-or-link").hidden = true;
    }

    autoBox.checked = !!(st.auto && st.auto.on);
    $("lp-last").textContent = lastPlanText(st.last_plan) || "No plan yet.";

    const j = jobView(st.plan);
    const pasteJob = st.plan && st.plan.result && st.plan.result.kind === "paste";
    if (!(pasteJob && !st.plan.running)) say("lp-status", j.text, j.busy ? "busy" : j.error ? "err" : "");
    $("lp-plan").disabled = j.busy;
    $("lp-limit").hidden = !(st.plan && !st.plan.running && st.plan.error_kind === "limit");
    if (!$("lp-limit").hidden) say("lp-status", "");
    $("lp-paste-plan") && ($("lp-paste-plan").disabled = j.busy);
    if (pasteWanted && st.plan && !st.plan.running && st.plan.finished) {
      pasteWanted = false;
      if (pasteJob) {
        const r = ctx.readPlan(st.plan.result.answer || "");
        if (r.error) say("lp-status", r.error, "err");
        else { say("lp-status", ""); ctx.showResult(r); }
      }
    }
  }

  async function refresh(fresh = false) {
    clearTimeout(timer);
    try {
      st = await api(`status${fresh ? "?fresh=1" : ""}`);
      paint();
    } catch (e) {
      say("lp-status", e.message, "err");
    }
    const quick = st && ((st.plan && st.plan.running) || (st.connect && st.connect.state === "waiting"));
    timer = setTimeout(() => refresh(), quick ? 1000 : 5000);
  }

  async function act(fn, outId = "lp-status") {
    try { await fn(); } catch (e) { say(outId, e.message, "err"); }
    await refresh(true);
  }

  // ---- actions ----
  const saveWow = () => act(async () => {
    const dir = $("lp-wow-dir").value.trim();
    if (!dir) throw new Error("Type the game folder first.");
    await api("wow", { dir });
    wowForm.hidden = true;
  }, "lp-wow");

  const install = () => act(async () => {
    $("lp-install").disabled = true;
    try { await api("install", {}); $("lp-addon-note").hidden = false; } finally { $("lp-install").disabled = false; }
  }, "lp-addon");

  const signIn = () => act(() => api("connect/openrouter", {}), "lp-test-out");

  const chatgpt = () => act(() => api("connect/chatgpt", {}), "lp-test-out");

  const dismissNotice = () => act(() => api("chatgpt/notice", {}), "lp-test-out");

  const saveKey = () => act(async () => {
    const key = $("lp-key-value").value.trim();
    if (!key) throw new Error("Paste your key first.");
    await api("connect/key", { provider: $("lp-key-provider").value, key, model: $("lp-key-model").value.trim() || undefined });
    $("lp-key-value").value = "";
    keyForm.hidden = true;
    say("lp-test-out", "Saved. Press Test my AI to check it answers.");
  }, "lp-test-out");

  const forget = () => act(async () => {
    const p = st && st.ai && st.ai.connected && st.ai.connected.provider;
    if (!p) return;
    await api("connect/forget", { name: p });
    say("lp-test-out", p === "chatgpt" ? "Signed out of ChatGPT on this computer." : "The key is gone from this computer.");
  }, "lp-test-out");

  const testAi = () => act(async () => {
    $("lp-test").disabled = true;
    say("lp-test-out", "Asking your AI for one short answer…");
    try {
      const r = await api("test", {});
      $("lp-limit").hidden = true;
      say("lp-test-out", `${providerName(r.provider)} answered: ${r.answer}`, "ok");
    } catch (e) {
      if (e.data && e.data.kind === "limit") { say("lp-test-out", ""); $("lp-limit").hidden = false; return; }
      throw e;
    } finally { $("lp-test").disabled = false; }
  }, "lp-test-out");

  const setAuto = () => act(() => api("auto", { on: autoBox.checked }));

  const planNow = () => act(async () => {
    pasteWanted = false;
    $("result").hidden = true;
    await api("plan", {});
  });

  const planFromPaste = () => act(async () => {
    const text = $("export").value;
    if (!text.trim()) throw new Error("Paste the text from /fg export first.");
    $("result").hidden = true;
    await api("plan", { export: text });
    pasteWanted = true;
  });

  let modelsFor = null;
  async function loadModels() {
    if (modelsFor === st.ai.provider) return;
    modelsFor = st.ai.provider;
    try {
      const m = await api("models");
      const sel = $("lp-model");
      sel.textContent = "";
      const ids = [...new Set([m.model, ...(m.models || [])].filter(Boolean))];
      for (const id of ids) sel.append(el("option", { value: id, text: id }));
      sel.value = m.model || "";
      modelWrap.hidden = ids.length < 2;
    } catch { modelWrap.hidden = true; }
  }

  const saveModel = () => act(async () => {
    const r = await api("model", { model: $("lp-model").value });
    say("lp-test-out", r.applies ? "Model saved." : "Saved, but your settings file names another model.");
  }, "lp-test-out");

  document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
  refresh(true);
}
