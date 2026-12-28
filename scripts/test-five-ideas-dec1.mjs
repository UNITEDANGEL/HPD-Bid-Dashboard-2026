// 1 Dec "build all 5": 🚗 on my way alert, 🌙 night-before texts + YES / NO, 💵 profit per job, 🖼 before / after side by
// side, 🗺 the worker's day in order. Plain functions, no network (Twilio and the status server are faked).
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ts from "typescript";
import { PDFDocument } from "pdf-lib";
import { nightBeforeTexts, workerClockAlerts } from "./send-push.mjs";

const dir = fs.mkdtempSync(path.join(process.cwd(), "node_modules", ".hpd-dec1-"));
const load = async (name) => {
  const src = fs.readFileSync(`lib/${name}.ts`, "utf8").replace(/from "\.\/([\w-]+)"/g, 'from "./$1.mjs"');
  fs.writeFileSync(path.join(dir, `${name}.mjs`), ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText);
  return import(pathToFileURL(path.join(dir, `${name}.mjs`)).href);
};
await load("job-costs"); await load("best-photos");

// 🗺 Nearest first from where the phone is; finished jobs last; no place: soonest due first; the route link.
await load("building-history");
const { dayOrder, routeUrl, milesText, sameBuilding, groupStops } = await load("worker-route");
const home = { lat: 40.80, lng: -73.95 };
const stops = [
  { id: "FAR", lat: 40.60, lng: -73.95, by: "2026-12-01", address: "1 Far Rd, Brooklyn, 11201" },
  { id: "NEAR", lat: 40.81, lng: -73.95, by: "2026-12-09", address: "2 Near St, Manhattan" },
  { id: "MID", lat: 40.75, lng: -73.95, by: "2026-12-05", address: "3 Mid Ave, Manhattan" },
  { id: "DONE", lat: 40.80, lng: -73.95, finished: true, address: "4 Done Pl" },
  { id: "NOPLACE", by: "2026-12-03", address: "5 Unknown St" },
];
assert.deepEqual(dayOrder(home, stops).map((s) => s.id), ["NEAR", "MID", "FAR", "NOPLACE", "DONE"]);
assert.deepEqual(dayOrder(null, stops).map((s) => s.id), ["FAR", "NOPLACE", "MID", "NEAR", "DONE"], "no place: due soonest first");
// 🌅 28 Dec: a job he left without an after photo goes first, place known or not; a finished one stays last.
const leftFirst = (...ids) => stops.map((s) => ({ ...s, first: ids.includes(s.id) }));
assert.equal(dayOrder(home, leftFirst("FAR"))[0].id, "FAR");
assert.equal(dayOrder(home, leftFirst("NOPLACE"))[0].id, "NOPLACE");
assert.equal(dayOrder(null, leftFirst("NEAR"))[0].id, "NEAR");
assert.equal(dayOrder(home, leftFirst("DONE")).at(-1).id, "DONE");
// 🏢 22 Dec: open jobs in the same building = one stop (AVE = AVENUE; not another borough; not a neighbour; not a finished job).
const twin = { id: "TWIN", lat: 40.81, lng: -73.95, address: "2 NEAR STREET, Manhattan" };
assert.ok(sameBuilding(stops[1], twin));
assert.ok(!sameBuilding(stops[1], { ...twin, address: "4 Near St, Manhattan" }), "next door is another building");
assert.ok(!sameBuilding(stops[1], { ...twin, lat: 40.6 }), "same street name far away");
assert.ok(!sameBuilding({ id: "A", address: "2 Near St, Bronx" }, { id: "B", address: "2 Near St, Brooklyn" }), "two boroughs, no map place");
assert.deepEqual(groupStops([stops[1], stops[2], twin]).map((g) => g.map((s) => s.id)), [["NEAR", "TWIN"], ["MID"]]);
assert.equal(groupStops([stops[1], { ...twin, finished: true }]).length, 2, "a finished job stays alone");
assert.equal(new URL(routeUrl([stops[1], twin, stops[2]])).searchParams.get("waypoints"), "2 Near St, Manhattan, NY", "the route stops there once");
const url = new URL(routeUrl(dayOrder(home, stops)));
assert.equal(url.hostname, "www.google.com");
assert.equal(url.searchParams.get("destination"), "5 Unknown St, NY");
assert.equal(url.searchParams.get("waypoints"), "2 Near St, Manhattan, NY|3 Mid Ave, Manhattan, NY|1 Far Rd, Brooklyn, NY");
assert.ok(!url.searchParams.get("waypoints").includes("Done"), "finished jobs aren't on the route");
assert.equal(milesText(16093.4), "10 mi"); assert.equal(milesText(2414), "1.5 mi");

