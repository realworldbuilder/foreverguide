// Forever Guide planning page: the page itself. Everything that can be tested without a browser is in lib.js.
// Rules this file keeps: the export and the key never go into the address bar and are never logged; the key
// lives in localStorage on this origin only; the only network calls are to OpenRouter or the service the
// visitor picked.
import {
  DEFAULT_OPENROUTER_MODEL, DEFAULT_MODELS, FALLBACK_OPENROUTER_MODELS, OPENROUTER,
  makeVerifier, challengeFor, callbackUrl, authUrl, keyExchangeRequest,
  buildRequest, retryWithoutJson, answerText, classifyError, networkError, PlanError,
  readPlan, checkExport, pickModels, formatCost, isLocalUrl, cameFromSetup,
} from "./lib.js";

const $ = (id) => document.getElementById(id);
const TIMEOUT_MS = 8 * 60 * 1000;
const NAMES = { openrouter: "OpenRouter", anthropic: "Anthropic", openai: "OpenAI", gemini: "Google Gemini", custom: "your service" };

// ---- Storage (wrapped: private windows and blocked storage throw) -----------------------------------------

function store(kind) {
  const s = () => { try { return kind === "local" ? window.localStorage : window.sessionStorage; } catch { return null; } };
  return {
    get(k) { try { return s()?.getItem(k) ?? null; } catch { return null; } },
    set(k, v) { try { s()?.setItem(k, v); return true; } catch { return false; } },
    del(k) { try { s()?.removeItem(k); } catch { /* nothing to do */ } },
    getJson(k) { try { return JSON.parse(this.get(k) || "null"); } catch { return null; } },
  };
}
const local = store("local");
const session = store("session");

const K = {
  conn: "fg.conn",                       // { provider, model, baseUrl }
  key: (p) => `fg.key.${p}`,             // the key for that provider
  orModel: "fg.model.openrouter",
  pkce: "fg.pkce",                       // sessionStorage, only during the sign in round trip
  exportStash: "fg.export",              // sessionStorage, only during the sign in round trip
  fromSetup: "fg.fromStart",             // sessionStorage: this tab came from the setup page (../start/)
};

function connection() {
  const c = local.getJson(K.conn);
  if (!c || !c.provider) return null;
  const key = local.get(K.key(c.provider));
  if (!key && c.provider !== "custom") return null;
  return { ...c, key: key || "" };
}

// ---- Status line ------------------------------------------------------------------------------------------

// link, when given, is { href, text }: the one page that fixes the problem, opened in a new tab.
function status(text, mode = "", link = null) {
  const el = $("status");
  el.textContent = text;
  el.className = "status" + (mode ? " " + mode : "");
  if (link && link.href) {
    const a = document.createElement("a");
    a.className = "text-link";
    a.href = link.href;
    a.target = "_blank";
    a.rel = "noopener";
    a.textContent = link.text || link.href;
    el.append(" ", a);
  }
}

// ---- Connect: OpenRouter sign in ----------------------------------------------------------------------------

async function signIn() {
  const btn = $("or-signin");
  btn.disabled = true;
  try {
    const verifier = makeVerifier();
    const state = makeVerifier().slice(0, 22);
    const challenge = await challengeFor(verifier);
    if (!session.set(K.pkce, JSON.stringify({ verifier, state }))) {
      throw new Error("This browser is blocking storage for this page, so sign in cannot finish. Use a key instead.");
    }
    const text = $("export").value;
    if (text) session.set(K.exportStash, text);       // so the paste survives the trip to OpenRouter and back
    window.location.assign(authUrl({ callback: callbackUrl(window.location), challenge, state }));
  } catch (e) {
    btn.disabled = false;
    status(e.message || "Could not start the sign in. Try again.", "err");
  }
}

