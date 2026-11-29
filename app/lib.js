// Forever Guide planning page: the pure parts (no DOM, no storage, no network). Node imports this file in
// web/tests/, the page imports it from app.js. Plain ES module, no dependencies.

// ---- Settings that are meant to be changed ---------------------------------------------------------------

// The model a new visitor gets on OpenRouter. Change this one line to switch the default.
export const DEFAULT_OPENROUTER_MODEL = "google/gemma-4-31b-it:free";

// Paid OpenRouter models offered under the free ones: cheap, strong, and good at following an answer shape.
// Only ids that are in OpenRouter's live catalogue are shown; the rest are skipped silently.
export const CHEAP_OPENROUTER_MODELS = [
  "anthropic/claude-haiku-5.5",
  "deepseek/deepseek-v4.1-flash",
  "google/gemini-3.8-flash",
  "openai/gpt-5.6-luna",
  "qwen/qwen3.8-flash",
];

// Shown when OpenRouter's catalogue cannot be loaded.
export const FALLBACK_OPENROUTER_MODELS = [
  { id: DEFAULT_OPENROUTER_MODEL, name: "Gemma 4 31B (free)", free: true, json: true },
  { id: "openrouter/free", name: "Any free model OpenRouter picks", free: true, json: false },
  { id: "anthropic/claude-haiku-5.5", name: "Claude Haiku 5.5", free: false, json: true },
];

// A plan request is about 10,000 tokens in and up to 3,000 out.
export const PLAN_TOKENS_IN = 10000;
export const PLAN_TOKENS_OUT = 3000;

// Default model per paste a key provider. The visitor can type another one.
export const DEFAULT_MODELS = {
  anthropic: "claude-haiku-5-5",
  openai: "gpt-6-luna",
  gemini: "gemini-3.8-flash",
  custom: "",
};

export const ANTHROPIC_VERSION = "2026-10-21";
export const APP_TITLE = "Forever Guide";

// Copied from companion/src/foreverguide/providers/__init__.py (SYSTEM). Keep the two the same.
export const SYSTEM =
  "You plan the next play session for a World of Warcraft: Forever player. Follow the instructions in " +
  "the message exactly and answer with one JSON object only.";

export const OPENROUTER = {
  auth: "https://openrouter.ai/auth",
  keys: "https://openrouter.ai/api/v1/auth/keys",
  models: "https://openrouter.ai/api/v1/models",
  chat: "https://openrouter.ai/api/v1/chat/completions",
};

// ---- PKCE (RFC 7636, S256) ---------------------------------------------------------------------------------

export function base64url(bytes) {
  let s = "";
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// 32 random bytes as base64url: 43 characters from the unreserved set, as RFC 7636 asks.
export function makeVerifier(cryptoObj = globalThis.crypto) {
  const b = new Uint8Array(32);
  cryptoObj.getRandomValues(b);
  return base64url(b);
}

export async function challengeFor(verifier, cryptoObj = globalThis.crypto) {
  const digest = await cryptoObj.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return base64url(new Uint8Array(digest));
}

// The address OpenRouter sends the visitor back to: this page without query or fragment.
export function callbackUrl(loc) {
  return loc.origin + loc.pathname;
}

export function authUrl({ callback, challenge, state }) {
  const p = new URLSearchParams({
    callback_url: callback,
    code_challenge: challenge,
    code_challenge_method: "S256",
  });
  if (state) p.set("state", state);
  return `${OPENROUTER.auth}?${p.toString()}`;
}

export function keyExchangeRequest(code, verifier) {
  return {
    url: OPENROUTER.keys,
    init: {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: "S256" }),
    },
  };
}

// ---- Finding the plan in an answer (a port of addon/ForeverGuide/Json.lua ExtractJson) ---------------------

