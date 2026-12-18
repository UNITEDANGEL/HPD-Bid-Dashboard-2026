// 🧭 The job card reacts to every move (14 Dec): the ONE next step for the big button, and the job's story newest first.
import assert from "node:assert/strict";
import { loadLib } from "./daily-report.mjs";
const { jobFlowStep, jobStory, storyIcon, reviewItems, reviewCount, descMismatch, jobTimeline } = await loadLib("job-flow");

const T = (h, m = 0) => `2026-12-14T${String(h + 5).padStart(2, "0")}:${String(m).padStart(2, "0")}:00.000Z`; // New York hour
const today = "2026-12-14";
const none = { before: 0, after: 0 };
const step = (row, media = none, more = {}) => jobFlowStep({ row, media, today, ...more });

// Your own visit: go -> I'm here -> before -> after -> 🔍 check the photos -> save how it went -> papers -> payment -> closed.
assert.equal(step({}).key, "go");
assert.equal(step({ TravelStartedAt: T(8, 31) }).key, "arrive", "tapped directions: next is I'm here");
assert.equal(step({ TravelStartedAt: "2026-12-10T13:00:00.000Z" }).key, "go", "an old 'on the way' doesn't count today");
assert.equal(step({ FieldArrivedAt: T(8, 49) }).key, "before");
assert.equal(step({ FieldArrivedAt: T(8, 49) }, { before: 3, after: 0 }).key, "after");
assert.equal(step({ FieldArrivedAt: T(8, 49) }, { before: 3, after: 2 }).key, "look", "after photos in: 🔍 check them big first (18 Dec)");
assert.equal(step({ FieldArrivedAt: T(8, 49) }, { before: 3, after: 2 }, { photosChecked: true }).key, "record");
assert.equal(step({ FieldOutcome: "WORK_COMPLETED" }, { before: 3, after: 2 }).key, "look", "work completed: 🔍 check the photos big first");
assert.equal(step({ FieldOutcome: "WORK_COMPLETED" }, { before: 3, after: 2 }, { photosChecked: true }).key, "papers");
assert.equal(step({ FieldOutcome: "WORK_COMPLETED" }, none, { sentAt: T(14) }).key, "paid");
assert.equal(step({}, none, { done: true }).key, "done");
assert.deepEqual([step({}).stage, step({ TravelStartedAt: T(8) }).stage, step({ FieldArrivedAt: T(9) }).stage], [0, 1, 2]);

// Sent to the worker: his turn; you wrote last -> waiting for his reply; he finished -> check his photos.
const sent = { WorkerSentAt: T(8) };
assert.equal(step(sent).key, "watch");
assert.equal(step(sent).turn, "worker");
assert.equal(step(sent, none, { msgs: [{ at: T(9), from: "worker", text: "On my way" }, { at: T(11), from: "boss", text: "redo the corner" }] }).key, "his-reply");
assert.equal(step(sent, none, { msgs: [{ at: T(11), from: "boss", text: "redo" }, { at: T(11, 5), from: "worker", text: "ok" }] }).key, "watch", "he answered: back to watching");
assert.equal(step(sent, none, { workerFinished: true }).key, "check");
assert.equal(step(sent, { before: 2, after: 2 }).key, "check", "his after photos are in: check them");