async function finishSignIn() {
  const params = new URLSearchParams(window.location.search);
  const code = params.get("code");
  const returnedState = params.get("state");
  const denied = params.has("error");
  if (!code && !denied) return;
  // Clean the address bar first, so a reload never replays the code.
  window.history.replaceState(null, "", callbackUrl(window.location) + window.location.hash);
  const stash = session.get(K.exportStash);
  if (stash) { $("export").value = stash; session.del(K.exportStash); }
  const pkce = session.getJson(K.pkce);
  session.del(K.pkce);
  if (denied || !code) { status("Sign in was cancelled.", "err"); return; }
  if (!pkce || !pkce.verifier) { status("Sign in did not finish in this tab. Try again.", "err"); return; }
  if (pkce.state && returnedState && pkce.state !== returnedState) { status("Sign in did not match this page. Try again.", "err"); return; }
  status("Finishing sign in…", "busy");
  try {
    const { url, init } = keyExchangeRequest(code, pkce.verifier);
    const res = await fetch(url, init);
    let data = null;
    try { data = await res.json(); } catch { /* handled below */ }
    if (!res.ok || !data || typeof data.key !== "string" || !data.key) {
      status(res.status === 403
        ? "OpenRouter did not accept the sign in. It may have expired. Try again."
        : "OpenRouter did not finish the sign in. Try again.", "err");
      return;
    }
    local.set(K.key("openrouter"), data.key);
    local.set(K.conn, JSON.stringify({ provider: "openrouter" }));
    status("Signed in with OpenRouter.");
  } catch {
    status("Could not reach OpenRouter to finish the sign in. Check your connection and try again.", "err");
  }
}

// ---- Connect: a key the visitor already has -----------------------------------------------------------------

function syncKeyForm() {
  const p = $("key-provider").value;
  $("base-wrap").hidden = p !== "custom";
  $("key-optional").hidden = p !== "custom";
  $("gemini-note").hidden = p !== "gemini";
  $("key-model").value = DEFAULT_MODELS[p] || "";
  $("key-model").placeholder = p === "custom" ? "The model's name on that service" : "";
  $("key-error").textContent = "";
}

function saveKey() {
  const provider = $("key-provider").value;
  const key = $("key-value").value.trim();
  const model = $("key-model").value.trim();
  const baseUrl = $("key-base").value.trim();
  const err = (m) => { $("key-error").textContent = m; };
  if (provider === "custom") {
    let u;
    try { u = new URL(baseUrl); } catch { return err("Type the full address, starting with https:// or http://localhost."); }
    if (u.protocol !== "https:" && !(u.protocol === "http:" && isLocalUrl(baseUrl))) {
      return err("Use an https address, or a model on this computer (localhost or 127.0.0.1).");
    }
  } else if (!key) {
    return err("Paste your key first.");
  }
  if (!model) return err("Type the model's name.");
  if (key) local.set(K.key(provider), key); else local.del(K.key(provider));
  if (!local.set(K.conn, JSON.stringify({ provider, model, baseUrl: provider === "custom" ? baseUrl : undefined }))) {
    return err("This browser is blocking storage for this page, so the key cannot be kept.");
  }
  $("key-value").value = "";
  render();
}

function disconnect() {
  const c = local.getJson(K.conn);
  if (c && c.provider) local.del(K.key(c.provider));
  local.del(K.conn);
  status(c && c.provider === "openrouter" ? "Signed out. The key is gone from this browser." : "The key is gone from this browser.");
  $("result").hidden = true;
  render();
}

// ---- OpenRouter models ---------------------------------------------------------------------------------------

let orModels = FALLBACK_OPENROUTER_MODELS;

function orModelInfo(id) { return orModels.find((m) => m.id === id) || null; }

function fillModelSelect() {
  const sel = $("or-model");
  const chosen = local.get(K.orModel) || DEFAULT_OPENROUTER_MODEL;
  sel.textContent = "";
  const groups = [["Free", orModels.filter((m) => m.free)], ["Paid from your OpenRouter credit", orModels.filter((m) => !m.free)]];
  for (const [label, list] of groups) {
    if (!list.length) continue;
    const g = document.createElement("optgroup");
    g.label = label;
    for (const m of list) {
      const o = document.createElement("option");
      o.value = m.id;
      const cost = m.free ? "" : formatCost(m.cost);
      o.textContent = cost ? `${m.name}, ${cost}` : m.name;
      g.appendChild(o);
    }
    sel.appendChild(g);
  }
  if (!orModelInfo(chosen)) {
    const o = document.createElement("option");
    o.value = chosen;
    o.textContent = chosen;
    sel.prepend(o);
  }
  sel.value = chosen;
  noteModel();
}