// The end index of the balanced {...} that starts at i, honouring strings, or -1.
function balancedEnd(text, i) {
  let depth = 0, inString = false;
  for (let j = i; j < text.length; j++) {
    const c = text[j];
    if (inString) {
      if (c === "\\") j++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === "{") depth++;
    else if (c === "}") {
      depth--;
      if (depth === 0) return j;
    }
  }
  return -1;
}

// Json.lua tolerates a trailing comma before } or ]; JSON.parse does not, so drop them outside strings.
function dropTrailingCommas(s) {
  let out = "", inString = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inString) {
      out += c;
      if (c === "\\") { out += s[i + 1] ?? ""; i++; }
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') { inString = true; out += c; continue; }
    if (c === ",") {
      let k = i + 1;
      while (k < s.length && " \t\r\n".includes(s[k])) k++;
      if (s[k] === "}" || s[k] === "]") continue;
    }
    out += c;
  }
  return out;
}

function decode(s) {
  try { return { v: JSON.parse(s) }; } catch (e1) {
    try { return { v: JSON.parse(dropTrailingCommas(s)) }; } catch (e2) { return { err: e1.message }; }
  }
}

function firstObject(text, accept) {
  let firstErr = null, start = 0;
  for (let tries = 0; tries < 60; tries++) {
    const i = text.indexOf("{", start);
    if (i < 0) break;
    const e = balancedEnd(text, i);
    if (e >= 0) {
      const { v, err } = decode(text.slice(i, e + 1));
      if (v && typeof v === "object" && !Array.isArray(v) && (!accept || accept(v))) return { value: v };
      firstErr = firstErr || err || null;
    } else {
      firstErr = firstErr || "the answer has a { that is never closed";
    }
    start = i + 1;
  }
  return { error: firstErr };
}

// Curly quotes some chat apps put around keys; only tried second, since inside a value they are real text.
function straighten(text) {
  return text.replace(/[“”„‟]/g, '"').replace(/[‘’]/g, "'");
}

// { value } or { error }: the first JSON object in text (bare, fenced or wrapped in prose) that accept() takes.
export function extractJson(text, accept) {
  if (typeof text !== "string" || text === "") return { error: "nothing was pasted" };
  let r = firstObject(text, accept);
  if (r.value) return r;
  const straight = straighten(text);
  if (straight !== text) {
    const r2 = firstObject(straight, accept);
    if (r2.value) return r2;
    r = { error: r.error || r2.error };
  }
  if (!text.includes("{")) return { error: "no JSON object found in the text" };
  return { error: r.error || "no JSON object found in the text" };
}

const hasSteps = (o) => Array.isArray(o.steps) && o.steps.length > 0;

// { plan, copy, summary } or { error } in plain words. The game does the full checking on /fg import.
export function readPlan(answer) {
  let r = extractJson(answer, hasSteps);
  if (!r.value) {
    const any = extractJson(answer);
    if (any.value) return { error: "The AI answered, but its answer has no steps. Try again, or pick another model." };
    return { error: "The AI did not answer with a plan. Try again, or pick another model." };
  }
  const plan = r.value;
  if (plan.v !== 1 && plan.v !== "1") {
    return { error: "The AI answered with something that is not a Forever Guide plan. Try again, or pick another model." };
  }
  if (plan.v === "1") plan.v = 1;
  const tasks = (list) => (Array.isArray(list) ? list : []).reduce(
    (n, s) => n + (s && Array.isArray(s.tasks) ? s.tasks.length : 0), 0);
  return {
    plan,
    copy: JSON.stringify(plan),
    summary: {
      title: typeof plan.title === "string" && plan.title.trim() ? plan.title.trim() : "Your next session",
      text: typeof plan.summary === "string" ? plan.summary.trim() : "",
      steps: plan.steps.length,
      tasks: tasks(plan.steps) + tasks(plan.professions),
    },
  };
}