// 💵 Profit: award − receipts − worker hours × pay; lost money says so; no pay set says so.
const { jobProfit } = await load("job-made");
const p1 = jobProfit({ award: 1200, costs: [{ at: "a", amount: 145.5, what: "paint" }], workerMinutes: 390, rate: 25, closed: false });
assert.equal(p1.profit, 892); assert.equal(p1.labor, 162.5); assert.equal(p1.lost, false);
assert.equal(p1.text, "💵 Profit so far: $892");
assert.equal(p1.detail, "$1,200 award − $145.50 materials − $162.50 worker (6 h 30 m × $25/h)");
const p2 = jobProfit({ award: 300, costs: [{ at: "a", amount: 250, what: "door" }], workerMinutes: 240, rate: 30, closed: true });
assert.equal(p2.profit, -70); assert.equal(p2.lost, true);
assert.equal(p2.text, "💵 Profit: −$70 (lost money)");
assert.match(jobProfit({ award: 500, costs: [], workerMinutes: 90, rate: 0, closed: false }).detail, /worker 1 h 30 m \(set the hourly pay\)/);
assert.equal(jobProfit({ award: 0, costs: [], workerMinutes: 0, rate: 20, closed: false }), null, "no award: nothing to show");

// 🖼 Pairs: per room the 👍 before and 👍 after (else the first); rooms without both are left out; a real PDF page each.
const { beforeAfterPairs, beforeAfterPdf } = await load("before-after-pdf");
const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const at = (m) => new Date(Date.UTC(2026, 11, 1, 14, m)).toISOString();
const rows = [
  { id: "kb1", kind: "before", mediaType: "image", capturedAt: at(1), location: "KITCHEN · Apt 3B", dataUrl: png },
  { id: "kb2", kind: "before", mediaType: "image", capturedAt: at(2), location: "KITCHEN · Apt 3B", dataUrl: png },
  { id: "bb1", kind: "before", mediaType: "image", capturedAt: at(3), location: "BATHROOM · Apt 3B", dataUrl: png },
  { id: "kv", kind: "after", mediaType: "video", capturedAt: at(40), location: "KITCHEN · Apt 3B", dataUrl: "data:video/mp4;base64,AAAA" },
  { id: "ka1", kind: "after", mediaType: "image", capturedAt: at(41), location: "KITCHEN · Apt 3B", dataUrl: png },
  { id: "ka2", kind: "after", mediaType: "image", capturedAt: at(42), location: "KITCHEN · Apt 3B", dataUrl: png },
];
const pairs = beforeAfterPairs(rows, new Set([at(2), at(42)]));
assert.deepEqual(pairs.map((p) => [p.room, p.before.id, p.after.id]), [["KITCHEN", "kb2", "ka2"]], "👍 chosen; bathroom has no After; videos never");
assert.deepEqual(beforeAfterPairs(rows, new Set()).map((p) => [p.before.id, p.after.id]), [["kb1", "ka1"]], "no 👍: the first ones");
const bytes = await beforeAfterPdf(pairs, { jobId: "ER09354", address: "123 Main St 🏠, Bronx" });
const doc = await PDFDocument.load(bytes);
assert.equal(doc.getPageCount(), 1);
assert.deepEqual(doc.getPage(0).getSize(), { width: 792, height: 612 }, "landscape: both photos big");
assert.equal(await beforeAfterPdf([], { jobId: "ER09354" }), null);

