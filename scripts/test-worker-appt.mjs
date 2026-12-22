// 📅 22 Dec: the worker's appointment: his chat line reads back the same, the shared entry gets only day / time / state (no
// note, no tenant), and the owner's app saves it once as the job's appointment.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { workerApptStamp, stampWorkerAppt } from "../server/worker-uploads.mjs";
const lib = path.join(path.dirname(fileURLToPath(import.meta.url)), "../lib");
const load = (file) => { const m = { exports: {} }; new Function("module", "exports", "require", ts.transpileModule(fs.readFileSync(path.join(lib, `${file}.ts`), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText)(m, m.exports, (n) => load(n.replace("./", ""))); return m.exports; };
const { workerApptText, workerApptOf, pendingWorkerAppt, hourLater, workerNoteText } = load("worker-appt");
const { workerMoves } = load("worker-live");

for (const [start, end, state, note] of [["10:00", "11:00", "confirmed", "Home after 3. Note: call Maria"], ["12:00", "13:00", "requested", ""], ["00:30", "01:30", "cancelled", "x"], ["11:30", "12:30", "confirmed", ""]]) {
  const a = { date: "2026-12-24", start, end, state, note };
  const line = workerApptText("ER00108", a);
  assert.deepEqual(workerApptOf(line), a, line);
  assert.equal(workerApptStamp(line), `2026-12-24 ${start}-${end} ${state}`);
}
assert.equal(workerApptText("ER00108", { date: "2026-12-24", start: "10:00", end: "11:00", state: "confirmed", note: "" }), "📅 HPD job ER00108 · Appointment confirmed: Thu 12/24/2026, 10:00 AM to 11:00 AM.");
assert.equal(workerApptOf("see you at the appointment"), null);
assert.equal(workerApptStamp(workerNoteText("ER00108", "ring the bell")), "");
assert.equal(hourLater("23:15"), "23:59");

const sent = [];
await stampWorkerAppt({}, async (url, init) => { sent.push(init.body); return { ok: true }; }, "ER00108", workerApptStamp(workerApptText("ER00108", { date: "2026-12-24", start: "10:00", end: "11:00", state: "confirmed", note: "call Maria 718-555-0100" })), "2026-12-22T15:00:00.000Z");
assert.deepEqual(JSON.parse(sent[0]), { key: "ER00108", merge: true, patch: { WorkerAppt: "2026-12-24 10:00-11:00 confirmed", WorkerApptAt: "2026-12-22T15:00:00.000Z" } });
assert.doesNotMatch(sent[0], /Maria|555/, "the note and the tenant never go on the shared entry");

const job = { OMO: "ER00108", WorkerAppt: "2026-12-24 10:00-11:00 confirmed", WorkerApptAt: "2026-12-22T15:00:00.000Z" };
const p = pendingWorkerAppt(job);
assert.equal(p.patch.Appointment.date, "2026-12-24"); assert.equal(p.patch.FieldOutcome, "APPOINTMENT_CONFIRMED");
assert.equal(pendingWorkerAppt({ ...job, ...p.patch }), null, "saved once");
assert.equal(pendingWorkerAppt({ ...job, Appointment: { contact: "Ana", phone: "1" } }).appt.contact, "Ana", "your contact stays");
assert.equal(pendingWorkerAppt({ ...job, WorkerAppt: "2026-12-01 10:00-11:00 confirmed" }).patch.Appointment, undefined, "a past day is only marked as seen");

const mv = workerMoves({ msgs: [{ at: "2026-12-22T15:00:00Z", from: "worker", text: workerApptText("ER00108", { date: "2026-12-24", start: "10:00", end: "11:00", state: "confirmed", note: "ring the bell" }) }] });
assert.match(mv[0].text, /Appointment set: Thu 12\/24 · 10–11 AM, “ring the bell”/);
console.log("PASS worker appointment: chat line reads back, only day / time / state shared, saved once on the owner's job, note shows in his moves");