// A light look at the pasted export, so a wrong paste gets a plain hint before any AI is asked.
export function checkExport(text) {
  const t = (text || "").trim();
  if (!t) return { ok: false, why: "Paste the text from /fg export first." };
  if (t.length < 400 || !/Forever Guide|ForeverGuide|wowforeverguide/i.test(t) || !/"steps"/.test(t)) {
    return { ok: false, why: "This does not look like the text from /fg export. In the game, type /fg export and copy all of it." };
  }
  return { ok: true };
}

// ---- Requests per provider ---------------------------------------------------------------------------------

function trimBase(u) { return String(u || "").trim().replace(/\/+$/, ""); }

export function isLocalUrl(u) {
  try {
    const h = new URL(u).hostname;
    return h === "localhost" || h === "127.0.0.1" || h === "[::1]" || h === "0.0.0.0";
  } catch { return false; }
}

// conn: { provider: "openrouter"|"anthropic"|"openai"|"gemini"|"custom", key, model, baseUrl, referer }
// opts.json: ask for JSON output (OpenAI style providers drop it on a retry after HTTP 400).
// Returns { url, init } for fetch().
export function buildRequest(conn, prompt, opts = {}) {
  const json = opts.json !== false;
  const model = String(conn.model || "").trim();
  switch (conn.provider) {
    case "openrouter":
    case "openai":
    case "custom": {
      const base = conn.provider === "openrouter" ? "https://openrouter.ai/api/v1"
        : conn.provider === "openai" ? "https://api.openai.com/v1" : trimBase(conn.baseUrl);
      const headers = { "Content-Type": "application/json" };
      if (conn.key) headers.Authorization = `Bearer ${conn.key}`;
      if (conn.provider === "openrouter") {
        // App attribution, https://openrouter.ai/docs/app-attribution
        if (conn.referer) headers["HTTP-Referer"] = conn.referer;
        headers["X-OpenRouter-Title"] = APP_TITLE;
      }
      const body = {
        model,
        messages: [{ role: "system", content: SYSTEM }, { role: "user", content: prompt }],
      };
      if (json) body.response_format = { type: "json_object" };
      return { url: `${base}/chat/completions`, init: { method: "POST", headers, body: JSON.stringify(body) } };
    }
    case "anthropic": {
      // Same shape as companion/src/foreverguide/providers/anthropic_api.py.
      const body = {
        model,
        max_tokens: 16000,
        system: SYSTEM,
        messages: [{ role: "user", content: prompt }],
        output_config: { effort: "medium" },
      };
      return {
        url: "https://api.anthropic.com/v1/messages",
        init: {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-api-key": conn.key || "",
            "anthropic-version": ANTHROPIC_VERSION,
            "anthropic-dangerous-direct-browser-access": "true",
          },
          body: JSON.stringify(body),
        },
      };
    }
    case "gemini": {
      // Same shape as companion/src/foreverguide/providers/gemini_api.py.
      const body = {
        systemInstruction: { parts: [{ text: SYSTEM }] },
        contents: [{ role: "user", parts: [{ text: prompt }] }],
      };
      if (json) body.generationConfig = { responseMimeType: "application/json" };
      return {
        url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        init: {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": conn.key || "" },
          body: JSON.stringify(body),
        },
      };
    }
    default:
      throw new Error(`unknown provider ${conn.provider}`);
  }
}

// Whether a failed first try should be sent again without the JSON request.
export function retryWithoutJson(provider, status) {
  return status === 400 && (provider === "openrouter" || provider === "openai" || provider === "custom" || provider === "gemini");
}

// A plain language error for the status line. link, when set, is { href, text }: the one place to fix it.
export class PlanError extends Error {
  constructor(message, kind = "other", link = null) { super(message); this.kind = kind; this.link = link; }
}

// Where OpenRouter sends people for the two free model problems a new account meets first.
export const OPENROUTER_PRIVACY_URL = "https://openrouter.ai/settings/privacy";
export const OPENROUTER_LIMITS_URL = "https://openrouter.ai/docs/api/reference/limits";

