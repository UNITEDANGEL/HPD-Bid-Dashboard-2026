// 🔒 The lock end to end: the real status server behind the real /api/status, with the real key.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import worker from "../cloudflare-worker/src/index.js";
import { guard, handleStatus, statusKey, withStatusKey } from "../server/status-gate.mjs";
import * as uploads from "../server/worker-uploads.mjs";

const PRIVATE = Buffer.alloc(32, 7).toString("base64"), SITE = "https://hpd-bid-dashboard-2026.pages.dev", SERVER = "https://hpd-status-worker.uac525.workers.dev";
const kv = new Map();
const KV = { get: async (k, t) => { const v = kv.get(k); return v === undefined ? null : t === "json" ? JSON.parse(v) : v; }, put: async (k, v) => void kv.set(k, v), delete: async (k) => void kv.delete(k), list: async ({ prefix = "" } = {}) => ({ keys: [...kv.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }) };
const server = (LOCK, STATUS_KEY) => ({ HPD_STATUS_OVERRIDES: KV, LOCK, STATUS_KEY, OVERRIDES_CACHE_MS: "0" });
const key = await statusKey(PRIVATE);
assert.match(key, /^[0-9a-f]{64}$/); assert.ok(!key.includes(PRIVATE)); assert.equal(await statusKey(` ${PRIVATE}\n`), key); assert.equal(await statusKey(""), "");
let sEnv = server("1", key);
const net = async (u, o) => worker.fetch(new Request(u, o), sEnv);
const hit = (path, o) => net(`${SERVER}${path}`, o);
const save = { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: "ER00001", patch: { step: "x" } }) };

// 1. A stranger with the address: nothing to read, change or delete.
for (const [p, o] of [["/overrides"], ["/push-subs"], ["/push-sub?id=PUSH-0123456789abcdef"], ["/sync"], ["/override", save], ["/override?key=ER00001", { method: "DELETE" }], ["/overrides", { headers: { "X-HPD-Key": "wrong" } }], ["/overrides", { headers: { "X-HPD-Key": "" } }]]) assert.equal((await hit(p, o)).status, 401, `${o?.method || "GET"} ${p} is shut`);
assert.equal(kv.size, 0); assert.equal((await hit("/health")).status, 200);
// Locked with no key set up: closed, never open. Watch: open as before.
sEnv = server("1", ""); assert.equal((await hit("/overrides", { headers: { "X-HPD-Key": "" } })).status, 401);
const log = console.log; console.log = () => {}; sEnv = server("0", key); assert.equal((await hit("/override", save)).status, 200); console.log = log; sEnv = server("1", key);

// 2. The owner, signed in: reads, saves, deletes as before. Not signed in, or from another site: no.
const env = { HPD_PRIVATE_DATA_KEY: PRIVATE, HPD_DRIVE_ENCRYPTION_KEY: PRIVATE };
const yes = async () => true, no = async () => false;
const ask = (path, o = {}, who = yes) => handleStatus(new Request(`${SITE}/api/status${path}`, o), env, net, who);
const mine = { ...save, headers: { ...save.headers, Origin: SITE } };
assert.equal((await ask("/override", mine)).status, 200);
const all = await ask("/overrides"); assert.equal((await all.json()).overrides.ER00001.step, "x"); assert.match(all.headers.get("cache-control"), /no-store/);
for (const [p, o] of [["/overrides"], ["/push-subs"], ["/override", mine], ["/override?key=ER00001", { method: "DELETE", headers: { Origin: SITE } }]]) assert.equal((await ask(p, o, no)).status, 401, `signed out: ${p}`);
assert.equal((await ask("/override", { ...save, headers: { ...save.headers, Origin: "https://evil.example" } })).status, 403);
assert.equal((await ask("/override", save)).status, 403);
assert.equal((await ask("/override?key=ER00001", { method: "DELETE", headers: { Origin: SITE } })).status, 200);
assert.equal((await ask("/../health")).status >= 400, true); assert.equal((await ask("/anything")).status, 404);
assert.equal((await handleStatus(new Request(`${SITE}/api/status/overrides`), {}, net, yes)).status, 503);
// A phone asks about its own alerts without signing in; no other entry.
assert.equal((await ask("/push-sub?id=PUSH-0123456789abcdef", {}, no)).status, 200); assert.equal((await ask("/push-sub?id=ER00001", {}, no)).status, 401);

// 3. The worker's link: only his own job's sizes.
const make = uploads.makePass || uploads.workerPass || uploads.newPass || uploads.passFor;
assert.ok(make, "the pass maker");
const made = await make(env, "ER00001"), pass = typeof made === "string" ? made : made.pass;
kv.clear(); for (const k of ["MEASURED-ER00001", "MEASURED-ER00002", "ER00001"]) await hit("/override", { method: "POST", headers: { "Content-Type": "application/json", "X-HPD-Key": key }, body: JSON.stringify({ key: k, patch: { sizes: { a: 1 } } }) });
const w = await ask(`/mine/overrides?job=ER00001&pass=${pass}`, {}, no); assert.equal(w.status, 200); assert.deepEqual(Object.keys((await w.json()).overrides), ["MEASURED-ER00001"]);
assert.equal((await ask(`/mine/overrides?job=ER00002&pass=${pass}`, {}, no)).status, 401); assert.equal((await ask("/mine/overrides?job=ER00001&pass=", {}, no)).status, 401);

// 4. The key goes to the status server only.
const seen = []; const spy = withStatusKey(env, async (u, o) => { seen.push([String(u), new Headers(o?.headers).get("X-HPD-Key")]); return new Response("{}"); });
await spy(`${SERVER}/overrides`); await spy("https://oauth2.googleapis.com/token"); await spy(`${SERVER}.evil.example/overrides`); await spy("https://evil.example/?u=hpd-status-worker.uac525.workers.dev");
assert.deepEqual(seen.map((x) => x[1]), [key, null, null, null]);

// 5. The front door: the fetcher, the AI and the settings check are the owner's.
const door = (p, o = {}, who = no) => guard(new Request(`${SITE}${p}`, o), env, who);
for (const p of ["/api/run-fetcher", "/api/fetcher/status", "/api/automation/runs", "/api/automation/files/a.pdf", "/api/env-check", "/api/photo-look", "/api/RUN-FETCHER", "/api/run%2Dfetcher", "/api//run-fetcher"]) assert.equal((await door(p))?.status, 401, p);
assert.equal((await door("/api/run-fetcher", { method: "POST", headers: { Origin: "https://evil.example" } }, yes)).status, 403);
assert.equal(await door("/api/run-fetcher", { method: "POST", headers: { Origin: SITE } }, yes), null);
for (const p of ["/api/drive/worker-chat", "/api/private/tenants", "/api/sms-inbound", "/api/appointment-calendar", "/api/status/overrides"]) assert.equal(await door(p), null, `${p} has its own check`);

// 6. Python makes the same key.
const py = execFileSync(process.platform === "win32" ? "python" : "python3", ["-c", "import sys;sys.path.insert(0,'scripts');import check_bid_faxes as c;print(c.UA['X-HPD-Key'])"], { env: { ...process.env, HPD_PRIVATE_DATA_KEY: PRIVATE } }).toString().trim();
assert.equal(py, key);
console.log("PASS the lock: strangers are shut out, the owner and the worker's link work, the key never leaks, reports have it");
