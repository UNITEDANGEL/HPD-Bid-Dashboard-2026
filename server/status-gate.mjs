// 🔒 The lock on the app's servers (1 Jan 2027, owner: "let's secure the app private").
// The status server (hpd-status-worker: every saved job step) used to answer anyone who had its address. Now it wants a
// key. The key is made from HPD_PRIVATE_DATA_KEY, which the site, GitHub and the office computer already have, so there
// is no new password to keep. Phones never see it: they ask /api/status/... and this file adds it, for
//   - the signed-in owner: everything
//   - a worker's job link (?job + ?pass): the measured sizes of his own job, read only
//   - any phone: its own alert entry, by its id (PUSH-<16 hex>, already encrypted)
import { signedInOwner } from "./drive-auth.mjs";
import { checkPass } from "./worker-uploads.mjs";

export const STATUS_SERVER = "https://hpd-status-worker.uac525.workers.dev";
const LABEL = "hpd-status-key-v1";
const NO_STORE = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Type": "application/json" };
const say = (data, status) => new Response(JSON.stringify(data), { status, headers: NO_STORE });

export async function statusKey(privateKey) {
  const secret = String(privateKey || "").trim();
  if (!secret) return "";
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(LABEL))), (b) => b.toString(16).padStart(2, "0")).join("");
}
const serverOf = (env) => String(env?.HPD_STATUS_WORKER_URL || STATUS_SERVER).replace(/\/$/, "");

// The same fetch, with the key added when (and only when) it goes to the status server.
export function withStatusKey(env, fetcher = fetch) {
  return async (input, init = {}) => {
    const url = typeof input === "string" ? input : input?.url || String(input);
    let same = false;
    try { same = new URL(url).origin === new URL(serverOf(env)).origin; } catch { same = false; }
    if (!same) return fetcher(input, init);
    const headers = new Headers(init.headers || {});
    headers.set("X-HPD-Key", await statusKey(env?.HPD_PRIVATE_DATA_KEY));
    return fetcher(input, { ...init, headers });
  };
}

// Addresses only the signed-in owner may use (they start jobs, spend AI credit or show how the server is set up).
const OWNER_ONLY = /^\/api\/(?:run-fetcher|fetcher|automation|ai-day-planner|photo-look|env-check)(?:\/|$)/;
export async function guard(request, env, signedIn = signedInOwner) {
  const url = new URL(request.url);
  if (request.method === "OPTIONS" || !OWNER_ONLY.test(decodeURIComponent(url.pathname).replace(/\/{2,}/g, "/").toLowerCase())) return null;
  if (!["GET", "HEAD"].includes(request.method) && request.headers.get("Origin") !== url.origin) return say({ ok: false, error: "Origin not allowed." }, 403);
  return (await signedIn(request, env)) ? null : say({ ok: false, error: "Sign in with Google first." }, 401);
}

const MAX_BODY = 1_000_000;
export async function handleStatus(request, env, fetcher = fetch, signedIn = signedInOwner) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/status/, "") || "/";
  if (!env?.HPD_PRIVATE_DATA_KEY) return say({ ok: false, error: "The lock's key is not set up on the server." }, 503);
  const go = withStatusKey(env, fetcher), base = serverOf(env);
  const ask = (target, init = {}) => go(`${base}${target}`, { ...init, signal: AbortSignal.timeout(25000) });
  const pass = (r) => new Response(r.body, { status: r.status, headers: NO_STORE });
  try {
    if (request.method === "GET" && path === "/push-sub" && /^PUSH-[0-9a-f]{16}$/.test(url.searchParams.get("id") || "")) return pass(await ask(`/push-sub?id=${url.searchParams.get("id")}`));
    if (request.method === "GET" && path === "/mine/overrides") {
      const job = url.searchParams.get("job") || "", key = url.searchParams.get("pass") || "";
      if (!(await checkPass(env, job, key).catch(() => false))) return say({ ok: false, error: "This job link is no longer good." }, 401);
      const r = await ask("/overrides");
      if (!r.ok) return pass(r);
      const all = (await r.json()).overrides || {}, mine = {};
      for (const name of [`MEASURED-${job}`, `MEASURE-${job}`]) if (all[name]) mine[name] = all[name];
      return say({ ok: true, overrides: mine }, 200);
    }
    if (!(await signedIn(request, env))) return say({ ok: false, error: "Sign in with Google first." }, 401);
    if (request.method === "GET" && ["/overrides", "/push-subs", "/sync"].includes(path)) return pass(await ask(`${path}${url.search}`));
    if (!((request.method === "POST" && ["/override", "/sync"].includes(path)) || (request.method === "DELETE" && path === "/override"))) return say({ ok: false, error: "Not found." }, 404);
    if (request.headers.get("Origin") !== url.origin) return say({ ok: false, error: "Origin not allowed." }, 403);
    if (request.method === "DELETE") return pass(await ask(`/override?key=${encodeURIComponent(url.searchParams.get("key") || "")}`, { method: "DELETE" }));
    const body = await request.text();
    if (body.length > MAX_BODY) return say({ ok: false, error: "Too big to save." }, 413);
    return pass(await ask(path, { method: "POST", headers: { "Content-Type": "application/json" }, body }));
  } catch {
    return say({ ok: false, error: "Status server is busy. Try again shortly." }, 503);
  }
}
