// 🔒 The door of /data (1 Jan 2027, owner: "make private all"). These files (job list with addresses and prices, bids,
// payments, search) used to open for anyone with the site's address. Now:
//   - the signed-in owner gets them as before
//   - a worker's phone sends the passes of his jobs (X-HPD-Worker: "ER00001~pass,ER00002~pass") and gets the job list
//     with those jobs only
//   - our own live checks send the server key (X-HPD-Key, server/status-gate.mjs statusKey)
// The job list is cut as text, not parsed: 3 MB of JSON is too much work for the free plan's 10 ms.
import { signedInOwner } from "./drive-auth.mjs";
import { checkPass } from "./worker-uploads.mjs";
import { statusKey } from "./status-gate.mjs";

const LIST = "/data/COA_Fetcher_2026.json", MAX_JOBS = 60;
const HEADERS = { "Cache-Control": "private, no-store", "Content-Type": "application/json", "X-Content-Type-Options": "nosniff", Vary: "Cookie, X-HPD-Worker" };
const no = () => new Response(JSON.stringify({ ok: false, private: true, error: "This app is private. Sign in with Google." }), { status: 401, headers: HEADERS });

export function cutRows(text, ids) {
  const out = [];
  for (const id of ids) {
    const at = text.indexOf(`{"OMO":${JSON.stringify(id)}`);
    if (at < 0) continue;
    const next = text.indexOf(',{"OMO":"', at + 1), end = next < 0 ? text.lastIndexOf("}") + 1 : next;
    const row = text.slice(at, end);
    try { if (JSON.parse(row).OMO === id) out.push(row); } catch { /* not a clean row: leave it out */ }
  }
  return `[${out.join(",")}]`;
}
async function keyOk(request, env) {
  const got = request.headers.get("X-HPD-Key") || "";
  if (!got) return false;
  const want = await statusKey(env?.HPD_PRIVATE_DATA_KEY);
  if (want.length !== 64 || got.length !== 64) return false;
  let diff = 0;
  for (let i = 0; i < 64; i++) diff |= want.charCodeAt(i) ^ got.charCodeAt(i);
  return diff === 0;
}
async function asPrivate(r) {
  const headers = new Headers(r.headers);
  headers.set("Cache-Control", "private, no-cache"); headers.set("Vary", "Cookie, X-HPD-Worker");
  return new Response(r.body, { status: r.status, statusText: r.statusText, headers });
}

export async function guardData(request, env, next, signedIn = signedInOwner) {
  if (!["GET", "HEAD"].includes(request.method)) return new Response(null, { status: 405, headers: HEADERS });
  const passes = request.headers.get("X-HPD-Worker") || "";
  if (passes) {
    if (new URL(request.url).pathname !== LIST) return no();
    const ids = [];
    for (const part of passes.split(",").slice(0, MAX_JOBS)) {
      const [id, pass] = part.trim().split("~");
      if (id && pass && !ids.includes(id) && (await checkPass(env, id, pass).catch(() => false))) ids.push(id);
    }
    if (!ids.length) return no();
    const clean = new Headers(request.headers);
    for (const h of ["If-None-Match", "If-Modified-Since", "Range"]) clean.delete(h);
    const r = await next(new Request(request, { headers: clean }));
    return r.ok ? new Response(cutRows(await r.text(), ids), { status: 200, headers: HEADERS }) : asPrivate(r);
  }
  if ((await signedIn(request, env).catch(() => false)) || (await keyOk(request, env))) return asPrivate(await next());
  return no();
}

// The older /jobs and /alerts pages are built with the whole job list inside them (address, scope, price), so the page
// itself needs the same door. A stranger is sent to the map, which shows the sign-in screen.
export async function guardPage(request, env, next, signedIn = signedInOwner) {
  if (!["GET", "HEAD"].includes(request.method)) return new Response(null, { status: 405, headers: HEADERS });
  if ((await signedIn(request, env).catch(() => false)) || (await keyOk(request, env))) return asPrivate(await next());
  const page = (request.headers.get("Accept") || "").includes("text/html") && !/\.\w+$/.test(new URL(request.url).pathname);
  return page ? new Response(null, { status: 302, headers: { Location: "/map/", "Cache-Control": "private, no-store", Vary: "Cookie" } }) : no();
}
