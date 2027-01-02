// 🔒 The job list: nothing for a stranger, everything for the signed-in owner, his own jobs for the worker.
import assert from "node:assert/strict";
import fs from "node:fs";
import { cutRows, guardData } from "../server/data-door.mjs";
import { statusKey } from "../server/status-gate.mjs";
import { makePass } from "../server/worker-uploads.mjs";
const PRIVATE = Buffer.alloc(32, 7).toString("base64"), env = { HPD_PRIVATE_DATA_KEY: PRIVATE, HPD_DRIVE_ENCRYPTION_KEY: PRIVATE }, SITE = "https://hpd-bid-dashboard-2026.pages.dev";
const text = fs.readFileSync(new URL("../public/data/COA_Fetcher_2026.json", import.meta.url), "utf8"), rows = JSON.parse(text);
const a = rows[0].OMO, b = rows[rows.length - 1].OMO, c = rows[Math.floor(rows.length / 2)].OMO;
let passed = 0;
const next = async () => { passed++; return new Response(text, { headers: { "Cache-Control": "public, max-age=60", ETag: '"x"' } }); };
const ask = (path, headers = {}, who = false, method = "GET") => guardData(new Request(`${SITE}${path}`, { headers, method }), env, next, async () => who);
for (const f of fs.readdirSync(new URL("../public/data", import.meta.url))) { const r = await ask(`/data/${f}`); assert.equal(r.status, 401, f); assert.match(r.headers.get("cache-control"), /no-store/); }
assert.equal((await ask("/data/COA_Fetcher_2026.json", { "X-HPD-Key": "0".repeat(64) })).status, 401);
assert.equal((await guardData(new Request(`${SITE}/data/x.json`, { headers: { "X-HPD-Key": "" } }), {}, next, async () => false)).status, 401);
assert.equal((await guardData(new Request(`${SITE}/data/x.json`), env, next, async () => { throw new Error("busy"); })).status, 401);
assert.equal(passed, 0, "nothing was even read for a stranger");
const own = await ask("/data/COA_Fetcher_2026.json", {}, true); assert.equal(own.status, 200); assert.equal((await own.json()).length, rows.length); assert.match(own.headers.get("cache-control"), /private/);
assert.equal((await ask("/data/COA_Fetcher_2026.json", { "X-HPD-Key": await statusKey(PRIVATE) })).status, 200);
assert.equal((await ask("/data/x.json", {}, true, "POST")).status, 405);
// every row can be cut out whole
for (const r of rows) assert.deepEqual(JSON.parse(cutRows(text, [r.OMO]))[0], rows.find((x) => x.OMO === r.OMO));
const pa = await makePass(env, a), pb = await makePass(env, b);
const two = await ask("/data/COA_Fetcher_2026.json", { "X-HPD-Worker": `${a}~${pa},${b}~${pb},${c}~${pa},${c}~` });
assert.deepEqual((await two.json()).map((x) => x.OMO), [a, b], "only the jobs whose pass is good"); assert.match(two.headers.get("cache-control"), /no-store/);
assert.equal((await ask("/data/COA_Fetcher_2026.json", { "X-HPD-Worker": `${c}~${pa}` })).status, 401);
for (const f of ["search-index.json", "pip_payments.json", "COA_Fetcher_2026.csv"]) assert.equal((await ask(`/data/${f}`, { "X-HPD-Worker": `${a}~${pa}` })).status, 401, `worker: ${f}`);
const t0 = performance.now(); for (let i = 0; i < 20; i++) cutRows(text, [a, b, c]); const ms = (performance.now() - t0) / 20; assert.ok(ms < 6, `cutting 3 jobs took ${ms.toFixed(1)} ms`);
// /jobs and /alerts pages
{
  const { guardPage } = await import("../server/data-door.mjs");
  const ok = async () => new Response("<h1>ER10659 1184 60 STREET</h1>", { headers: { "Content-Type": "text/html" } });
  const ask = (path, who, accept = "text/html") => guardPage(new Request(`https://x.test${path}`, { headers: { Accept: accept } }), {}, ok, who);
  const out = await ask("/jobs/ER10659/", async () => false);
  assert.equal(out.status, 302); assert.equal(out.headers.get("Location"), "/map/"); assert.equal(await out.text(), "");
  for (const p of ["/jobs/index.txt", "/jobs/ER10659/index.html", "/alerts/index.txt"]) assert.equal((await ask(p, async () => false)).status, 401, p);
  assert.equal((await ask("/jobs/", async () => { throw new Error("busy"); })).status, 302);
  const mine = await ask("/jobs/ER10659/", async () => true);
  assert.equal(mine.status, 200); assert.match(await mine.text(), /ER10659/); assert.match(mine.headers.get("Cache-Control"), /private/);
}
console.log(`PASS the job list's door (${rows.length} jobs, ${ms.toFixed(2)} ms to cut)`);
