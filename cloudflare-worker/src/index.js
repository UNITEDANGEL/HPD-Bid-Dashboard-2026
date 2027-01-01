const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-HPD-Key",
};
function json(data, status = 200) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json",
    },
  });
}
function cleanKey(value) {
  return String(value || "").trim();
}
const SYNC_ENTITY_TYPES = new Set(["visit", "job_event", "route", "route_stop"]);
function syncOriginAllowed(request) {
  const origin = request.headers.get("Origin");
  if (!origin) return true;
  try {
    const { hostname } = new URL(origin);
    return hostname === "127.0.0.1"
      || hostname === "localhost"
      || hostname === "map-preview.hpd-bid-dashboard-2026.pages.dev"
      || hostname.endsWith(".hpd-bid-dashboard-2026.pages.dev");
  } catch {
    return false;
  }
}
function validMutation(value) {
  return Boolean(value && typeof value === "object"
    && cleanKey(value.id)
    && cleanKey(value.entityId)
    && SYNC_ENTITY_TYPES.has(cleanKey(value.entityType))
    && (value.action === "upsert" || value.action === "delete"));
}
function minimalSyncEntity(mutation, syncedAt) {
  const entity = mutation.entity && typeof mutation.entity === "object" ? mutation.entity : {};
  const common = {
    id: cleanKey(mutation.entityId).slice(0, 220),
    entityType: cleanKey(mutation.entityType),
    syncedAt,
  };
  if (mutation.entityType === "route") {
    return { ...common, acceptedAt: cleanKey(entity.acceptedAt).slice(0, 40), stopCount: Math.max(0, Math.min(12, Number(entity.stopCount || 0))), status: cleanKey(entity.status).slice(0, 40) };
  }
  if (mutation.entityType === "route_stop") {
    return { ...common, routeId: cleanKey(entity.routeId).slice(0, 220), jobId: cleanKey(entity.jobId).slice(0, 80), stopIndex: Math.max(0, Math.min(12, Number(entity.stopIndex || 0))), status: cleanKey(entity.status).slice(0, 40) };
  }
  if (mutation.entityType === "job_event") {
    return { ...common, jobId: cleanKey(entity.jobId).slice(0, 80), step: cleanKey(entity.step).slice(0, 80), occurredAt: cleanKey(entity.occurredAt).slice(0, 40) };
  }
  return { ...common, jobId: cleanKey(entity.jobId).slice(0, 80), status: cleanKey(entity.status).slice(0, 80), occurredAt: cleanKey(entity.occurredAt).slice(0, 40) };
}
// One combined copy of every job's saved steps: loading them costs 1 KV read instead of a list plus
// one read per job (the free plan allows 1,000 lists a day, which busy days used up: error 1101).
const ALL_KEY = "__all_overrides__";
async function buildAll(env) {
  const all = {};
  let cursor;
  do {
    const page = await env.HPD_STATUS_OVERRIDES.list(cursor ? { cursor } : undefined);
    for (const item of page.keys) {
      if (item.name.startsWith("__sync__:") || item.name === ALL_KEY) continue;
      const value = await env.HPD_STATUS_OVERRIDES.get(item.name, "json");
      if (value) all[item.name] = value;
    }
    cursor = page.list_complete === false ? page.cursor : undefined;
  } while (cursor);
  await env.HPD_STATUS_OVERRIDES.put(ALL_KEY, JSON.stringify(all));
  return all;
}
// Keep the combined copy in step with a save or delete. Only once it exists: a save made before the
// first full build must not start a copy holding just that one job.
async function updateAll(env, key, value) {
  const all = await env.HPD_STATUS_OVERRIDES.get(ALL_KEY, "json");
  if (!all) return;
  if (value) all[key] = value; else delete all[key];
  await env.HPD_STATUS_OVERRIDES.put(ALL_KEY, JSON.stringify(all));
}
// The last good copy, kept in memory: phones asking within 20 seconds share one KV read, and when KV is
// over its free daily limit (14 Oct 2026) the phones get the last copy instead of an error.
let memory = null; // { at, text } (1 Dec: kept as text, never parsed here)
const FRESH_MS = 20_000;
const pushListCache = {}; // prefix -> { at, subs }
function remember(text) { memory = { at: Date.now(), text }; }
// A save: the next read asks the store again (it has the change), unless that read fails (then the copy is better than none).
function rememberChange() { if (memory) memory.at = 0; }
const overridesReply = (text, stale = false) => new Response(`{"ok":true${stale ? ',"stale":true' : ""},"overrides":${text}}`, { headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
async function storeText(env, path) {
  const stub = env.STORE.get(env.STORE.idFromName("all"));
  const r = await stub.fetch(`https://store${path}`);
  if (!r.ok) throw new Error(`store ${path}: ${r.status}`);
  return r.text();
}

// 🗄 One store for every saved step (6 Nov 2026): KV's free plan allows ~1,000 writes a day and every save cost 2, so
// by afternoon the owner's job steps and Claude's replies were refused ("KV put() limit exceeded for the day"). A Durable
// Object (SQLite, free plan ~100,000 row writes a day) holds them now: 1 write per save, and saves are taken one at a
// time, so two phones saving at once can't overwrite each other (the combined KV copy could). The first time it starts
// it copies everything from KV (KV is kept as it was, as a backup).
const SEEDED = "__seeded_from_kv__";
export class OverrideStore {
  constructor(state, env) { this.state = state; this.env = env; this.all = null; this.loading = null; this.text = null; }
  // One load at a time: two first requests together copy from KV once.
  load() {
    if (this.all) return Promise.resolve(this.all);
    if (!this.loading) this.loading = this.loadNow().finally(() => { this.loading = null; });
    return this.loading;
  }
  async loadNow() {
    const storage = this.state.storage;
    if (!(await storage.get(SEEDED))) {
      const kv = this.env.HPD_STATUS_OVERRIDES;
      const from = (kv && (await kv.get(ALL_KEY, "json"))) || {};
      for (const prefix of ["PUSH-", "PUSHLOG-"]) {
        let cursor;
        do {
          const page = await kv.list({ prefix, cursor });
          for (const item of page.keys) if (!(item.name in from)) { const v = await kv.get(item.name, "json"); if (v) from[item.name] = v; }
          cursor = page.list_complete === false ? page.cursor : undefined;
        } while (cursor);
      }
      const entries = Object.entries(from).filter(([k]) => k !== ALL_KEY && !k.startsWith("__sync__:"));
      for (let i = 0; i < entries.length; i += 100) await storage.put(Object.fromEntries(entries.slice(i, i + 100)));
      await storage.put(SEEDED, new Date().toISOString());
    }
    const rows = await storage.list();
    const all = {};
    for (const [k, v] of rows) if (k !== SEEDED) all[k] = v;
    this.all = all;
    return all;
  }
  async fetch(request) {
    const url = new URL(request.url);
    const all = await this.load();
    // 1 Dec: the list as text, made once and kept until the next save (it is ~1.2 MB: making it on every read used up
    // the Worker's CPU time on the free plan, error 1102, so ~1 in 4 phone reads failed).
    if (url.pathname === "/all") { if (this.text === null) this.text = JSON.stringify(all); return new Response(this.text, { headers: { "Content-Type": "application/json" } }); }
    if (url.pathname === "/prefix") {
      const prefix = url.searchParams.get("p") || "";
      return Response.json(Object.fromEntries(Object.entries(all).filter(([k]) => k.startsWith(prefix))));
    }
    if (url.pathname === "/one") return Response.json(all[url.searchParams.get("key") || ""] || null);
    const body = await request.json().catch(() => ({}));
    const key = cleanKey(body.key);
    if (!key || key === SEEDED) return Response.json({ ok: false }, { status: 400 });
    // 3 Dec (ER00186): merge = keep what the entry already has (a small save such as "the boss saw the worker's photos"
    // used to replace the whole job entry, wiping its arrival, start and the worker's taps).
    if (url.pathname === "/save") { const value = body.merge === true && all[key] && typeof all[key] === "object" ? { ...all[key], ...body.value } : body.value; await this.state.storage.put(key, value); all[key] = value; this.text = null; return Response.json({ ok: true, value }); }
    if (url.pathname === "/delete") { await this.state.storage.delete(key); delete all[key]; this.text = null; return Response.json({ ok: true }); }
    return Response.json({ ok: false }, { status: 404 });
  }
}
// The one store, or null (tests and the old setup: then KV as before).
async function store(env, path, body) {
  if (!env.STORE) return undefined;
  const stub = env.STORE.get(env.STORE.idFromName("all"));
  const r = await stub.fetch(`https://store${path}`, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`store ${path}: ${r.status}`);
  return r.json();
}

// 🔒 The lock (1 Jan 2027): with LOCK = "1" only calls that carry the key get in (the app's own server adds it for the
// signed-in owner and the worker's link, see server/status-gate.mjs; our reports add it with scripts/status-key.mjs).
// LOCK = "0" lets everyone in and notes who would have been stopped. Locked without a key set = closed, never open.
async function keyOk(request, env) {
  const want = String(env.STATUS_KEY || ""), got = String(request.headers.get("X-HPD-Key") || "");
  if (want.length < 32) return false;
  const sum = async (v) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v)));
  const [a, b] = [await sum(want), await sum(got)];
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