// The answer text from a 200 response body, or a PlanError.
export function answerText(provider, data) {
  if (!data || typeof data !== "object") throw new PlanError("The AI service sent back something unreadable.");
  if (provider === "anthropic") {
    if (data.stop_reason === "refusal") throw new PlanError("The model declined to answer. Try again.", "refused");
    const text = (data.content || []).filter((b) => b && b.type === "text").map((b) => b.text).join("");
    if (data.stop_reason === "max_tokens") throw new PlanError("The answer was cut off before it finished. Try again.", "cut");
    if (!text.trim()) throw new PlanError("The AI answered with no text. Try again.");
    return text;
  }
  if (provider === "gemini") {
    const cand = (data.candidates || [])[0];
    if (!cand) {
      const block = data.promptFeedback && data.promptFeedback.blockReason;
      throw new PlanError(block ? "Gemini blocked this request. Try another model." : "Gemini gave no answer. Try again.");
    }
    const text = ((cand.content && cand.content.parts) || []).map((p) => (p && p.text) || "").join("");
    if (cand.finishReason === "MAX_TOKENS") throw new PlanError("The answer was cut off before it finished. Try again.", "cut");
    if (!text.trim()) throw new PlanError("Gemini answered with no text. Try again.");
    return text;
  }
  // OpenAI style. OpenRouter can report an error inside a 200 body.
  if (data.error) throw classifyError(provider, data.error.code || 0, data, "");
  const choice = (data.choices || [])[0];
  if (!choice || !choice.message) throw new PlanError("The AI service answered without a message. Try again.");
  const text = typeof choice.message.content === "string" ? choice.message.content : "";
  if (choice.finish_reason === "length") throw new PlanError("The answer was cut off before it finished. Try again, or pick a model that writes longer answers.", "cut");
  if (!text.trim()) throw new PlanError("The AI answered with no text. Try again, or pick another model.");
  return text;
}

function serviceName(provider) {
  return { openrouter: "OpenRouter", anthropic: "Anthropic", openai: "OpenAI", gemini: "Google", custom: "the AI service" }[provider] || "the AI service";
}

function serviceMessage(data) {
  if (!data) return "";
  if (typeof data === "string") return data.slice(0, 200);
  const e = data.error || data;
  const m = (e && (e.message || (e.metadata && e.metadata.raw))) || "";
  return String(m).slice(0, 200);
}

