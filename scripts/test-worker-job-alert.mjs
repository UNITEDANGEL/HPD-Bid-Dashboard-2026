// 🔔 13 Dec plan item 4: when the boss sends the worker a job (WorkerSentAt), the worker's own phone (role "worker",
// turned on from his My jobs icon) rings; the boss's phones never get that alert, and the worker's phone gets nothing else.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { handlePushSubscribe } from "../server/drive-packages.mjs";
import { alertFor, workerClockAlerts, workerJobAlerts } from "./send-push.mjs";

const now = Date.parse("2026-12-15T15:00:00Z");
const records = {
  ER09354: { WorkerSentAt: "2026-12-15T14:50:00Z" },
  "er07755 ": { WorkerSentAt: "2026-12-15T14:00:00.000Z" },
  ER01111: { WorkerSentAt: "2026-12-15T09:00:00Z" }, // 6 hours ago: too old to ring
  ER02222: { Status: "Won" }, // never sent
  "CHANGE-REQUEST-1": { WorkerSentAt: "2026-12-15T14:50:00Z" }, // not a job
};
const alerts = workerJobAlerts(records, now);
assert.deepEqual(alerts.map((a) => a.tag).sort(), ["wj-ER07755", "wj-ER09354"]);
const a = alerts.find((x) => x.tag === "wj-ER09354");
assert.equal(a.for, "worker");
assert.match(a.title, /New job · ER09354/);
assert.equal(a.url, "/worker/?new=ER09354");
assert.ok(!/\d{7,}/.test(a.body + a.title), "no phone numbers in the alert");
// Sending the same job again (new WorkerSentAt) rings again; the same send rings once (same key).
assert.equal(workerJobAlerts(records, now)[0].key, workerJobAlerts(records, now)[0].key);
assert.notEqual(workerJobAlerts({ ER09354: { WorkerSentAt: "2026-12-15T14:55:00Z" } }, now)[0].key, a.key);

// Who gets what.
const ownerAlert = workerClockAlerts({ ER09354: { WorkerClockAt: "2026-12-15T14:58:00Z", WorkerClockKind: "in" } }, now)[0];
assert.ok(ownerAlert, "a boss alert to compare");
assert.equal(alertFor(a, { role: "worker" }), true, "the worker's phone gets his new job");
assert.equal(alertFor(a, { role: "" }), false, "the boss's phone doesn't");
assert.equal(alertFor(ownerAlert, { role: "worker" }), false, "the worker's phone gets no boss alerts");
assert.equal(alertFor(ownerAlert, { role: "" }), true);

// The server keeps the worker's phone as role "worker"; a signed-in (boss) phone is always "owner".
const key = crypto.randomBytes(32);
const env = { HPD_PRIVATE_DATA_KEY: key.toString("base64") };
const posted = [];
const fetcher = async (url, opts) => { posted.push(JSON.parse(opts.body)); return Response.json({ ok: true }); };
const sub = { endpoint: "https://web.push.apple.com/QGx1Y2FzLXRlc3QtZW5kcG9pbnQ", keys: { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM", auth: "tBHItJI5svbpez7KI4CCXg" } };
const call = (body, signedIn = false) => handlePushSubscribe(new Request("https://app.example.test/api/drive/push-subscribe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), env, fetcher, signedIn);
assert.equal((await (await call({ subscription: sub, device: "iPhone", role: "worker" })).json()).role, "worker");
assert.equal(posted.at(-1).patch.role, "worker");
assert.equal((await (await call({ subscription: sub, device: "iPhone", role: "worker" }, true)).json()).role, "owner", "signed in = the boss");
assert.equal((await (await call({ subscription: sub, device: "iPhone" })).json()).role, "owner");
assert.equal((await (await call({ subscription: sub, role: "admin" })).json()).role, "owner", "only worker or owner");

console.log("worker new-job alert: ok");