// Cloud sync of field records stays off until SYNC_ENABLED = "1" is set on the Worker.
const syncOn = (env) => env.SYNC_ENABLED === "1";

export default {
  async fetch(request, env) {
    try {
      return await handle(request, env);
    } catch (error) {
      // A KV limit or outage answers as "busy" (the phones keep their saved steps and retry).
      return json({ ok: false, error: "Status server is busy. Try again shortly.", detail: String(error?.message || error).slice(0, 160) }, 503);
    }
  },
};

async function handle(request, env) {
  {
    if (request.method === "OPTIONS") {
      return new Response(null, { headers: CORS_HEADERS });
    }
    const url = new URL(request.url);
    if (url.pathname !== "/" && url.pathname !== "/health" && !(await keyOk(request, env))) {
      if (env.LOCK === "1") return json({ ok: false, locked: true, error: "Private. Sign in to the app with Google." }, 401);
      if (env.LOCK === "0") console.log(`no key: ${request.method} ${url.pathname} from ${request.headers.get("Origin") || request.headers.get("User-Agent") || "?"}`.slice(0, 200));
    }
    if (!env.HPD_STATUS_OVERRIDES) {
      return json({ ok: false, error: "KV binding HPD_STATUS_OVERRIDES is missing." }, 500);
    }
    if (url.pathname === "/" || url.pathname === "/health") {
      return json({ ok: true, service: "HPD status override worker" });
    }
    // Phone alert addresses (encrypted) straight from storage, not from the combined list (21 Oct: a phone's entry was
    // lost from the combined list when other saves rewrote it at the same time).
    // One phone by its id (a single read; the app checks itself with this on every open).
    if (url.pathname === "/push-sub" && request.method === "GET") {
      const id = cleanKey(url.searchParams.get("id"));
      if (!/^PUSH-[0-9a-f]{16}$/.test(id)) return json({ ok: false, error: "Invalid id." }, 400);
      if (env.STORE) return json({ ok: true, sub: await store(env, `/one?key=${encodeURIComponent(id)}`) });
      return json({ ok: true, sub: await env.HPD_STATUS_OVERRIDES.get(id, "json") });
    }
    if (url.pathname === "/push-subs" && request.method === "GET") {
      // Storage listings are limited per day (21 Oct: used up by polling): kept for 5 minutes.
      const prefix = url.searchParams.get("log") === "1" ? "PUSHLOG-" : "PUSH-";
      const hit = pushListCache[prefix];
      if (hit && Date.now() - hit.at < 300000) return json({ ok: true, subs: hit.subs, cached: true });
      if (env.STORE) {
        const subs = await store(env, `/prefix?p=${prefix}`);
        pushListCache[prefix] = { at: Date.now(), subs };
        return json({ ok: true, subs });
      }
      const out = {};
      let cursor;
      do {
        const page = await env.HPD_STATUS_OVERRIDES.list({ prefix, cursor });
        for (const item of page.keys) out[item.name] = await env.HPD_STATUS_OVERRIDES.get(item.name, "json");
        cursor = page.list_complete ? undefined : page.cursor;
      } while (cursor);
      pushListCache[prefix] = { at: Date.now(), subs: out };
      return json({ ok: true, subs: out });
    }
    if (url.pathname === "/overrides" && request.method === "GET") {
      const freshMs = env.OVERRIDES_CACHE_MS === undefined ? FRESH_MS : Number(env.OVERRIDES_CACHE_MS);
      if (memory && Date.now() - memory.at < freshMs) return overridesReply(memory.text);
      try {
        const text = env.STORE ? await storeText(env, "/all") : (await env.HPD_STATUS_OVERRIDES.get(ALL_KEY)) || JSON.stringify(await buildAll(env));
        remember(text);
        return overridesReply(text);
      } catch (error) {
        if (memory) return overridesReply(memory.text, true);
        throw error;
      }
    }
    if (url.pathname === "/sync" && request.method === "GET") {
      return json({ ok: true, sync: syncOn(env), version: 1, entityTypes: [...SYNC_ENTITY_TYPES] });
    }
    if (url.pathname === "/sync" && request.method === "POST") {
      if (!syncOn(env)) return json({ ok: false, error: "Cloud sync is off." }, 403);
      if (!syncOriginAllowed(request)) return json({ ok: false, error: "Origin is not allowed." }, 403);
      const body = await request.json().catch(() => null);
      const deviceId = cleanKey(body?.deviceId).slice(0, 160);
      const mutations = Array.isArray(body?.mutations) ? body.mutations.slice(0, 50) : [];
      if (JSON.stringify(body || {}).length > 100_000) return json({ ok: false, error: "Sync batch is too large." }, 413);
      if (!deviceId || !mutations.length || mutations.some((mutation) => !validMutation(mutation))) {
        return json({ ok: false, error: "A device id and 1-50 valid mutations are required." }, 400);
      }
      const syncedAt = new Date().toISOString();
      const accepted = [];
      for (const mutation of mutations) {
        const mutationId = cleanKey(mutation.id).slice(0, 220);
        const entityType = cleanKey(mutation.entityType);
        const entityId = cleanKey(mutation.entityId).slice(0, 220);
        const key = `__sync__:${entityType}:${entityId}`;
        if (mutation.action === "delete") await env.HPD_STATUS_OVERRIDES.delete(key);
        else await env.HPD_STATUS_OVERRIDES.put(key, JSON.stringify({ ...minimalSyncEntity(mutation, syncedAt), deviceId }));
        accepted.push(mutationId);
      }
      return json({ ok: true, accepted, syncedAt });
    }
    if (url.pathname === "/override" && request.method === "POST") {
      const body = await request.json().catch(() => null);
      const key = cleanKey(body?.key || body?.OMO || body?.omo || body?.id);
      const patch = body?.patch && typeof body.patch === "object" ? body.patch : body;
      if (!key) {
        return json({ ok: false, error: "Missing key/OMO." }, 400);
      }
      // 3 Dec: { merge: true } adds the patch to what the entry has (small saves from the worker's link and the
      // job card); without it the entry is replaced as before (the phone sends its full entry).
      const merge = body?.merge === true && body?.patch && typeof body.patch === "object";
      let saved = {
        ...patch,
        OMO: key,
        updatedAt: new Date().toISOString(),
      };
      if (env.STORE) { const r = await store(env, "/save", { key, value: saved, merge }); if (merge && r && r.value) saved = r.value; }
      else {
        if (merge) { const prev = await env.HPD_STATUS_OVERRIDES.get(key, "json").catch(() => null); if (prev && typeof prev === "object") saved = { ...prev, ...saved }; }
        await env.HPD_STATUS_OVERRIDES.put(key, JSON.stringify(saved));
        await updateAll(env, key, saved);
      }
      rememberChange(key, saved);
      return json({ ok: true, key, override: saved });
    }
    if (url.pathname === "/override" && request.method === "DELETE") {
      const key = cleanKey(url.searchParams.get("key"));
      if (!key) {
        return json({ ok: false, error: "Missing key." }, 400);
      }
      if (env.STORE) await store(env, "/delete", { key });
      else {
        await env.HPD_STATUS_OVERRIDES.delete(key);
        await updateAll(env, key, null);
      }
      rememberChange(key, null);
      return json({ ok: true, deleted: key });
    }
    return json({ ok: false, error: "Not found." }, 404);
  }
}