function noteModel() {
  const m = orModelInfo($("or-model").value);
  $("or-model-note").textContent = !m ? ""
    : m.free ? "Free models allow about 50 plans a day. Some write better plans than others."
    : `Paid from your OpenRouter credit, ${formatCost(m.cost) || "a small amount a plan"}.`;
}

let modelsLoaded = false;
async function loadModels() {
  if (modelsLoaded) return;
  modelsLoaded = true;
  fillModelSelect();
  try {
    const res = await fetch(OPENROUTER.models);
    if (!res.ok) return;
    const list = pickModels(await res.json());
    if (list.length) { orModels = list; fillModelSelect(); }
  } catch { /* keep the short built in list */ }
}

// ---- Show the right panel -------------------------------------------------------------------------------------

function render() {
  const c = connection();
  $("conn-off").hidden = !!c;
  $("conn-on").hidden = !c;
  if (!c) return;
  const or = c.provider === "openrouter";
  let who = NAMES[c.provider];
  if (c.provider === "custom") { try { who = new URL(c.baseUrl).host; } catch { /* keep the plain name */ } }
  $("conn-label").textContent = or ? "Signed in with OpenRouter" : `Connected to ${who}${c.key ? " with your key" : ""}`;
  $("or-model-wrap").hidden = !or;
  $("key-model-wrap").hidden = or;
  $("disconnect").textContent = or ? "Sign out" : "Forget this key";
  if (or) loadModels(); else $("conn-model").value = c.model || DEFAULT_MODELS[c.provider] || "";
}

// ---- Make the plan ----------------------------------------------------------------------------------------------

let running = null;   // { controller, timer, tick }

async function ask(conn, prompt, signal) {
  let json = conn.provider !== "anthropic" && conn.json !== false;
  let req = buildRequest(conn, prompt, { json });
  let res;
  try {
    res = await fetch(req.url, { ...req.init, signal });
    if (!res.ok && json && retryWithoutJson(conn.provider, res.status)) {
      json = false;                                    // some models do not take the JSON request
      req = buildRequest(conn, prompt, { json });
      res = await fetch(req.url, { ...req.init, signal });
    }
  } catch (e) {
    if (signal.aborted) throw e;
    throw networkError(conn.provider, conn.provider === "custom" && isLocalUrl(conn.baseUrl));
  }
  let data = null;
  try { data = await res.json(); } catch {
    if (signal.aborted) throw new DOMException("aborted", "AbortError");
    if (res.ok) throw new PlanError("The AI service sent back something unreadable. Try again.");
  }
  if (!res.ok) throw classifyError(conn.provider, res.status, data, conn.model);
  return answerText(conn.provider, data);
}

function setBusy(on) {
  $("go").disabled = on;
  $("stop").hidden = !on;
  $("disconnect").disabled = on;
}

async function makePlan() {
  if (running) return;
  const text = $("export").value;
  const check = checkExport(text);
  if (!check.ok) { status(check.why, "err"); $("export").focus(); return; }
  const c = connection();
  if (!c) { status("Connect an AI first.", "err"); $("or-signin").focus(); return; }
  const conn = { ...c, referer: callbackUrl(window.location) };
  if (c.provider === "openrouter") {
    conn.model = $("or-model").value || DEFAULT_OPENROUTER_MODEL;
    const info = orModelInfo(conn.model);
    conn.json = info ? info.json : true;
  } else {
    conn.model = $("conn-model").value.trim() || c.model;
  }
  if (!conn.model) { status("Type the model's name first.", "err"); return; }

  $("result").hidden = true;
  const controller = new AbortController();
  const started = Date.now();
  const who = NAMES[c.provider];
  const show = () => status(`Asking ${who}. This can take a minute or two (${Math.round((Date.now() - started) / 1000)} s).`, "busy");
  running = {
    controller,
    timer: setTimeout(() => controller.abort("timeout"), TIMEOUT_MS),
    tick: setInterval(show, 1000),
  };
  show();
  setBusy(true);
  try {
    const answer = await ask(conn, text, controller.signal);
    const r = readPlan(answer);
    if (r.error) { status(r.error, "err"); return; }
    showResult(r);
    status("");
  } catch (e) {
    if (controller.signal.aborted) {
      status(controller.signal.reason === "timeout" ? "The AI took too long to answer. Try again, or pick another model." : "Stopped.", "err");
    } else if (e instanceof PlanError) {
      status(e.message, "err", e.link);
    } else {
      status("Something went wrong. Try again.", "err");
    }
  } finally {
    clearTimeout(running.timer);
    clearInterval(running.tick);
    running = null;
    setBusy(false);
  }
}