// The story: your taps, the chat both ways and his moves, newest first, no doubles.
const story = jobStory({
  history: [
    { recordedAt: T(8, 14), outcome: null, note: "Called the tenant" },
    { recordedAt: T(8, 31), outcome: null, note: "On the way (Google)" },
    { recordedAt: T(8, 31, 20), outcome: null, note: "On the way (Google)" },
    { recordedAt: T(8, 49), outcome: null, note: "Arrived" },
    { recordedAt: T(13), outcome: "WORK_COMPLETED" },
  ],
  msgs: [{ at: T(11, 2), from: "boss", text: "Redo the corner please" }, { at: T(11, 10), from: "worker", text: "Done, sending photo" }, { at: T(9), from: "worker", text: "", clock: { kind: "in" } }],
  moves: [{ at: T(8), icon: "📤", text: "You sent him the job", tone: "sent" }, { at: T(11, 10), icon: "💬", text: "“Done, sending photo”", tone: "msg" }, { at: T(10, 22), icon: "📸", text: "2 after photos", tone: "photo" }],
});
assert.deepEqual(story.map((l) => `${l.icon} ${l.text}`), [
  "✅ Saved: work completed",
  "👷 Worker: Done, sending photo",
  "💬 You → worker: Redo the corner please",
  "📸 Worker: 2 after photos",
  "📍 Arrived",
  "🚗 On the way (Google)",
  "📞 Called the tenant",
  "📤 Sent to the worker",
]);
assert.equal(story.find((l) => /Redo/.test(l.text)).who, "you");
assert.equal(story.find((l) => /sending photo/.test(l.text)).who, "worker");
assert.equal(jobStory({ history: "x" }).length, 0, "no history: empty");
assert.equal(storyIcon("Texted the tenant: coming at 10"), "💬");
assert.equal(storyIcon("The tenant replied"), "📩");
// 👀 15 Dec: his photos grouped by item (before + after together), numbered items first; approved = every file 👍.
const files = [
  { id: "a", side: "after", where: "#2 Living room glass pane", taken: T(11), ok: true },
  { id: "b", side: "before", where: "#2 Living room glass pane", taken: T(9), ok: true },
  { id: "c", side: "before", where: "#1 Bathroom glass pane", taken: T(9, 5) },
  { id: "d", side: "after", where: "#1 Bathroom glass pane", taken: T(10, 40), ok: true },
  { id: "e", side: "after", where: "#1 Bathroom glass pane", taken: T(10, 50) },
];
const items = reviewItems(files);
assert.deepEqual(items.map((i) => i.where), ["#1 Bathroom glass pane", "#2 Living room glass pane"]);
assert.deepEqual(items[0].after.map((f) => f.id), ["e", "d"], "newest after first");
assert.deepEqual(items.map((i) => i.approved), [false, true]);
assert.deepEqual(reviewCount(files), { total: 2, approved: 1 });
assert.equal(reviewItems([{ id: "x", side: "before" }])[0].where, "His photos", "no place = one item");
// The papers wait until every item is approved (owner: "until I approve ... then job done, then invoice").
const sentW = { WorkerSentAt: T(8), FieldOutcome: "WORK_COMPLETED" };
const s1 = step(sentW, { before: 2, after: 3 }, { review: { total: 2, approved: 1 } });
assert.equal(s1.key, "check"); assert.equal(s1.label, "Check his work (1 left)");
assert.equal(step(sentW, { before: 2, after: 3 }, { review: { total: 2, approved: 2 } }).key, "papers", "all approved: make the papers");
assert.equal(step({ FieldOutcome: "WORK_COMPLETED" }, { before: 3, after: 2 }, { review: { total: 2, approved: 0 }, photosChecked: true }).key, "papers", "your own job (not sent to a worker): no worker gate");
// 🚪 16 Dec (owner, ER00255: "the job is marked description does not match ... send this job as no access").
{
  const mm = [{ at: T(9), from: "worker", text: "Job done" }, { at: T(10), from: "boss", text: "Description does not match step is 6 x 36 not 11x36" }];
  const s1 = step({ WorkerSentAt: T(8) }, none, { msgs: mm, workerFinished: true });
  assert.equal(s1.key, "noaccess", "description doesn't match: send as No access");
  assert.match(s1.hint, /Description doesn't match \(12\/14\): Description does not match step is 6 x 36/);
  assert.equal(descMismatch({ msgs: mm }).at, T(10));
  for (const text of ["desc doesn't match", "doesn't match the description", "wrong size, 6x36", "description mismatch", "Scope does not match"]) assert.ok(descMismatch({ msgs: [{ at: T(9), from: "worker", text }] }), text);
  for (const text of ["match the tiles", "the color does not match", "Job done", "read the description"]) assert.equal(descMismatch({ msgs: [{ at: T(9), from: "worker", text }] }), null, text);
  assert.equal(descMismatch({ row: { FieldVisitHistory: [{ recordedAt: T(9), note: "Description does not match" }] } }).at, T(9), "a saved note counts too");
  assert.equal(step({ FieldOutcome: "NO_ACCESS_2_COMPLETE" }, none, { msgs: mm }).key, "papers", "already saved as closed: make the papers");
  assert.equal(step({}, none, { msgs: mm, sentAt: T(12) }).key, "paid", "already sent: nothing more");
}
// 📜 16 Dec (owner, ER00255: HPD's ask "should be in the timeline"; "it needs to have exactly what happened with this job").
{
  const msgs = [{ at: "2026-12-03T21:45:00.000Z", from: "worker", text: "Started" }, { at: "2026-12-03T21:50:00.000Z", from: "boss", text: "Description does not match step is 6 x 36 not 11x36" }];
  const tl = jobTimeline({ row: { AwardDate: "2026-07-08", WorkCompletionDate: "2026-07-19" }, msgs, hpdAsk: { at: "2026-11-26T15:00:00.000Z", who: "J. Lewis", what: "status" }, now: Date.parse("2026-12-16T15:00:00Z") });
  const texts = tl.map((l) => `${l.icon} ${l.text}`);
  assert.equal(texts[0], "⚠️ Description doesn't match → this job goes as No access", "newest first: the flag");
  assert.ok(texts.includes("🔥 HPD asked (J. Lewis): status"), texts.join(" | "));
  assert.equal(texts.at(-1), "🏆 Job awarded", "the award is the oldest");
  assert.ok(texts.includes("⏰ HPD's finish date passed"));
  assert.deepEqual(tl.map((l) => l.who).filter((w) => w === "hpd").length, 1);
  assert.ok(Date.parse(tl[0].at) >= Date.parse(tl[1].at), "newest first");
  const future = jobTimeline({ row: { WorkCompletionDate: "2027-01-30" }, now: Date.parse("2026-12-16T15:00:00Z") });
  assert.equal(future.length, 0, "a finish date still ahead isn't in the past timeline");
}
// 🔒 16 Dec: 1st no access saved → the big button asks for the 2nd no access date; both saved → Make the papers.
{
  const base = { media: { before: 0, after: 0 }, today: "2026-12-16" };
  assert.equal(jobFlowStep({ ...base, row: { FieldOutcome: "NO_ACCESS_1_WAITING_72H", NoAccessFirstAttemptAt: "2026-12-03T16:00:00.000Z" } }).key, "second");
  assert.equal(jobFlowStep({ ...base, row: { FieldOutcome: "NO_ACCESS_1_WAITING_72H", NoAccessFirstAttemptAt: "2026-12-03T16:00:00.000Z", NoAccessSecondAttemptAt: "2026-12-07T16:00:00.000Z" } }).key, "papers");
}
// 📜 17 Dec: the affidavit's dates show on their own days (not the day the papers were made).
{
  const tl = jobTimeline({ row: { AffidavitOutcome: "no_access", AffidavitDates: JSON.stringify({ attempt1: "12/03/2026", attempt2: "12/08/2026", call1: "12/03/2026", call2: "12/08/2026" }) }, now: Date.parse("2026-12-17T20:00:00Z") });
  const one = tl.find((l) => /1st visit: no access/.test(l.text)), two = tl.find((l) => /2nd visit: no access/.test(l.text));
  assert.ok(one && one.at.startsWith("2026-12-03"), "1st visit on the affidavit's day");
  assert.ok(two && two.at.startsWith("2026-12-08"), "2nd visit on the affidavit's day");
  assert.equal(tl.filter((l) => /Called the tenant/.test(l.text)).length, 2, "both calls");
}
console.log("PASS job flow: go → I'm here → before → after → save → papers → payment; worker turn / his reply / check; story newest first, both sides of the chat, no doubles");