// 📷 16 Dec plan: each 🚫 Can't do place's proof photo gets its own page with the place and the reason; a place with both
// a Before and an After was done after all (no page); a place with no photo gets no page.
const { cantDoPhotos } = await load("before-after-pdf");
const { skipsFromNote } = await load("worker-outcome");
const doors = [
  { id: "d9", kind: "before", mediaType: "image", capturedAt: at(5), location: "#9 BULKHEAD DOOR · Building", dataUrl: png },
  { id: "d3b", kind: "before", mediaType: "image", capturedAt: at(6), location: "#3 FRONT DOOR · Building", dataUrl: png },
  { id: "d3a", kind: "after", mediaType: "image", capturedAt: at(50), location: "#3 FRONT DOOR · Building", dataUrl: png },
];
const skips = skipsFromNote("NOT DONE: #9 BULKHEAD DOOR (ALARM ON THE DOOR); #3 Front door (Locked, no key); #10 Roof door (Refused access). Back Monday.");
assert.deepEqual(skips, { "#9 bulkhead door": "ALARM ON THE DOOR", "#3 front door": "Locked, no key", "#10 roof door": "Refused access" }, "read back from the note");
assert.deepEqual(skipsFromNote("All done"), {});
// 🚫 16 Dec plan: the empty "why partial" box fills itself from those places, in a form the photo pages read back.
const { partialReasonFromSkips } = await load("worker-outcome");
const reason = partialReasonFromSkips({ "#9 bulkhead door": "Alarm on the door", "#10 roof door": "" });
assert.equal(reason, "NOT DONE: #9 BULKHEAD DOOR (ALARM ON THE DOOR); #10 ROOF DOOR (NO REASON GIVEN).");
assert.deepEqual(skipsFromNote(reason), { "#9 bulkhead door": "ALARM ON THE DOOR", "#10 roof door": "NO REASON GIVEN" }, "round trip");
assert.equal(partialReasonFromSkips({}), "", "no Can't do places: the box stays empty");
const cant = cantDoPhotos(doors, skips);
assert.deepEqual(cant.map((c) => [c.room, c.reason, c.photo.id]), [["#9 BULKHEAD DOOR", "ALARM ON THE DOOR", "d9"]], "only the place with its proof photo");
const withCant = await PDFDocument.load(await beforeAfterPdf(pairs, { jobId: "ER07755" }, undefined, cant));
assert.equal(withCant.getPageCount(), 2, "side by side + 1 Can't do page");
assert.equal((await PDFDocument.load(await beforeAfterPdf([], { jobId: "ER07755" }, undefined, cant))).getPageCount(), 1, "Can't do alone still makes the PDF");
// 📋 16 Dec plan (item 29): the review screen's 🚫 lines: every place, its reason, photo ✅ / missing / done after all.
const { cantDoLines } = await load("before-after-pdf");
assert.deepEqual(cantDoLines(doors, skips, cant).map((l) => [l.room, l.reason, l.photo, l.done]), [
  ["#9 BULKHEAD DOOR", "ALARM ON THE DOOR", true, false],
  ["#3 FRONT DOOR", "Locked, no key", false, true],
  ["#10 ROOF DOOR", "Refused access", false, false],
], "one line per Can't do place");
assert.deepEqual(cantDoLines(doors, {}), [], "no Can't do places: no lines");

// 🌙 YES / NO answers, and the line on the job card / the pin tag.
const { accessAnswer, accessAnswerLine } = await load("access-answer");
for (const [t, want] of [["YES", "yes"], ["Yes I'll be home", "yes"], ["Sí", "yes"], ["ok", "yes"], ["No", "no"], ["nobody home tomorrow", "no"], ["what time?", null], ["Thursday 10am works", null]]) assert.equal(accessAnswer(t), want, t);
assert.equal(accessAnswerLine({ NightTextFor: "2026-12-02", AccessAnswer: "no" }, "2026-12-01").tag, "⛔ not home");
assert.equal(accessAnswerLine({ NightTextFor: "2026-12-02", AccessAnswer: "yes" }, "2026-12-02").tag, "✅ home");
assert.equal(accessAnswerLine({ NightTextFor: "2026-12-02" }, "2026-12-01").answer, "waiting");
assert.equal(accessAnswerLine({ NightTextFor: "2026-12-02", AccessAnswer: "yes" }, "2026-12-03"), null, "the day passed: gone");

