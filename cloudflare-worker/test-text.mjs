// 1 Dec: /overrides passes the store's text through (no parse / pretty print: error 1102, Worker CPU limit) and a save shows on the next read.
import assert from "node:assert/strict";
import worker, { OverrideStore } from "./src/index.js";
const rows = new Map([["__seeded_from_kv__", "x"], ["ER00001", { OMO: "ER00001" }]]);
const storage = { async get(k) { return rows.get(k); }, async put(k, v) { if (typeof k === "object") for (const [a, b] of Object.entries(k)) rows.set(a, b); else rows.set(k, v); }, async delete(k) { rows.delete(k); }, async list() { return new Map(rows); } };
const env = { HPD_STATUS_OVERRIDES: { async get() { return null; }, async list() { return { keys: [], list_complete: true }; }, async put() {} } };
let made = 0;
const inst = new OverrideStore({ storage }, env);
const orig = JSON.stringify; JSON.stringify = (...a) => { if (a[0] && a[0].ER00001) made++; return orig(...a); };
env.STORE = { idFromName: () => "all", get: () => ({ fetch: (u, init) => inst.fetch(new Request(u, init)) }) };
const read = async () => { const r = await worker.fetch(new Request("https://w/overrides"), env); assert.equal(r.headers.get("Content-Type"), "application/json"); return JSON.parse(await r.text()); };
let r = await read(); assert.equal(r.ok, true); assert.ok(r.overrides.ER00001);
await read(); await read();
assert.equal(made, 1, "the list is made into text once for 3 reads");
await worker.fetch(new Request("https://w/override", { method: "POST", headers: { "Content-Type": "application/json" }, body: orig({ key: "ER00002", patch: { FieldOutcome: "DONE" } }) }), env);
r = await read();
assert.equal(r.overrides.ER00002.FieldOutcome, "DONE", "a save shows on the very next read, cache or not");
assert.ok(!("__seeded_from_kv__" in r.overrides));
console.log("status worker text pass-through ok");