// A plain language PlanError for an HTTP failure. data is the parsed body when it was JSON.
export function classifyError(provider, status, data, model = "") {
  const name = serviceName(provider);
  const msg = serviceMessage(data);
  const free = /:free$|^openrouter\/free$/.test(model);
  if (status === 401) return new PlanError(provider === "openrouter"
    ? "OpenRouter did not accept your sign in. Sign out and sign in again."
    : `${name} did not accept the key. Check it and paste it again.`, "auth");
  if (status === 402) return new PlanError(provider === "openrouter"
    ? "Your OpenRouter account has no credit left for this model. Pick a free model, or add credit at openrouter.ai."
    : `${name} says the account has no credit left. Add credit with ${name}, or use another service.`, "credit");
  // A free model request that the account's privacy settings filter out comes back as a 404
  // "No endpoints found matching your data policy (...). Configure: https://openrouter.ai/settings/privacy".
  if (provider === "openrouter" && /data policy|settings\/privacy/i.test(msg)) {
    return new PlanError("Your OpenRouter privacy settings block the free models: allow free endpoints there (those providers may keep what you send), then try again.",
      "privacy", { href: OPENROUTER_PRIVACY_URL, text: "OpenRouter privacy settings" });
  }
  // OpenRouter's own free model limits: "Rate limit exceeded: free-models-per-day" (50 a day until the account
  // has bought 10 credits) and "free-models-per-min" (20 a minute). A busy free provider says "rate-limited upstream".
  if (status === 429 && provider === "openrouter" && /per[- ]day/i.test(msg)) {
    return new PlanError("You have used today's free plans on OpenRouter (a new account gets 50 a day). Try again tomorrow, or pick a paid model.",
      "daily", { href: OPENROUTER_LIMITS_URL, text: "OpenRouter's free limits" });
  }
  if (status === 429 && provider === "openrouter" && /per[- ]min/i.test(msg)) {
    return new PlanError("Too many plans in one minute. Wait a minute and try again.", "rate");
  }
  if (status === 429 && provider === "openrouter" && /upstream/i.test(msg)) {
    return new PlanError("This free model is busy right now. Try again in a minute, or pick another model.", "rate");
  }
  if (status === 429) return new PlanError(free || provider === "openrouter"
    ? "Too many requests for now. Free models allow about 50 plans a day and 20 a minute. Wait, or pick another model."
    : `${name} is limiting requests for now. Wait a minute and try again.`, "rate");
  if (status === 404 || status === 502 || status === 503 || /model.*(not (found|exist|available))|no endpoints/i.test(msg)) {
    return new PlanError("That model is not available right now. Pick another one and try again.", "model");
  }
  if (status === 403) return new PlanError(`${name} refused this request${msg ? `: ${msg}` : "."}`, "refused");
  if (status === 408 || status === 504) return new PlanError(`${name} took too long to answer. Try again.`, "timeout");
  if (status === 413) return new PlanError("The export is too long for this model. Pick a model that reads more.", "size");
  if (status >= 500) return new PlanError(`${name} had a problem on its side. Try again in a minute.`, "server");
  return new PlanError(`${name} could not do this request${msg ? `: ${msg}` : "."}`, "other");
}

export function networkError(provider, local) {
  return new PlanError(local
    ? "Could not reach the model on your computer. Check it is running and that it allows requests from this page."
    : `Could not reach ${serviceName(provider)}. Check your connection and try again.`, "network");
}

// ---- OpenRouter catalogue ----------------------------------------------------------------------------------

const num = (x) => (x == null || x === "" ? NaN : Number(x));

// Long enough for the export in and a full plan out.
export function fitsPlan(m) {
  const ctx = num(m.context_length ?? (m.top_provider && m.top_provider.context_length));
  if (!(ctx >= PLAN_TOKENS_IN + PLAN_TOKENS_OUT + 3000)) return false;
  const out = num(m.top_provider && m.top_provider.max_completion_tokens);
  if (!Number.isNaN(out) && out < PLAN_TOKENS_OUT) return false;
  const outs = m.architecture && m.architecture.output_modalities;
  if (Array.isArray(outs) && !outs.includes("text")) return false;
  return true;
}

export function planCost(m) {
  const p = m.pricing || {};
  const c = num(p.prompt) * PLAN_TOKENS_IN + num(p.completion) * PLAN_TOKENS_OUT;
  return Number.isFinite(c) && c >= 0 ? c : NaN;
}

// [{ id, name, free, json, cost }] from GET /api/v1/models: free models first, then the cheap list.
export function pickModels(catalogue, cheap = CHEAP_OPENROUTER_MODELS) {
  const list = Array.isArray(catalogue) ? catalogue : (catalogue && catalogue.data) || [];
  const row = (m, free) => ({
    id: m.id,
    name: String(m.name || m.id).replace(/\s*\(free\)\s*$/i, ""),
    free,
    json: Array.isArray(m.supported_parameters) ? m.supported_parameters.includes("response_format") : false,
    cost: free ? 0 : planCost(m),
  });
  const freeRows = list
    .filter((m) => m && typeof m.id === "string" && (m.id.endsWith(":free") || m.id === "openrouter/free") && fitsPlan(m))
    .map((m) => row(m, true))
    .sort((a, b) => (a.id === DEFAULT_OPENROUTER_MODEL ? -1 : b.id === DEFAULT_OPENROUTER_MODEL ? 1 : a.name.localeCompare(b.name)));
  const byId = new Map(list.filter((m) => m && m.id).map((m) => [m.id, m]));
  const paid = cheap.filter((id) => byId.has(id)).map((id) => row(byId.get(id), false));
  return [...freeRows, ...paid];
}

