// 30 Nov ideas: 📄 best photos for the AFFIDAVIT, ⏱ worker hours + 🧾 finished report, 🗣 Spanish worker page,
// 🔔 clock alerts. Plain functions, no network.
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ts from "typescript";
import { forgotClockOut, workerClockAlerts } from "./send-push.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hpd-wbt-"));
const load = async (name) => {
  fs.writeFileSync(path.join(dir, `${name}.mjs`), ts.transpileModule(fs.readFileSync(`lib/${name}.ts`, "utf8"), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText);
  return import(pathToFileURL(path.join(dir, `${name}.mjs`)).href);
};

// 📄 Room by room (Before, then After), 👍 first; "Only 👍" drops the rest of a picked room, never videos or unpicked rooms.
const { bestPhotos, roomOf } = await load("best-photos");
assert.equal(roomOf("KITCHEN · Apt 3B"), "kitchen");
const m = (id, kind, room, min, type = "image") => ({ id, kind, mediaType: type, location: `${room} · Apt 3B`, capturedAt: new Date(Date.UTC(2026, 10, 30, 14, min)).toISOString() });
const rows = [m("a1", "after", "KITCHEN", 50), m("b1", "before", "KITCHEN", 1), m("b2", "before", "KITCHEN", 2), m("b3", "before", "BATHROOM", 3), m("v1", "before", "KITCHEN", 4, "video"), m("b4", "before", "KITCHEN", 5), m("a2", "after", "BATHROOM", 51)];
const good = new Set([rows[5].capturedAt]); // b4 👍
assert.deepEqual(bestPhotos(rows, good).map((r) => r.id), ["b4", "b1", "b2", "v1", "b3", "a1", "a2"], "Before first, kitchen (first room) then bathroom, 👍 first");
assert.deepEqual(bestPhotos(rows, good, true).map((r) => r.id), ["b4", "v1", "b3", "a1", "a2"], "only 👍: kitchen before keeps b4 + the video; bathroom (no 👍) keeps all");
assert.equal(bestPhotos(rows, new Set(), true).length, rows.length, "no 👍 at all: everything stays");

// ⏱ Shifts: in → out same day; a forgotten clock out isn't paid; today's open one is "still on site".
const { workerShifts, hoursSheet, weekOf, finishedReport, hoursText, dayInWords, atBuildingLine } = await load("worker-hours");
const now = Date.parse("2026-11-30T20:00:00Z"); // Monday 3 PM NY
const t = (d, hh, mm = 0) => new Date(Date.UTC(2026, 10, d, hh + 5, mm)).toISOString(); // NY time (EST)
const shifts = workerShifts([
  { job: "ER09354", clocks: [{ at: t(24, 9), kind: "in", dist: 20 }, { at: t(24, 13, 30), kind: "out" }, { at: t(25, 8), kind: "in" }] },
  { job: "ER07610", clocks: [{ at: t(26, 10), kind: "in", dist: 900 }, { at: t(26, 12, 15), kind: "out" }, { at: t(30, 9), kind: "in" }] },
], now);
assert.deepEqual(shifts.map((s) => [s.job, s.day, s.minutes, s.open, s.far]), [
  ["ER09354", "2026-11-24", 270, false, false],
  ["ER09354", "2026-11-25", 0, false, false],
  ["ER07610", "2026-11-26", 135, false, true],
  ["ER07610", "2026-11-30", 0, true, false],
]);
assert.deepEqual(weekOf(now), { from: "2026-11-30", to: "2026-12-06" });
assert.deepEqual(weekOf(now, 1), { from: "2026-11-23", to: "2026-11-29" });
const last = hoursSheet(shifts, weekOf(now, 1));
assert.equal(last.rows.length, 3);
assert.equal(last.total, 405);
assert.equal(hoursText(405), "6 h 45 m");
assert.match(last.text, /Tue, 11\/24 · ER09354 · 9:00 AM → 1:30 PM · 4 h 30 m/);
assert.ok(last.text.includes("Wed, 11/25 · ER09354 · 8:00 AM → no clock out"+String.fromCharCode(10)));
assert.match(last.text, /Total: 6 h 45 m$/);
assert.equal(last.csv.split("\n")[0], "Day,Job,In,Out,Hours");
assert.match(last.csv, /"Total","","","","6.75"$/);
assert.match(hoursSheet(shifts, weekOf(now)).text, /still on site/);

// 🕘 9 Dec plan: his day in words: today only, in order, with the address; the open one reads "on site now".
const day = dayInWords(shifts, now, (j) => (j === "ER07610" ? "2110 Westbury Ct" : ""));
assert.equal(day.rows.length, 1);
assert.equal(day.line(day.rows[0]), "9:00 AM–on site now · ER07610 · 2110 Westbury Ct");
assert.equal(day.text, "Your worker today: 1 job\nNOW".replace("NOW", "9:00 AM–on site now · ER07610 · 2110 Westbury Ct"));
const day2 = dayInWords(shifts, Date.parse("2026-11-24T22:00:00Z"));
assert.equal(day2.text, "Your worker today: 1 job, 4 h 30 m\n9:00 AM–1:30 PM · ER09354 · 4 h 30 m");
assert.equal(dayInWords(shifts, Date.parse("2026-11-28T15:00:00Z")).text, "");
// ⏱ Time at the building vs clocked in (plan 9 Dec).
assert.equal(atBuildingLine(120, 110).text, "📍 Phone at the building 1 h 50 m of 2 h 00 m clocked (92%)");
assert.equal(atBuildingLine(120, 60).low, true, "half the time away: warning");
assert.match(atBuildingLine(120, 60).text, /⚠️ less than he clocked/);
assert.equal(atBuildingLine(20, 5).low, false, "under 30 min clocked: no warning yet");
assert.equal(atBuildingLine(90, 200).near, 90, "never more than he clocked");
assert.equal(atBuildingLine(0, 10), null, "not clocked: no line");
assert.equal(atBuildingLine(60, undefined), null, "no phone spots: no line");
// 🧾 Finished report: rooms with both sides, counts, 👍, hours, Drive folder.
const rep = finishedReport("ER09354", [{ side: "before", where: "Kitchen" }, { side: "after", where: "Kitchen", ok: true }, { side: "before", where: "Bathroom" }], [{ at: t(24, 9), kind: "in" }, { at: t(24, 13, 30), kind: "out" }], "FOLDER1234567", now);
assert.equal(rep.rooms.filter((r) => r.both).length, 1);
assert.equal(rep.before, 2); assert.equal(rep.after, 1); assert.equal(rep.good, 1); assert.equal(rep.minutes, 270);
assert.equal(rep.text, "🧾 ER09354 finished\nRooms: 1 of 2 with before and after (✅ Kitchen 1/1, ⚠️ Bathroom 1/0)\nPhotos: 2 before · 1 after · 👍 1\nHours on site: 4 h 30 m\nDrive folder: https://drive.google.com/drive/folders/FOLDER1234567");

// 🗣 Every t("…") phrase on the worker page has a Spanish line.
const { makeT, ES_KEYS } = await load("worker-lang");
const page = fs.readFileSync("app/worker/page.tsx", "utf8");
const used = [...page.matchAll(/\bt\("([^"]*)"\)/g)].map((x) => x[1].split(String.fromCharCode(92, 39)).join("'"));
const ternary = [...page.matchAll(/\bt\([^()"]*\?\s*"([^"]+)"\s*:\s*"([^"]+)"\)/g)].flatMap((x) => [x[1], x[2]]);
const missing = [...used, ...ternary].filter((s) => !ES_KEYS.includes(s));
assert.deepEqual(missing, [], "Spanish missing for these");
assert.ok(used.length > 40, `many phrases translated (${used.length})`);
assert.equal(makeT("es")("✅ Job done"), "✅ Trabajo terminado");
const { WORKER_OUTCOMES } = await load("worker-outcome");
for (const o of WORKER_OUTCOMES) assert.ok(ES_KEYS.includes(o.label), `Spanish for the "${o.label}" button`);
assert.equal(makeT("en")("✅ Job done"), "✅ Job done");
assert.equal(makeT("es")("Something new"), "Something new", "unknown text stays English");
for (const r of ["Too dark: turn the lights on or use the flash, then retake.", "Too bright: move away from the light, then retake.", "Blurry: hold the phone still, then retake."]) {
  assert.notEqual(makeT("es")(r.replace(/, then retake\.$/, ".")), r.replace(/, then retake\.$/, "."), `photo check reason in Spanish: ${r}`);
}

// 🔔 Alerts: last 3 hours only; far shows the distance; done says the report is on the card.
const at = (min) => new Date(now - min * 60000).toISOString();
const al = workerClockAlerts({ ER09354: { WorkerClockAt: at(5), WorkerClockKind: "in", WorkerClockFar: 0 }, ER07610: { WorkerClockAt: at(30), WorkerClockKind: "out", WorkerClockFar: 2400 }, ER01111: { WorkerClockAt: at(20), WorkerClockKind: "done" }, ER02222: { WorkerClockAt: at(200), WorkerClockKind: "in" }, "HANDLED-ER1": { WorkerClockAt: at(1) } }, now);
assert.deepEqual(al.map((a) => a.title), ["🟢 Worker clocked in · ER09354", "🔴 Worker clocked out · ER07610", "✅ Worker finished · ER01111"]);
assert.equal(al[0].body, "At 2:55 PM.");
assert.equal(al[1].body, "At 2:30 PM · ⚠️ 1.5 miles from the building.");
assert.match(al[2].body, /finished report/);
assert.equal(al[0].url, "/map/?view=all&map=1&omo=ER09354");
assert.notEqual(al[0].key, workerClockAlerts({ ER09354: { WorkerClockAt: at(4), WorkerClockKind: "in" } }, now)[0].key, "a new clock in is a new alert");
// 🚶 Left while clocked in (plan 6 Dec item 6): one alert per WorkerAwayAt; none after a later clock out.
const aw = workerClockAlerts({ ER09354: { WorkerClockAt: at(240), WorkerClockKind: "in", WorkerAwayAt: at(3), WorkerAwayFar: 1500 }, ER07610: { WorkerClockAt: at(2), WorkerClockKind: "out", WorkerAwayAt: at(10), WorkerAwayFar: 900 }, ER01111: { WorkerClockAt: at(60), WorkerClockKind: "in", WorkerAwayAt: at(30), WorkerAwayFar: 700 } }, now).filter((a) => a.tag.startsWith("wa-"));
assert.deepEqual(aw.map((a) => a.title), ["🚶 Worker left the building · ER09354", "🚶 Worker left the building · ER01111"], "clocked in 4 h ago still alerts; clocked out after: none");
assert.equal(aw[0].body, "At 2:57 PM his phone was 0.9 miles from the building and he is still clocked in. Open the job to see the 👷 dot.");
assert.match(aw[1].body, /700 m from the building/);
assert.equal(aw[0].url, "/map/?view=all&map=1&omo=ER09354");
assert.equal(aw[0].key, workerClockAlerts({ ER09354: { WorkerClockAt: at(240), WorkerClockKind: "in", WorkerAwayAt: at(3), WorkerAwayFar: 1500 } }, now).find((a) => a.tag === "wa-ER09354").key, "same away: same key, sent once");
// 📷 No before photo yet (plan 9 Dec item 12): clocked in 20+ min, still in, no photo since: one alert per clock in.
const nb = (r) => workerClockAlerts(r, now).filter((a) => a.tag.startsWith("nb-"));
const nbAll = nb({ ER09354: { WorkerClockAt: at(25), WorkerClockKind: "in" }, ER07610: { WorkerClockAt: at(10), WorkerClockKind: "in" }, ER01111: { WorkerClockAt: at(40), WorkerClockKind: "in", WorkerNewAt: at(30) }, ER02222: { WorkerClockAt: at(40), WorkerClockKind: "out" }, ER03333: { WorkerClockAt: at(200), WorkerClockKind: "in" }, ER04444: { WorkerClockAt: at(30), WorkerClockKind: "in", WorkerNewAt: at(300) } });
assert.deepEqual(nbAll.map((a) => a.title), ["📷 No before photo yet · ER09354", "📷 No before photo yet · ER04444"], "20+ min in with no photo since the clock in; a photo from before the clock in doesn't count");
assert.equal(nbAll[0].body, "Your worker clocked in 25 min ago and no before photo came in. Ask him to take it before he starts.");
assert.equal(nbAll[0].url, "/map/?view=all&map=1&omo=ER09354");
assert.equal(workerClockAlerts({ ER09354: { WorkerClockAt: at(25), WorkerClockKind: "in" } }, now + 30 * 60000).find((a) => a.tag === "nb-ER09354").key, nbAll[0].key, "same clock in, next run: same key, sent once");
// 🌙 Forgot to clock out (11 Dec): 6 PM NY the same day, or 10+ hours; none at 3 PM, none after a clock out.
const six = Date.parse("2026-11-30T23:05:00Z"); // Monday 6:05 PM NY
const fo = (r, t) => workerClockAlerts(r, t).filter((a) => a.tag.startsWith("fo-"));
assert.equal(fo({ ER09354: { WorkerClockAt: at(300), WorkerClockKind: "in" } }, now).length, 0, "3 PM, 5 h in: no alert yet");
const fo6 = fo({ ER09354: { WorkerClockAt: at(300), WorkerClockKind: "in" }, ER07610: { WorkerClockAt: at(300), WorkerClockKind: "out" } }, six);
assert.deepEqual(fo6.map((a) => a.title), ["🌙 Worker is still clocked in · ER09354"]);
assert.equal(fo6[0].body, "He clocked in at 10:00 AM and never clocked out. Call him, or his hours will keep counting.");
assert.equal(fo({ ER09354: { WorkerClockAt: at(300), WorkerClockKind: "in" } }, six + 3600000)[0].key, fo6[0].key, "same clock in: same key, sent once");
assert.equal(forgotClockOut(Date.parse("2026-11-30T13:00:00Z"), Date.parse("2026-11-30T23:30:00Z")), true, "10 h in");
assert.equal(forgotClockOut(Date.parse("2026-11-30T22:30:00Z"), Date.parse("2026-11-30T23:30:00Z")), true, "6:30 PM same day");
assert.equal(forgotClockOut(Date.parse("2026-11-30T19:00:00Z"), Date.parse("2026-11-30T22:30:00Z")), false, "5:30 PM: not yet");
// 👀 Opened the link (11 Dec): one alert per job per day.
const wo = (r, t) => workerClockAlerts(r, t).filter((a) => a.tag.startsWith("wo-"));
const wo1 = wo({ ER09354: { WorkerOpenAt: at(10) } }, now);
assert.deepEqual(wo1.map((a) => [a.title, a.body]), [["👀 Worker opened the job link · ER09354", "At 2:50 PM on his phone."]]);
assert.equal(wo({ ER09354: { WorkerOpenAt: at(2) } }, now)[0].key, wo1[0].key, "opened again the same day: same key, no new alert");
assert.equal(wo({ ER09354: { WorkerOpenAt: at(300) } }, now).length, 0, "old open: no alert");
// 🚪 Plan item 22: Clock out anyway with a place still missing its after photo: the alert names it.
const lw = workerClockAlerts({ ER09354: { WorkerClockAt: at(5), WorkerClockKind: "out", WorkerClockFar: 0, WorkerClockLeft: "Public hallway floor · #3 Hopper door" }, ER07610: { WorkerClockAt: at(5), WorkerClockKind: "in", WorkerClockLeft: "" } }, now);
assert.deepEqual(lw.map((a) => a.title), ["🚪 Left without an after photo · ER09354", "🟢 Worker clocked in · ER07610"]);
assert.equal(lw[0].body, "At 2:55 PM he clocked out with no after photo for: Public hallway floor · #3 Hopper door. Call him before he drives away.");
console.log("worker boss tools ok");