// 🌙 The 7 PM texts: tomorrow's appointments only, once each, only 7-8 PM, Autopilot switch respected.
const env = { TWILIO_ACCOUNT_SID: "AC1", TWILIO_AUTH_TOKEN: "x", TWILIO_FROM: "+12125550100" };
const sent = [], saved = [];
const fetcher = async (u, o) => { sent.push(Object.fromEntries(new URLSearchParams(o.body))); return Response.json({ sid: "SM1", status: "queued" }); };
const save = async (omo, patch) => { saved.push([omo, patch]); };
const seven = Date.parse("2026-12-02T00:30:00Z"); // 7:30 PM New York, Dec 1
const appt = (date, state = "confirmed") => ({ Appointment: { date, start: "09:00", end: "11:00", state, phone: "" } });
const records = { ER00001: appt("2026-12-02"), ER00002: appt("2026-12-03"), ER00003: { ...appt("2026-12-02"), NightTextFor: "2026-12-02" }, ER00004: appt("2026-12-02", "cancelled"), ER00005: appt("2026-12-02"), "SETTINGS-AUTOPILOT": { tenantAutoTexts: true } };
const tenants = { jobs: { ER00001: { TenantPhone: "718-555-0101", ApartmentUnit: "3B" }, ER00002: { TenantPhone: "7185550102" }, ER00003: { TenantPhone: "7185550103" }, ER00004: { TenantPhone: "7185550104" } } };
const addresses = { ER00001: "12 Main St, Bronx, 10451" };
let al = await nightBeforeTexts({ tenants, records, addresses, env, now: seven, fetcher, save });
assert.equal(sent.length, 1, "only ER00001 (ER00005 has no phone)");
assert.equal(sent[0].To, "+17185550101");
assert.equal(sent[0].Body, "Hello, this is United Angel Construction about the NYC HPD repair at 12 Main St, Bronx, apt 3B (HPD work order ER00001). Reminder: we are coming tomorrow, Wednesday, 12/2 between 9:00 AM and 11:00 AM. Please reply YES if someone will be home to let us in, or NO if not. Thank you!");
assert.deepEqual(saved[0], ["ER00001", { NightTextFor: "2026-12-02", NightTextAt: new Date(seven).toISOString(), AccessAnswer: "", AccessAnswerAt: "" }]);
assert.equal(al[0].title, "🌙 Asked 1 tenant about tomorrow");
assert.ok(!JSON.stringify(saved).includes("555"), "no phones on the status server");
assert.equal((await nightBeforeTexts({ tenants, records, addresses, env, now: seven - 3600000, fetcher, save })).length, 0, "6:30 PM: not yet");
assert.equal(sent.length, 1);
await nightBeforeTexts({ tenants, records: { ...records, "SETTINGS-AUTOPILOT": {} }, addresses, env, now: seven, fetcher, save });
assert.equal(sent.length, 1, "Autopilot tenant texts off: none");
await nightBeforeTexts({ tenants, records, addresses, env: {}, now: seven, fetcher, save });
assert.equal(sent.length, 1, "no text service: none");

// 🚗 The boss's phone alert when the worker taps On my way.
const now = Date.parse("2026-12-01T15:00:00Z");
const a = workerClockAlerts({ ER09354: { WorkerClockAt: new Date(now - 60000).toISOString(), WorkerClockKind: "onway" } }, now);
assert.equal(a[0].title, "🚗 Worker on the way · ER09354");
assert.match(a[0].body, /^At 9:59 AM\. The tenant was told/);

// 🔢 Your numbers (owner, 1 Dec: "picture number one, number two"): move a photo, pairs and the package follow.
const { inOrder, moveTo } = await load("photo-order");
const { pairPhotos } = await load("photo-pairs");
const { bestPhotos } = await load("best-photos");
const ph = (id, kind, m) => ({ id, kind, mediaType: "image", capturedAt: at(m), location: "KITCHEN · Apt 3B", dataUrl: png });
const set = [ph("b1", "before", 1), ph("b2", "before", 2), ph("b3", "before", 3), ph("a1", "after", 41), ph("a2", "after", 42)];
const befores = set.filter((x) => x.kind === "before");
let ord = moveTo(befores, [], "b3", -1);
assert.deepEqual(ord, ["b1", "b3", "b2"]);
ord = moveTo(befores, ord, "b3", -1);
assert.deepEqual(ord, ["b3", "b1", "b2"], "b3 is now #1");
assert.deepEqual(moveTo(befores, ord, "b3", -1), ord, "#1 can't go higher");
assert.deepEqual(inOrder(befores, ord).map((x) => x.id), ["b3", "b1", "b2"]);
assert.deepEqual(inOrder(befores, ["b2"]).map((x) => x.id), ["b2", "b1", "b3"], "unnumbered ones after, by time");
assert.deepEqual(pairPhotos(set, { before: ord, after: ["a2", "a1"] }).map((p) => [p.before?.id, p.after?.id]), [["b3", "a2"], ["b1", "a1"], ["b2", undefined]]);
assert.deepEqual(pairPhotos(set).map((p) => [p.before?.id, p.after?.id]), [["b1", "a1"], ["b2", "a2"], ["b3", undefined]], "no numbers: by time, as before");
assert.deepEqual(bestPhotos(set, new Set(), false, { before: ord, after: ["a2"] }).map((x) => x.id), ["b3", "b1", "b2", "a2", "a1"], "the AFFIDAVIT package follows your numbers");
assert.deepEqual(beforeAfterPairs(set, new Set(), 8, { before: ord, after: ["a2"] }).map((p) => [p.before.id, p.after.id]), [["b3", "a2"]], "side by side uses #1 and #1");

fs.rmSync(dir, { recursive: true, force: true });
console.log("1 Dec five ideas ok");