function stop() { if (running) running.controller.abort("stopped"); }

// ---- Result ---------------------------------------------------------------------------------------------------

let copyText = "";

function showResult(r) {
  copyText = r.copy;
  const { title, text, steps, tasks } = r.summary;
  $("r-title").textContent = title;
  $("r-count").textContent = `${steps} ${steps === 1 ? "stop" : "stops"}, ${tasks} ${tasks === 1 ? "task" : "tasks"}`;
  $("r-summary").textContent = text;
  $("r-summary").hidden = !text;
  $("r-text").value = copyText;
  $("copy-note").textContent = "";
  $("result").hidden = false;
  $("result").scrollIntoView({ behavior: "smooth", block: "start" });
  $("copy").focus({ preventScroll: true });
}

async function copyPlan() {
  const done = () => { $("copy-note").textContent = "Copied."; };
  try {
    await navigator.clipboard.writeText(copyText);
    done();
  } catch {
    const ta = $("r-text");
    ta.closest("details").open = true;
    ta.focus();
    ta.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch { ok = false; }
    if (ok) done(); else $("copy-note").textContent = "Select the plan text below and copy it.";
  }
}

// ---- Export box hint ------------------------------------------------------------------------------------------

function noteExport() {
  const t = $("export").value.trim();
  const el = $("export-note");
  if (!t) { el.textContent = ""; el.className = "small muted"; return; }
  const c = checkExport(t);
  el.textContent = c.ok ? `${t.length.toLocaleString("en")} characters. Looks right.` : c.why;
  el.className = "small " + (c.ok ? "muted" : "err");
}

// ---- Local companion hook -------------------------------------------------------------------------------------

// When the local companion (`fg app`) serves this page it defines window.FOREVERGUIDE_LOCAL (from /local.js, a
// same origin script placed before app.js, which the CSP allows). Then companion.js builds the setup panels
// inside #local-panels and plans through the companion. The public page never loads companion.js.
function localHook() {
  const LOCAL = window.FOREVERGUIDE_LOCAL;
  if (!LOCAL || typeof LOCAL !== "object") return;
  import("./companion.js")
    .then((m) => m.mount({ showResult, readPlan }))
    .catch(() => status("The setup panels could not load. Reload the page.", "err"));
}

// ---- The guided setup page ---------------------------------------------------------------------------------------

// Opened from the setup page (../start/?from=start): show "Step 3 of 4" at the top and, on the result, the link to
// step 4. Remembered for this tab so it survives the OpenRouter sign in. Never in local companion mode.
function setupLinks() {
  if (window.FOREVERGUIDE_LOCAL) return;
  if (!cameFromSetup(window.location.search, session.get(K.fromSetup))) return;
  session.set(K.fromSetup, "1");
  $("setup-step").hidden = false;
  $("r-setup").hidden = false;
}

// ---- Start ----------------------------------------------------------------------------------------------------

function start() {
  $("or-signin").addEventListener("click", signIn);
  $("key-open").addEventListener("click", () => {
    const f = $("key-form");
    f.hidden = !f.hidden;
    $("key-open").setAttribute("aria-expanded", String(!f.hidden));
    if (!f.hidden) $("key-provider").focus();
  });
  $("key-provider").addEventListener("change", syncKeyForm);
  $("key-form").addEventListener("submit", (e) => { e.preventDefault(); saveKey(); });
  $("disconnect").addEventListener("click", disconnect);
  $("or-model").addEventListener("change", () => { local.set(K.orModel, $("or-model").value); noteModel(); });
  $("conn-model").addEventListener("change", () => {
    const c = local.getJson(K.conn);
    if (c) { c.model = $("conn-model").value.trim(); local.set(K.conn, JSON.stringify(c)); }
  });
  $("go").addEventListener("click", makePlan);
  $("stop").addEventListener("click", stop);
  $("copy").addEventListener("click", copyPlan);
  $("export").addEventListener("input", noteExport);
  syncKeyForm();
  setupLinks();
  localHook();
  finishSignIn().finally(() => { render(); noteExport(); });
}

start();