export function formatCost(c) {
  if (!Number.isFinite(c)) return "";
  if (c === 0) return "free";
  if (c < 0.001) return "under $0.001 a plan";
  return `about $${c < 0.01 ? c.toFixed(3) : c.toFixed(2)} a plan`;
}

// ---- Local mode (the page served by the companion, `fg app`) ------------------------------------------------
// Pure helpers for companion.js. Nothing here runs on the public page.

// The companion opens the page at /#fg=<token>. { token, hash } with the token taken out of the fragment;
// the page stores the token for this tab and puts the rest back in the address bar.
export function takeToken(hash) {
  const h = String(hash || "").replace(/^#/, "");
  if (!h) return { token: null, hash: "" };
  const p = new URLSearchParams(h);
  const token = p.get("fg");
  if (token === null) return { token: null, hash: "#" + h };
  p.delete("fg");
  const rest = p.toString();
  return { token: token || null, hash: rest ? "#" + rest : "" };
}

// "just now", "5 minutes ago", "3 hours ago", "2 days ago".
export function ageText(seconds) {
  const s = seconds == null || seconds === "" ? NaN : Number(seconds);
  if (!Number.isFinite(s) || s < 0) return "";
  if (s < 60) return "just now";
  const unit = (n, w) => `${n} ${w}${n === 1 ? "" : "s"} ago`;
  if (s < 3600) return unit(Math.floor(s / 60), "minute");
  if (s < 86400 * 2) return unit(Math.floor(s / 3600), "hour");
  return unit(Math.floor(s / 86400), "day");
}

export const PROVIDER_NAMES = {
  openrouter: "OpenRouter", chatgpt: "ChatGPT", anthropic_api: "Anthropic", openai_api: "OpenAI",
  gemini_api: "Google Gemini", ollama: "Ollama on this computer", claude_cli: "Claude Code on this computer",
  codex_cli: "Codex on this computer", gemini_cli: "Gemini CLI on this computer", manual: "no AI",
};

export function providerName(p) { return PROVIDER_NAMES[p] || String(p || "an AI"); }

// st.wow -> { ok, text }
export function wowView(wow) {
  if (!wow) return { ok: false, text: "Looking for the game…" };
  if (wow.found) return { ok: true, text: wow.remote ? "Found the game on another computer." : "Found the game.", path: wow.where };
  if (wow.setting) return { ok: false, text: `Not found at ${wow.setting}. Pick the folder that holds _forever_.` };
  return { ok: false, text: "Not found in the usual place. Type the folder where the game is installed." };
}

// st.addon -> { ok, text, action: "install" | "update" | null }
export function addonView(addon, wowFound = true) {
  if (!wowFound) return { ok: false, text: "Find the game folder first.", action: null };
  if (!addon || addon.state === "unknown") return { ok: false, text: "Could not check the addon.", action: null };
  if (addon.state === "missing") return { ok: false, text: "Not installed yet.", action: "install" };
  if (addon.state === "old") {
    return { ok: false, text: `Version ${addon.installed} is installed. This program has ${addon.bundled}.`, action: "update" };
  }
  return { ok: true, text: `Installed, version ${addon.installed}. Up to date.`, action: null };
}

// st.saved -> one sentence
export function savedText(saved) {
  if (!saved || !saved.found) return "The game has not saved anything yet. Log in with the addon on, then log out or type /reload.";
  const who = saved.character ? String(saved.character).split("-")[0] : "your character";
  const when = ageText(saved.age);
  return `Last saved for ${who}${when ? ` ${when}` : ""}.`;
}

// st.ai -> { ok, text, note }
export function aiView(ai) {
  if (!ai) return { ok: false, text: "", note: "" };
  const fromFile = !!ai.from_file;
  const note = fromFile && ai.named
    ? `Your settings file picks ${providerName(ai.named)}, so a sign in here is kept but not used until that line is removed.`
    : "";
  if (!ai.provider || ai.provider === "manual") {
    return { ok: false, text: fromFile && ai.named ? `${providerName(ai.named)} is picked but cannot be used right now.` : "No AI connected yet.", note };
  }
  const model = ai.model ? ` (${ai.model})` : "";
  return { ok: true, text: `Plans are made with ${providerName(ai.provider)}${model}.`, note };
}

// st.plan (the job) -> { busy, text, error }
export function jobView(job, now = Date.now() / 1000) {
  if (!job || (!job.running && !job.finished)) return { busy: false, text: "", error: false };
  if (job.running) {
    const secs = job.started ? Math.max(0, Math.round(now - job.started)) : 0;
    return { busy: true, text: `Making your plan. This can take a minute or two (${secs} s).`, error: false };
  }
  if (!job.ok) return { busy: false, text: job.error || "The plan did not finish.", error: true };
  const r = job.result || {};
  if (r.kind === "brief") return { busy: false, text: "No AI is connected, so the text for a chat was saved instead.", error: false };
  if (r.kind === "plan") {
    const where = r.wrote ? "It is in the game. Type /reload to see it." : "It was saved, but not written into the game.";
    return { busy: false, text: `New plan: ${r.title || r.id}, ${r.steps} ${r.steps === 1 ? "stop" : "stops"}. ${where}`, error: false };
  }
  return { busy: false, text: "", error: false };
}

// st.last_plan -> one sentence, or ""
export function lastPlanText(last, now = new Date()) {
  if (!last || !last.title) return "";
  let when = "";
  const m = typeof last.made === "string" && last.made.match(/^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)$/);
  if (m) {
    const t = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
    when = ageText((now.getTime() - t.getTime()) / 1000);
  }
  const steps = Number(last.steps) || 0;
  return `Last plan: ${last.title}, ${steps} ${steps === 1 ? "stop" : "stops"}${when ? `, made ${when}` : ""}.`;
}

// ---- Sign in with ChatGPT (local mode only) -----------------------------------------------------------------
// Wording from OpenAI's UI guidelines (https://developers.openai.com/siwc/ui-ux-guidelines).
export const USAGE_URL = "https://chatgpt.com/settings/usage";
export const CHATGPT_COPY = {
  firstTitle: "You're using your ChatGPT plan",
  firstBody: "Eligible usage in this app uses your ChatGPT plan. Manage usage in your ChatGPT settings.",
  inUse: "Using ChatGPT plan",
  limitTitle: "Usage limit reached",
  limitBody: "Review your plan or this app's limit in ChatGPT settings.",
};

// st.ai -> { available, inUse, notice }: the button, the "Using ChatGPT plan" line, the first sign in note.
export function chatgptView(ai) {
  const c = (ai && ai.chatgpt) || {};
  const inUse = !!ai && ai.provider === "chatgpt";
  return { available: !!c.available, inUse, notice: !!c.notice && inUse };
}

// ---- The guided setup page (../start/ on the site) -----------------------------------------------------------

export const SETUP_URL = "../start/";
export const SETUP_STEP4_URL = "../start/#step-4";

// Whether to show the "Step 3 of 4" link back to the setup page: the visitor came with ?from=start, or did
// earlier in this tab (remembered, so it survives the trip to OpenRouter and back, which drops the query).
export function cameFromSetup(search, remembered) {
  let from = null;
  try { from = new URLSearchParams(search || "").get("from"); } catch { from = null; }
  return from === "start" || remembered === "1";
}
