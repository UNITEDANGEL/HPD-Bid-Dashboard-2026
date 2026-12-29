// Phone alerts (20 Oct): the server keeps a phone's push address encrypted (PUSH-<id> on the status server) and only
// takes real push-service addresses; the fetcher's sender finds what's new (HPD wrote / replied, a new invitation, a
// 24-hour notice under 6 hours) and decrypts the addresses with the same key.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { handlePushSubscribe } from "../server/drive-packages.mjs";
import { dueSoonAlert, dueTodayAlert, eveningWrapup, findAlerts, lostReview, moneyReport, morningBriefing, holdQuiet, openSealed, quietHours, workingHours } from "./send-push.mjs";
import { loadLib } from "./daily-report.mjs";

const key = crypto.randomBytes(32);
const env = { HPD_PRIVATE_DATA_KEY: key.toString("base64") };
const posted = [];
const fetcher = async (url, opts) => { posted.push({ url, body: JSON.parse(opts.body) }); return Response.json({ ok: true }); };
const sub = { endpoint: "https://web.push.apple.com/QGx1Y2FzLXRlc3QtZW5kcG9pbnQ", keys: { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM", auth: "tBHItJI5svbpez7KI4CCXg" } };
// No Google sign-in needed (21 Oct: "this has to be automatic"); signed in or not is kept with the phone.
const call = (body, signedIn = false) => handlePushSubscribe(new Request("https://app.example.test/api/drive/push-subscribe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), env, fetcher, signedIn);

const res = await call({ subscription: sub, device: "iPhone" });
assert.equal(res.status, 200);
const d = await res.json();
assert.match(d.id, /^[0-9a-f]{16}$/);
assert.equal(posted.length, 1);
assert.match(posted[0].url, /\/override$/);
assert.equal(posted[0].body.key, `PUSH-${d.id}`);
assert.ok(!JSON.stringify(posted[0].body).includes("web.push.apple.com"), "the address is not stored in plain text");
assert.deepEqual(JSON.parse(openSealed(Buffer.from(posted[0].body.patch.enc, "base64"), key).toString("utf8")), sub, "the sender can open it with the same key");
assert.equal(posted[0].body.patch.device, "iPhone");
assert.equal(posted[0].body.patch.signedIn, false, "works without signing in (short alerts)");
assert.equal((await (await call({ subscription: sub }, true)).json()).signedIn, true);
assert.equal((await call({ subscription: { ...sub, endpoint: "https://evil.example.com/x" } })).status, 400, "only push services");
assert.equal((await call({ subscription: { ...sub, keys: { p256dh: "x", auth: "y" } } })).status, 400);
const off = await (await call({ subscription: sub, off: true })).json();
assert.equal(off.off, true);
assert.equal(posted.at(-1).body.patch.off, true, "turn off keeps the record, marked off");
console.log("PASS push-subscribe: phone address encrypted (not in plain text), PUSH-<id> on the status server, the sender opens it, non-push addresses refused, turn off marks it off");

// What's new for an alert.
const now = Date.parse("2026-10-20T15:00:00Z");
const conversations = { threads: [
  { id: "g1", subject: "RE: OMO EP27382", omos: ["EP27382"], messages: [
    { at: "2026-10-20T14:47:00Z", mine: true, hpd: false, from: "me", subject: "Re: OMO EP27382" },
    { at: "2026-10-20T14:56:00Z", mine: false, hpd: true, from: '"Gafur, Deoranie (HPD)" <GafurD@hpd.nyc.gov>', subject: "RE: [EXTERNAL] Re: OMO EP27382" },
  ] },
  { id: "old", subject: "old", omos: ["EQ00001"], messages: [{ at: "2026-10-10T14:00:00Z", mine: false, hpd: true, from: "x", subject: "old" }] },
  { id: "n24", subject: "24 HR POOR PERFORMANCE NOTICE - OMO#EQ99997", omos: ["EQ99997"], kind: "past due", people: ["Test Tracker"], messages: [{ at: "2026-10-19T17:00:00Z", mine: false, hpd: true, from: "test@hpd.nyc.gov", subject: "24 HR", text: "Notice test@hpd.nyc.gov" }] },
] };
const bids = [{ omo: "ER09999", address: "1 TEST PLACE", bidDue: "2026-10-21", bidDueTime: "11:00 AM" }, { omo: "ER00001", address: "past", bidDue: "2026-10-01", bidDueTime: "11:00 AM" }];
conversations.threads.push(
  { id: "lw", subject: "OMO#ER05581- STATUS UPDATE", omos: ["ER05581"], kind: "correction", messages: [{ at: "2026-10-20T13:00:00Z", mine: false, hpd: true, from: "Lewis, Joy-Ann (HPD)", subject: "OMO#ER05581- STATUS UPDATE" }] },
  { id: "rj", subject: "Invoice Rejection Notice - OMO EL25850", omos: ["EL25850"], kind: "rejection", messages: [{ at: "2026-10-20T12:00:00Z", mine: false, hpd: true, from: "Department of Housing Preservation Accounts Payable", subject: "Invoice Rejection Notice" }] },
  { id: "ms", subject: "CONFIRMATION OF AWARD", omos: ["EQ40000"], kind: "award", messages: [{ at: "2026-10-20T11:00:00Z", mine: false, hpd: true, from: "Atkins, Kim (HPD)", subject: "CONFIRMATION OF AWARD" }] },
);
const requests = { jobs: { EQ12345: { rejectedAt: "2026-10-19", rejectedReason: "Wrong completion date" }, EQ00002: { rejectedAt: "2026-09-01" } } };
const alerts = await findAlerts({ conversations, bids, sent: {}, requests, now, loadLib });
const titles = alerts.map((a) => a.title);
// Each kind its own alert (20 Oct: "unique alerts for bids, notices, rejections, requests").
assert.ok(titles.includes("📋 Deoranie Gafur replied · EP27382"), titles.join(" | "));
assert.ok(titles.includes("📋 Joy-Ann Lewis sent a request · ER05581"), "Lewis's status update is a request");
assert.ok(titles.includes("💵 Payment rejected · EL25850 · Department of Housing Preservation Accounts Payable") || titles.some((t) => /^💵 Payment rejected · EL25850/.test(t)), titles.join(" | "));
assert.ok(titles.includes("💵 Payment rejected · EQ12345"), "a new rejection in HPD's notices");
assert.ok(!titles.some((t) => /EQ00002/.test(t)), "old rejections don't alert");
assert.ok(titles.includes("💰 You won · EQ40000! · Kim Atkins"), `an award is its own (cha-ching) alert: ${titles.join(" | ")}`);
assert.equal(alerts.find((x) => /EQ40000/.test(x.title)).kind, "award");
assert.ok(titles.some((t) => /^⏱ 24-hour notice · EQ99997 from /.test(t)), "a new 24-hour notice");
const kindsSeen = new Set(alerts.map((a) => a.kind));
for (const k of ["award", "notice", "request", "rejection", "bid", "urgent"]) assert.ok(kindsSeen.has(k), `kind ${k}`);
assert.ok(!titles.some((t) => /EQ00001/.test(t)), "old emails don't alert");
assert.ok(titles.includes("🧾 New invitation to bid · ER09999"));
assert.ok(!titles.some((t) => /ER00001/.test(t)), "past invitations don't alert");
assert.ok(titles.some((t) => /^⏰ EQ99997: \d+ h left on the notice$/.test(t)), titles.join(" | "));
assert.ok(alerts.every((a) => /^[ebuprs]:[0-9a-f]{16}$/.test(a.key) || /^[mw]:\d{4}-\d{2}-\d{2}$/.test(a.key)), "kept as short hashes (briefing / wrap-up by their day)");
assert.equal(alerts.find((a) => /Gafur/.test(a.title)).url, "/map/?view=all&map=1&board=1&omo=EP27382", "the alert opens that job on the board");
assert.equal(alerts.find((a) => /EQ12345/.test(a.title)).url, "/map/?view=all&map=1&money=1&omo=EQ12345", "a rejection opens that job");
console.log("PASS phone alert finder: a different alert per kind: 💰 award (cha-ching), ⏱ notice, 📋 request (Gafur replied, Lewis status update), 💵 rejection (email + HPD notices), 📩 message, 🧾 invitation, ⏰ under 6 h; old ones left out; short hashes; rejections open the rejections");

// An overdue notice alerts once, never again (owner, 22 Oct: "hear it once, then it says on screen; ER01987 keeps
// repeating"): the same alert key at every hour, so the sender's memory stops a second one; no "o:" repeats.
{
  const threads = [{ id: "od", subject: "72 HR POOR PERFORMANCE NOTICE - OMO#ER01987", omos: ["ER01987"], kind: "past due", people: ["Joy-Ann Lewis"], messages: [{ at: "2026-10-16T19:58:35Z", mine: false, hpd: true, from: "Lewis, Joy-Ann (HPD)", subject: "72 HR", text: "Notice lewisj@hpd.nyc.gov" }] }];
  const at = (iso) => findAlerts({ conversations: { threads }, bids: [], sent: {}, requests: {}, now: Date.parse(iso), loadLib });
  const keys = [];
  for (const iso of ["2026-10-21T22:00:00Z", "2026-10-22T13:00:00Z", "2026-10-22T17:00:00Z"]) keys.push((await at(iso)).filter((a) => /ER01987/.test(a.title) && a.kind === "urgent").map((a) => a.key));
  assert.ok(keys.every((k) => k.length === 1 && !k[0].startsWith("o:")), `one urgent alert each time, no repeat reminders: ${JSON.stringify(keys)}`);
  assert.equal(new Set(keys.map((k) => k[0])).size, 1, "the same key every time: sent once");
  assert.equal(workingHours(Date.parse("2026-10-24T15:00:00Z")), false, "Saturday");
  // 💤 No word to Lewis in 2+ working days (9 Nov): one alert a day for all of them, the same key all day.
  const s1 = (await at("2026-10-21T22:00:00Z")).filter((a) => a.title.startsWith("💤"));
  const s2 = (await at("2026-10-21T23:30:00Z")).filter((a) => a.title.startsWith("💤"));
  assert.equal(s1.length, 1, "one silence alert");
  assert.match(s1[0].title, /^💤 1 notice: no word to Lewis in 2\+ working days$/);
  assert.match(s1[0].body, /^ER01987 \(\d+ d\)\. Tap 📋 One status email/);
  assert.equal(s1[0].key, s2[0].key, "once a day");
  // 📋 Friday from 1 PM: one reminder for the status email (not on Thursday, not Friday morning).
  const fri = (iso) => at(iso).then((a) => a.filter((x) => x.title.startsWith("📋 Friday")));
  assert.equal((await fri("2026-10-22T19:00:00Z")).length, 0, "Thursday");
  assert.equal((await fri("2026-10-23T14:00:00Z")).length, 0, "Friday 10 AM");
  const f1 = await fri("2026-10-23T19:00:00Z");
  assert.equal(f1.length, 1);
  assert.match(f1[0].title, /^📋 Friday: one status email to Lewis \(1 open job\)$/);
  assert.equal(f1[0].key, (await fri("2026-10-23T21:00:00Z"))[0].key, "once that Friday");
  console.log("PASS overdue notice: ER01987 alerts once (same key every hour, no 2-hour repeats)");
}

// 📸 After photos in: send it (plan item 60): one alert per visit that opens the paperwork preview; sent jobs left out.
{
  const records = { ER08795: { WorkerAfterAt: "2026-11-30T14:50:00Z", FieldOutcome: "WORK_COMPLETED" }, EQ11111: { WorkerAfterAt: "2026-11-30T14:40:00Z" }, EQ22222: { WorkerAfterAt: "2026-11-30T14:40:00Z" }, EQ33333: { WorkerNewAt: "2026-11-30T14:40:00Z" } };
  const a = (await findAlerts({ conversations: { threads: [] }, bids: [], sent: { EQ22222: {} }, requests: {}, records, now: Date.parse("2026-11-30T15:00:00Z"), loadLib })).filter((x) => x.title.startsWith("📸"));
  assert.deepEqual(a.map((x) => x.title), ["📸 After photos in for EQ11111", "📸 After photos in for ER08795"]);
  assert.match(a[0].body, /send the paperwork/);
  assert.equal(a[0].url, "/paperwork?job=EQ11111&media=all", "no outcome: the paperwork preview");
  assert.equal(a[1].url, "/paperwork?job=ER08795&media=all&auto=package&outcome=work_completed", "outcome saved: the package preview");
  const again = (await findAlerts({ conversations: { threads: [] }, bids: [], sent: { EQ22222: {} }, requests: {}, records, now: Date.parse("2026-11-30T16:00:00Z"), loadLib })).filter((x) => x.title.startsWith("📸"));
  assert.deepEqual(again.map((x) => x.key), a.map((x) => x.key), "same key next run: sent once");
  console.log("PASS After photos in: one alert per job that opens the paperwork");
}

// 📸 28 Dec: the after photo you asked your worker for came in: one alert per ask, instead of "After photos in" for the same photo.
{
  const asked = { WorkerAskedAt: "2026-11-30T13:00:00Z", WorkerAskedInAt: "2026-11-30T14:51:00Z" };
  const run = async (records, sent = {}, at = "2026-11-30T15:00:00Z") => (await findAlerts({ conversations: { threads: [] }, bids: [], sent, requests: {}, records, now: Date.parse(at), loadLib })).filter((x) => x.title.startsWith("📸"));
  const a = await run({ ER08795: { ...asked, WorkerAfterAt: "2026-11-30T14:50:00Z", FieldOutcome: "WORK_COMPLETED" } });
  assert.deepEqual(a.map((x) => x.title), ["📸 The after photo you asked for is in · ER08795"], "one alert, not two");
  assert.equal(a[0].url, "/paperwork?job=ER08795&media=all&auto=package&outcome=work_completed");
  const more = await run({ ER08795: { ...asked, WorkerAskedInAt: "2026-11-30T14:58:00Z" } });
  assert.equal(more[0].key, a[0].key, "another photo for the same ask: no second ring");
  assert.notEqual((await run({ ER08795: { ...asked, WorkerAskedAt: "2026-11-30T14:00:00Z" } }))[0].key, a[0].key, "asked again: rings again");
  assert.deepEqual((await run({ ER08795: { ...asked, WorkerAfterAt: "2026-11-30T14:55:00Z" } })).map((x) => x.title), ["📸 The after photo you asked for is in · ER08795", "📸 After photos in for ER08795"], "a later visit still has its own alert");
  assert.deepEqual(await run({ ER08795: asked }, { ER08795: {} }), [], "already sent to HPD: none");
  assert.deepEqual(await run({ ER08795: asked }, {}, "2026-12-04T15:00:00Z"), [], "older than 2 days: none");
  console.log("PASS asked after photo in: one alert per ask");
}

// 📅 29 Dec: the last place of a return visit is in: one alert per visit, instead of the other two for the same photos.
{
  const back = { ReturnVisitAt: "2026-11-29T15:00:00Z", ReturnVisitPlaces: "Public hall", WorkerReturnFor: "2026-11-29T15:00:00Z", WorkerReturnInAt: "2026-11-30T14:51:00Z", FieldOutcome: "WORK_COMPLETED" };
  const run = async (rec, sent = {}, at = "2026-11-30T15:00:00Z") => (await findAlerts({ conversations: { threads: [] }, bids: [], sent, requests: {}, records: { ER08795: rec }, now: Date.parse(at), loadLib })).filter((x) => /^(📸|📅)/u.test(x.title));
  const a = await run({ ...back, WorkerAfterAt: "2026-11-30T14:50:00Z", WorkerAskedAt: "2026-11-30T13:00:00Z", WorkerAskedInAt: "2026-11-30T14:50:58Z" });
  assert.deepEqual(a.map((x) => x.title), ["📅 Return visit done · ER08795"], "one alert, not three");
  assert.equal(a[0].url, "/paperwork?job=ER08795&media=all&auto=package&outcome=work_completed");
  assert.doesNotMatch(a[0].title + a[0].body, /Public hall/, "no place names on the lock screen");
  assert.equal((await run({ ...back, WorkerReturnInAt: "2026-11-30T14:58:00Z" }))[0].key, a[0].key, "same visit: no second ring");
  assert.deepEqual(await run({ ...back, ReturnVisitAt: "2026-11-30T14:55:00Z" }), [], "sent back again since: waits for the new photos");
  assert.deepEqual((await run({ ...back, WorkerAfterAt: "2026-11-30T14:55:00Z" })).map((x) => x.title), ["📅 Return visit done · ER08795", "📸 After photos in for ER08795"], "a later visit still has its own alert");
  assert.deepEqual(await run(back, { ER08795: {} }), [], "already sent to HPD: none");
  assert.deepEqual(await run(back, {}, "2026-12-04T15:00:00Z"), [], "older than 2 days: none");
  console.log("PASS return visit done: one alert per visit");
}

// ⏳ A priced bid not faxed with under 45 minutes left: one alert per bid; sent bids and other days left out.
{
  const rec = (omo, status, time, day = "2026-10-22") => [`BID-${omo}`, { omo, status, price: 1250, bidDue: day, bidDueTime: time }];
  const records = Object.fromEntries([rec("ER1", "saved", "11:00 AM"), rec("ER2", "sent", "11:00 AM"), rec("ER3", "saved", "2:00 PM"), rec("ER4", "saved", "11:00 AM", "2026-10-23")]);
  const at = (iso) => findAlerts({ conversations: { threads: [] }, bids: [], sent: {}, requests: {}, records, now: Date.parse(iso), loadLib }).then((a) => a.filter((x) => x.title.startsWith("⏳")));
  const a1 = await at("2026-10-22T14:35:00Z"); // 10:35 AM NY
  assert.deepEqual(a1.map((a) => a.title), ["⏳ ER1 bid not sent: 25 min left"]);
  assert.match(a1[0].body, /^Priced at \$1,250 but not faxed yet \(due 11:00 AM\)/);
  assert.equal(a1[0].url, "/map/?bids=1&omo=ER1");
  assert.equal((await at("2026-10-22T14:50:00Z"))[0].key, a1[0].key, "once");
  assert.equal((await at("2026-10-22T13:30:00Z")).length, 0, "9:30: too early");
  assert.equal((await at("2026-10-22T15:05:00Z")).length, 0, "past due");
  console.log("PASS bid deadline: a priced bid not faxed -> \"⏳ ER1 bid not sent: 25 min left\" once; sent bids and other days left out");
}

// 📉 Monday lost-bids review: faxed bids awarded to someone else in the last 7 days, yours next to the winner's.
{
  const market = { jobs: [
    { omo: "ER1", amount: 900, awardDate: "2026-11-05", won: false },
    { omo: "ER2", amount: 2000, awardDate: "2026-11-06", won: false },
    { omo: "ER3", amount: 500, awardDate: "2026-11-06", won: true },
    { omo: "ER4", amount: 700, awardDate: "2026-10-20", won: false },
    { omo: "ER5", amount: 650, awardDate: "2026-11-06", won: false },
  ] };
  const records = { "BID-ER1": { omo: "ER1", price: 1250, sentAt: "2026-11-01T15:00:00Z", status: "confirmed" }, "BID-ER2": { omo: "ER2", price: 2400, sentPrice: 2400, sentAt: "2026-11-02T15:00:00Z", status: "sent" },
    "BID-ER3": { omo: "ER3", price: 500, sentAt: "x", status: "sent" }, "BID-ER4": { omo: "ER4", price: 900, sentAt: "x", status: "sent" }, "BID-ER5": { omo: "ER5", price: 800, status: "saved" } };
  const l = lostReview({ market, records, now: Date.parse("2026-11-09T15:00:00Z") }); // Monday 10 AM NY
  assert.equal(l.title, "📉 Last week: 2 bids lost");
  assert.match(l.body, /^ER1: you \$1,250, won at \$900 · ER2: you \$2,400, won at \$2,000\. Winners were 22% under you on average: price these kinds lower\.$/);
  assert.equal(l.key, "l:2026-11-09");
  assert.equal(lostReview({ market, records, now: Date.parse("2026-11-10T15:00:00Z") }), null, "Tuesday");
  assert.equal(lostReview({ market, records, now: Date.parse("2026-11-09T12:00:00Z") }), null, "before 9 AM");
  assert.equal(lostReview({ market: { jobs: [] }, records, now: Date.parse("2026-11-09T15:00:00Z") }), null, "nothing lost");
  console.log(`PASS lost-bids review: Mondays from 9 AM: "${l.body}"`);
}

// ⚠️ HPD found a problem with paperwork you sent (idea list): one alert with HPD's first words, the same key every time.
{
  const threads = [{ id: "pb", subject: "72 HR POOR PERFORMANCE NOTICE - OMO#ER05228", omos: ["ER05228"], kind: "past due", people: ["Joy-Ann Lewis"], messages: [
    { at: "2026-10-16T14:00:00Z", mine: false, hpd: true, from: "Lewis, Joy-Ann (HPD)", subject: "72 HR", text: "Notice lewisj@hpd.nyc.gov" },
    { at: "2026-10-17T15:00:00Z", mine: true, hpd: false, from: "me", subject: "RE: 72 HR", text: "Attached.", files: ["ER05228 AFF INVOICE.pdf"] },
    { at: "2026-10-21T14:00:00Z", mine: false, hpd: true, from: "Lewis, Joy-Ann (HPD)", subject: "RE: 72 HR", text: "Good Day Jot, Kindly see attached affidavit & invoice with highlighted errors. Please make corrections & resubmit. [cid:abc]" },
  ] }];
  const at = (iso) => findAlerts({ conversations: { threads }, bids: [], sent: {}, requests: {}, now: Date.parse(iso), loadLib });
  const a1 = (await at("2026-10-21T16:00:00Z")).filter((a) => /problem/.test(a.title));
  assert.equal(a1.length, 1, "one problem alert");
  assert.equal(a1[0].title, "⚠️ HPD found a problem · ER05228");
  assert.match(a1[0].body, /^Joy-Ann: "Kindly see attached affidavit & invoice with highlighted errors\. Please make corrections & resubmit\." Fix it with the same dates/);
  assert.equal(a1[0].url, "/map/?view=all&map=1&board=1&omo=ER05228");
  const a2 = (await at("2026-10-22T13:00:00Z")).filter((a) => /problem/.test(a.title));
  assert.equal(a2[0]?.key, a1[0].key, "same key: sent once");
  assert.equal((await at("2026-10-28T13:00:00Z")).filter((a) => /problem/.test(a.title)).length, 0, "not after 3 days");
  console.log("PASS problem alert: HPD's 'highlighted errors… resubmit' -> one alert with their words, once, opens the board");
}

// ☀️ Morning briefing: once a weekday from 8 AM, the day in one alert.
{
  const threads = [
    { id: "od", subject: "72 HR POOR PERFORMANCE NOTICE - OMO#ER01987", omos: ["ER01987"], kind: "past due", people: ["Joy-Ann Lewis"], messages: [{ at: "2026-10-16T19:58:35Z", mine: false, hpd: true, from: "Lewis, Joy-Ann (HPD)", subject: "72 HR", text: "Notice lewisj@hpd.nyc.gov" }] },
  ];
  const bids = [{ omo: "ER1", bidDue: "2026-10-22", bidDueTime: "11:00 AM" }, { omo: "ER2", bidDue: "2026-10-22", bidDueTime: "2:00 PM" }, { omo: "ER3", bidDue: "2026-10-23", bidDueTime: "11:00 AM" }];
  const requests = { jobs: { EQ1: { rejectedAt: "2026-10-10" }, EQ2: { rejectedAt: "2026-10-01" }, EQ3: { rejectedAt: "2026-10-05" } } };
  const sent = { EQ3: { sentAt: "2026-10-08" } }; // fixed and sent after the rejection
  const b = await morningBriefing({ conversations: { threads }, bids, sent, requests, now: Date.parse("2026-10-22T12:30:00Z"), loadLib }); // Thu 8:30 AM NY
  assert.equal(b.key, "m:2026-10-22", "once a day");
  assert.equal(b.url, "/map/?view=all&map=1&today=1");
  assert.match(b.body, /🧾 2 bids due today \(first 11:00 AM\)/);
  assert.match(b.body, /⏰ 1 notice overdue \(ER01987\)/);
  assert.match(b.body, /💵 2 payment rejections to fix/);
  assert.equal(await morningBriefing({ conversations: { threads }, bids, sent, requests, now: Date.parse("2026-10-22T10:30:00Z"), loadLib }), null, "not before 8 AM");
  assert.equal(await morningBriefing({ conversations: { threads }, bids, sent, requests, now: Date.parse("2026-10-24T14:00:00Z"), loadLib }), null, "not on Saturday");
  assert.equal(b.title, "☀️ Good morning: 2 bids due today");
  // 🧾 Bid brief: priced ones counted with their total; with no late notice it opens the bids.
  const b2 = await morningBriefing({ conversations: { threads: [] }, bids, sent: {}, requests: {}, records: { "BID-ER1": { omo: "ER1", price: 1250, status: "saved" }, "BID-ER2": { omo: "ER2", price: 8150, status: "saved" } }, now: Date.parse("2026-10-22T12:30:00Z"), loadLib });
  assert.match(b2.body, /^🧾 2 bids due today \(first 11:00 AM\), 2 priced \(\$9,400\)$/);
  assert.equal(b2.url, "/map/?bids=1");
  const quiet = await morningBriefing({ conversations: { threads: [] }, bids: [], sent: {}, requests: {}, now: Date.parse("2026-10-22T12:30:00Z"), loadLib });
  assert.match(quiet.title, /nothing urgent today/);
  // 🌅 This week's maturity (plan, 25 Nov): open awarded jobs finishing in the next 7 days, with their money; sent/closed/late ones left out.
  const awards = [
    { OMO: "EM1", AwardDate: "2026-10-01", WorkCompletionDate: "2026-10-23", AwardAmount: "$1,200" },
    { OMO: "EM2", AwardDate: "2026-10-01", WorkCompletionDate: "2026-10-29", AwardAmount: "3,050" },
    { OMO: "EM3", AwardDate: "2026-10-01", WorkCompletionDate: "2026-10-25", AwardAmount: "900" },
    { OMO: "EM4", AwardDate: "2026-10-01", WorkCompletionDate: "2026-10-20", AwardAmount: "500" },
    { OMO: "EM5", AwardDate: "2026-10-01", WorkCompletionDate: "2026-11-15", AwardAmount: "700" },
  ];
  const b3 = await morningBriefing({ conversations: { threads: [] }, bids: [], sent: { EM3: { sentAt: "2026-10-21" } }, requests: {}, awards, closed: {}, now: Date.parse("2026-10-22T12:30:00Z"), loadLib });
  assert.equal(b3.body, "🏁 2 jobs to finish this week ($4,250) · 📷 After photos needed (due today/tomorrow): EM1");
  // 📷 After photos in the morning alert (plan, 27 Nov): a job due today/tomorrow with an After photo saved drops out; late ones are not named.
  const b5 = await morningBriefing({ conversations: { threads: [] }, bids: [], sent: {}, requests: {}, awards, closed: {}, records: { em1: { AfterPhotoCount: 2 } }, now: Date.parse("2026-10-22T12:30:00Z"), loadLib });
  assert.doesNotMatch(b5.body, /After photos needed/, "After photo saved: not named");
  assert.doesNotMatch(b3.body, /EM4/, "late job not in the After line");
  assert.equal(b3.title, "☀️ Good morning: your day");
  const b4 = await morningBriefing({ conversations: { threads: [] }, bids: [], sent: {}, requests: {}, awards: [awards[3], awards[4]], closed: {}, now: Date.parse("2026-10-22T12:30:00Z"), loadLib });
  assert.doesNotMatch(b4.body, /finish this week/, "no line when nothing matures this week");
  // 📅 Late return visits (auto upgrade, 25 Dec): 3 days or more with no After photo since, longest first.
  const rv = {
    ER1: { ReturnVisitAt: "2026-10-19T12:00:00Z" }, // 3 days: named
    er2: { ReturnVisitAt: "2026-10-17T12:00:00Z", WorkerAfterAt: "2026-10-16T12:00:00Z" }, // photo from before it was asked: named
    ER3: { ReturnVisitAt: "2026-10-20T12:00:00Z" }, // 2 days: too new
    ER4: { ReturnVisitAt: "2026-10-15T12:00:00Z", WorkerAfterAt: "2026-10-18T12:00:00Z" }, // his photo came in
    ER5: { ReturnVisitAt: "2026-10-15T12:00:00Z", HpdClosedReason: "Completed" }, // closed by HPD email
    ER6: { ReturnVisitAt: "2026-10-15T12:00:00Z" }, // closed in HPD's status
    ER7: { ReturnVisitAt: "2026-10-15T12:00:00Z" }, // sent to HPD since
    "TEST-0001": { ReturnVisitAt: "2026-10-15T12:00:00Z" },
  };
  const rvArgs = { conversations: { threads: [] }, bids: [], sent: { ER7: { sentAt: "2026-10-18" } }, requests: {}, closed: { ER6: { closedReason: "Work Not Started" } }, now: Date.parse("2026-10-22T12:30:00Z"), loadLib };
  const b6 = await morningBriefing({ ...rvArgs, records: rv });
  assert.equal(b6.body, "📅 return visits waiting, remind your worker: ER2 (5d), ER1 (3d)");
  assert.equal(b6.title, "☀️ Good morning: your day");
  const many = Object.fromEntries(["EA1", "EA2", "EA3", "EA4", "EA5", "EA6"].map((k) => [k, { ReturnVisitAt: "2026-10-18T12:00:00Z" }]));
  assert.match((await morningBriefing({ ...rvArgs, records: many })).body, /EA4 \(4d\) \+2$/);
  assert.doesNotMatch((await morningBriefing({ ...rvArgs, records: { ER3: rv.ER3, ER4: rv.ER4 } })).body, /return visit/);
  console.log(`PASS late return visits in the morning alert: "${b6.body}"`);
  console.log(`PASS morning briefing: weekdays from 8 AM, once a day: "${b.body}"; nothing before 8 or on weekends; a quiet day says so`);
}

// 🌆 Evening wrap-up: weekdays from 6 PM, what got done today and what's left.
{
  const at = (h) => `2026-10-22T${h}:00:00Z`; // Thursday; 22:30Z = 6:30 PM NY
  const records = {
    "BID-ER1": { sentAt: at("14"), status: "confirmed", bidDue: "2026-10-22" },
    "BID-ER2": { sentAt: at("15"), status: "sent", bidDue: "2026-10-23" },
    "BID-ER3": { sentAt: at("16"), status: "failed", bidDue: "2026-10-23" },
    "BID-ER9": { sentAt: "2026-10-21T15:00:00Z", status: "confirmed", bidDue: "2026-10-21" }, // yesterday
    "NOBID-ER4": { at: at("17"), faxedAt: at("17"), faxStatus: "confirmed" },
  };
  const threads = [{ id: "n1", subject: "24 HR POOR PERFORMANCE NOTICE - OMO#EQ1", omos: ["EQ1"], kind: "past due", people: ["L"], messages: [{ at: "2026-10-22T13:00:00Z", hpd: true, mine: false, from: "x@hpd.nyc.gov", subject: "24 HR", text: "x@hpd.nyc.gov" }, { at: at("15"), hpd: false, mine: true, from: "me", subject: "Re", text: "", files: ["a.pdf"] }] }];
  const bids = [{ omo: "ER2", bidDue: "2026-10-23", bidDueTime: "10:00 AM" }, { omo: "ER5", bidDue: "2026-10-23", bidDueTime: "11:30 AM" }, { omo: "ER6", bidDue: "2026-10-23", bidDueTime: "2:00 PM" }];
  const w = await eveningWrapup({ conversations: { threads }, bids, sent: {}, records, now: Date.parse("2026-10-22T22:30:00Z"), loadLib });
  assert.equal(w.key, "w:2026-10-22");
  assert.match(w.body, /📠 3 bids faxed \(1 confirmed, 1 waiting, 1 failed\)/);
  assert.match(w.body, /🚫 1 NO BID/);
  assert.match(w.body, /✉ 1 notice \/ request answered/);
  assert.match(w.body, /🧾 tomorrow: 2 bids to send \(first 11:30 AM\)/, "ER2 already sent for tomorrow");
  assert.equal(await eveningWrapup({ conversations: { threads }, bids, sent: {}, records, now: Date.parse("2026-10-22T20:30:00Z"), loadLib }), null, "not before 6 PM");
  console.log(`PASS evening wrap-up: weekdays from 6 PM, once a day: "${w.body}"`);
}

// 💵 Friday money report: Fridays from 2 PM, what HPD owes and what holds it up.
{
  const pip = { generatedAt: "2026-10-15T01:00:00Z", jobs: {
    EQ1: { status: "not paid yet", outstanding: 400, closed: false, lastDate: "2026-07-01" },
    EQ2: { status: "not paid yet", outstanding: 1000, closed: false, lastDate: "2026-10-01" },
    EQ3: { outstanding: 500, closed: true, lastDate: "2026-06-01" }, // closed: not owed
    EQ4: { outstanding: 0, closed: false, lastDate: "2026-10-01" },
  } };
  const payments = { generatedAt: "2026-10-22T01:00:00Z", recent: [{ date: "2026-10-20", status: "Paid", amount: 590 }, { date: "2026-10-21", status: "Paid", amount: 410 }, { date: "2026-10-01", status: "Paid", amount: 9999 }] };
  const requests = { jobs: { EQ1: { rejectedAt: "2026-10-10", rejectedTs: Date.parse("2026-10-10") }, EQ2: { rejectedAt: "2026-10-01", rejectedTs: Date.parse("2026-10-01") } } };
  const sent = { EQ2: { sentAt: "2026-10-05" } }; // EQ2 fixed and sent (still held until paid, but not "to fix")
  const fri = Date.parse("2026-10-23T19:00:00Z"); // Fri 3 PM NY
  const f = await moneyReport({ pip, payments, requests, sent, now: fri, loadLib });
  assert.equal(f.key, "f:2026-10-23", "once a Friday");
  assert.equal(f.title, "💵 Friday money: $1,400 owed");
  assert.match(f.body, /💰 HPD owes \$1,400 on 2 jobs/);
  assert.match(f.body, /✅ paid this week: \$1,000 \(2 payments\)/);
  assert.match(f.body, /💵 1 rejection to fix · \$1,400 held up/, "same numbers as the app (💰 To get paid)");
  assert.match(f.body, /⌛ oldest: EQ1 \$400 since 07\/01/);
  assert.doesNotMatch(f.body, /download/, "PIP numbers fresh");
  assert.match((await moneyReport({ pip, payments: null, requests, sent, now: fri })).body, /📥 PIP numbers from 10\/15: download the new summaries/, "old numbers: asks for new ones");
  assert.equal(await moneyReport({ pip, payments, requests, sent, now: Date.parse("2026-10-22T19:00:00Z") }), null, "not Thursday");
  assert.equal(await moneyReport({ pip, payments, requests, sent, now: Date.parse("2026-10-23T15:00:00Z") }), null, "not before 2 PM");
  console.log(`PASS Friday money report: Fridays from 2 PM: "${f.body}"`);
}

// 🗣 Voice + plain-words summary (owner, 22 Oct: "an actual voice: urgent email, message from Lewis, requesting
// documents, new invitation to bid, confirmation of award; summarize: they're looking for this work order").
{
  const { summarizeHpd, spokenAlert, cleanEmailText } = await loadLib("alert-summary");
  const gafurList = "Good day,\nThese are the list of OMOs that are missing documents, kindly submit the required documents.\n\n1. EP27489 – Affidavit and Invoice\n2. EP27382 - Affidavit and Invoice\n3. EP27310 – update / documents\n\nBest,\n\nDeoranie Gafur (She/Her)|Vendor Tracker\nAlternative Enforcement Program (AEP)";
  assert.equal(summarizeHpd({ kind: "request", subject: "Missing Documents", text: gafurList }), "Missing documents for 3 work orders: EP27489 affidavit and invoice, EP27382 affidavit and invoice and 1 more");
  assert.equal(summarizeHpd({ kind: "request", subject: "Missing Documents", text: "Good day,\nReceived.\n\nDeoranie Gafur (She/Her)|Vendor Tracker\n[cid:image001.png@01DD]<http://www.nyc.gov/x>" }), "They received it", "signature without 'Best,' and image tags dropped");
  assert.equal(summarizeHpd({ kind: "request", subject: "OMO#ER06498- STATUS UPDATE", text: "Good afternoon,\nKindly provide a status update on OMO#ER06498 as estimated date of completion has passed.\nThank you,\nJoy", omo: "ER06498" }), "They want a status update on ER06498: the completion date has passed");
  assert.equal(summarizeHpd({ kind: "request", subject: "OMO#ER01919- INCOMPLETE INVOICE", text: "Please see attached.", omo: "ER01919" }), "Incomplete invoice on ER01919");
  assert.equal(summarizeHpd({ kind: "notice", subject: "24 HR POOR PERFORMANCE NOTICE - OMO#EQ31364", text: "Please submit the affidavit and invoice within 24 hours.", omo: "EQ31364" }), "24-hour notice: they want the affidavit and invoice for EQ31364");
  assert.ok(!/wrote:|earlier/.test(cleanEmailText("Thanks for the update.\n\nOn Mon, Oct 20, 2026 at 9:00 AM Lewis wrote:\n> earlier text")), "quoted email left out");
  const say = (n) => spokenAlert(n);
  assert.equal(say({ kind: "award", title: "💰 You won · ER07640!", omo: "ER07640" }), "Confirmation of award! You won work order E R 0 7 6 4 0.");
  // Bids: no work order, just how many (22 Oct).
  assert.equal(say({ kind: "bid", title: "🧾 New invitation to bid · ER07749", omo: "ER07749", text: "1234 Main St · due 10/24 11:00 AM" }), "New invitation to bid.");
  assert.equal(say({ kind: "bid", title: "🧾 3 new invitations to bid" }), "You have 3 new invitations to bid.");
  assert.match(say({ kind: "notice", title: "⏱ 24-hour notice · EQ31364 from Joy-Ann Lewis", omo: "EQ31364", who: "Joy-Ann Lewis", text: "24-hour notice: they want the affidavit and invoice for EQ31364" }), /^New email\. 24-hour notice from Lewis, work order E Q 3 1 3 6 4\. 24-hour notice: they want the affidavit and invoice for E Q 3 1 3 6 4$/);
  assert.match(say({ kind: "request", title: "📋 Deoranie Gafur asked for documents", who: "Deoranie Gafur", text: "Missing documents for 3 work orders: EP27489 affidavit and invoice" }), /^Request from Gafur, requesting documents\. Missing documents for 3 work orders: E P 2 7 4 8 9 affidavit and invoice$/);
  assert.equal(say({ kind: "request", title: "📋 Deoranie Gafur replied", who: "Deoranie Gafur", text: "They received it" }), "Gafur replied: received.");
  assert.match(say({ kind: "message", title: "📩 Joy-Ann Lewis wrote · ER06498", omo: "ER06498", who: "Joy-Ann Lewis", text: "Kindly provide a status update on OMO#ER06498" }), /^Email from Lewis, work order E R 0 6 4 9 8\. Kindly provide a status update on work order E R 0 6 4 9 8$/);
  console.log(`PASS voice + summary: Gafur's list -> "Missing documents for 3 work orders: EP27489 affidavit and invoice…"; "Received." / status update / incomplete invoice / 24-hour notice summarized; spoken: award, invitation, urgent notice, request, message with work orders read letter by letter`);
}

// 🎤 What the phone heard -> the search (22 Oct).
{
  const { spokenSearch } = await loadLib("job-search");
  assert.equal(spokenSearch("E R 0 8 2 8 3"), "ER08283");
  assert.equal(spokenSearch("er 08283."), "ER08283");
  assert.equal(spokenSearch("Find the job with mini split"), "mini split");
  assert.equal(spokenSearch("search for 3619 Bedford Avenue"), "3619 Bedford Avenue");
  console.log("PASS voice search words: spelled job numbers join up (E R 0 8 2 8 3 -> ER08283), 'find the job with' is dropped");
}

// 🗣 The voice helper: what was said -> what to do (22 Oct).
{
  const { parseCommand, findJobRef } = await loadLib("voice-agent");
  const p = (s) => parseCommand(s);
  assert.deepEqual(p("I finished ER01987"), { intent: "outcome", outcome: "WORK_COMPLETED", ref: "ER01987" });
  assert.deepEqual(p("Hey, I finished this job"), { intent: "outcome", outcome: "WORK_COMPLETED", ref: "" }, "this job = the one on screen");
  assert.deepEqual(p("job E R 0 1 9 8 7 is done"), { intent: "outcome", outcome: "WORK_COMPLETED", ref: "ER01987" });
  assert.deepEqual(p("no access at 707 east 189"), { intent: "outcome", outcome: "NO_ACCESS_1_WAITING_72H", ref: "707 east 189" });
  assert.equal(p("the tenant refused").outcome, "REFUSED_ACCESS");
  assert.equal(p("we did part of the job").outcome, "PARTIAL_WORK");
  assert.equal(p("read me the new bids").intent, "bids");
  assert.equal(p("what do I have today").intent, "today");
  assert.equal(p("which notices are open").intent, "notices");
  assert.deepEqual(p("read me this job"), { intent: "read-job", ref: "" });
  assert.equal(p("yes").intent, "yes");
  assert.equal(p("no").intent, "no");
  assert.deepEqual(p("mini split"), { intent: "search", text: "mini split" }, "plain words stay a search");
  assert.deepEqual(p("completed jobs"), { intent: "search", text: "completed jobs" });
  const jobs = [{ id: "ER01987", a: "707 EAST 189 STREET, 10458" }, { id: "EQ1", a: "707 EAST 189 STREET, 10458" }, { id: "EQ2", a: "12 MAPLE ST" }];
  assert.equal(findJobRef("ER01987", jobs, (j) => j.id, (j) => j.a).id, "ER01987");
  assert.equal(findJobRef("12 maple", jobs, (j) => j.id, (j) => j.a).id, "EQ2");
  assert.equal(findJobRef("707 east 189", jobs, (j) => j.id, (j) => j.a), "many", "two jobs at one address: ask for the number");
  console.log("PASS voice helper words: finished / no access / refused / partial with the job number, an address or 'this job'; bids / today / notices / read the job; yes / no; plain words stay a search");
}

// 🗣 Free questions go to the AI with the app's facts; commands and plain words don't (22 Oct).
{
  const { parseCommand } = await loadLib("voice-agent");
  assert.deepEqual(parseCommand("Which bid is the easiest to win today?"), { intent: "ask", question: "Which bid is the easiest to win today?" });
  assert.equal(parseCommand("how much money is HPD holding").intent, "ask");
  assert.equal(parseCommand("what does Gafur still need from me").intent, "ask");
  assert.equal(parseCommand("what do I have today").intent, "today", "commands first");
  assert.equal(parseCommand("read me the new bids").intent, "bids");
  assert.equal(parseCommand("mini split").intent, "search");
  const { aiAnswer, askFacts } = await import("../server/ai-draft.mjs");
  assert.equal(askFacts({ question: "" }), null);
  const ask = askFacts({ question: "Which bid is easiest?", facts: { openBids: [{ job: "ER1", work: "Door closer · 1 door" }] } });
  let sent = null;
  const env = { AI: { run: async (model, input) => { sent = input; return { response: "**ER1**, the door closer, is your easiest one." }; } } };
  const a = await aiAnswer(env, ask);
  assert.equal(a.ai, true);
  assert.equal(a.text, "ER1, the door closer, is your easiest one.", "no markdown in what's spoken");
  assert.match(sent.messages[0].content, /the facts \(JSON\) only/);
  assert.match(sent.messages[0].content, /APP GUIDE/);
  assert.match(sent.messages[1].content, /Door closer/);
  assert.deepEqual(await aiAnswer({}, ask), { ai: false, reason: "not-set-up" });
  console.log("PASS free questions: questions -> AI with the app's facts (facts only, short, no markdown), commands and plain words stay; not set up -> says so");
}

// "which jobs I want today" (won, misheard) + "read me the description" (22 Oct).
{
  const { parseCommand } = await loadLib("voice-agent");
  assert.deepEqual(parseCommand("which jobs I want today"), { intent: "awards", days: 0, label: "today", describe: false });
  assert.equal(parseCommand("which jobs I want today read me the description").describe, true);
  assert.equal(parseCommand("read me the description of the jobs I won today").intent, "awards");
  assert.notEqual(parseCommand("I want to see the map").intent, "awards", "'want' alone isn't won");
  console.log("PASS won misheard as want: with 'jobs' and a day it's the wins; 'read me the description' reads each one");
}

// 📱 Text the tenant: the ready text, the Messages link, and when to call (22 Oct).
{
  const { tenantTextDraft, smsHref, tenantStep } = await loadLib("tenant-text");
  const text = tenantTextDraft({ name: "NELLY ROSERIO", address: "707 EAST 189 STREET, 10458", apt: "3B", job: "Door closer · 1 door", omo: "ER05729" });
  assert.equal(text, "Hello Nelly, this is Jot from United Angel Construction, the contractor NYC HPD assigned to the repair at 707 EAST 189 STREET, apt 3B (HPD work order ER05729). The work: Door closer, 1 door. When is a good day and time for us to come? Please reply here or call this number. Thank you!");
  // A long job: the summary, not every line (29 Oct).
  const { tenantJobSummary } = await loadLib("tenant-text");
  const long = tenantJobSummary("Trace & repair leak (repair), Plumbing, Replace ceiling (60 sq ft), Paint ceiling (60 sq ft), Replace floor tiles (20 sq ft), Replace vanity, Replace toilet seat");
  assert.ok(long.length <= 160, long);
  assert.match(long, /^Trace & repair leak \(repair\), Plumbing, Replace ceiling/);
  assert.ok(!/toilet seat/.test(long), "not every detail");
  assert.equal(smsHref("(347) 555-0100", "Hi there", "iPhone"), "sms:3475550100&body=Hi%20there");
  assert.equal(smsHref("347-555-0100", "Hi", "Android"), "sms:3475550100?body=Hi");
  const texted = "2026-10-22T19:40:00Z"; // Thu 3:40 PM NY
  assert.equal(tenantStep({}).state, "none");
  assert.equal(tenantStep({ TenantTextedAt: texted }, Date.parse("2026-10-22T22:00:00Z")).state, "waiting", "same day: wait");
  assert.equal(tenantStep({ TenantTextedAt: texted }, Date.parse("2026-10-23T12:30:00Z")).state, "call", "next morning 8:30: call");
  assert.equal(tenantStep({ TenantTextedAt: texted }, Date.parse("2026-10-23T11:00:00Z")).state, "waiting", "next day before 8 AM: not yet");
  assert.equal(tenantStep({ TenantTextedAt: texted, TenantRepliedAt: "2026-10-22T20:00:00Z" }, Date.parse("2026-10-22T20:05:00Z")).state, "call", "they replied: call back");
  assert.equal(tenantStep({ TenantTextedAt: texted, FieldArrivedAt: "2026-10-23T14:00:00Z" }, Date.parse("2026-10-23T15:00:00Z")).state, "none", "visited: nothing to do");
  // The phone reminder: once per text, working hours.
  const recs = { EQ17776: { TenantTextedAt: texted } };
  const a = await findAlerts({ conversations: { threads: [] }, bids: [], sent: {}, requests: {}, now: Date.parse("2026-10-23T13:30:00Z"), loadLib, records: recs, addresses: { EQ17776: "707 EAST 189 STREET, 10458" } });
  const call = a.filter((x) => /Call the tenant/.test(x.title));
  assert.equal(call.length, 1);
  assert.equal(call[0].title, "📞 Call the tenant at 707 EAST 189 STREET");
  assert.equal((await findAlerts({ conversations: { threads: [] }, bids: [], sent: {}, requests: {}, now: Date.parse("2026-10-23T13:30:00Z"), loadLib, records: recs, addresses: {} })).find((x) => /Call the tenant/.test(x.title)).key, call[0].key, "same key: sent once");
  console.log(`PASS tenant text: "${text.slice(0, 60)}…", Messages link (iPhone / Android), wait same day, call next morning / after a reply, nothing after a visit; phone reminder once`);
}

// 🗣 Doing things by voice (in-app request 22 Oct: "talk and get everything done").
{
  const { parseCommand } = await loadLib("voice-agent");
  const p = (s) => parseCommand(s);
  assert.deepEqual(p("text the tenant"), { intent: "text-tenant", ref: "" });
  assert.deepEqual(p("send a text to the tenant for EQ15239"), { intent: "text-tenant", ref: "EQ15239" });
  assert.deepEqual(p("call the tenant"), { intent: "call-tenant", ref: "" });
  assert.deepEqual(p("take me to the next stop"), { intent: "navigate", ref: "", next: true });
  assert.deepEqual(p("navigate to 707 east 189"), { intent: "navigate", ref: "707 east 189", next: false });
  assert.deepEqual(p("I'm here"), { intent: "arrived", ref: "" });
  assert.deepEqual(p("open job E R 0 8 2 8 3"), { intent: "open", ref: "ER08283" });
  assert.equal(p("I finished this job").intent, "outcome", "the earlier commands still work");
  assert.equal(p("mini split").intent, "search");
  console.log("PASS voice actions: text / call the tenant, navigate (a job or the next stop), I'm here, open a job; earlier commands unchanged");
}

// 🗣 "Plan my day" (22 Oct).
{
  const { parseCommand } = await loadLib("voice-agent");
  for (const s of ["plan my day", "build my route", "where should I go first", "make today's route"]) assert.equal(parseCommand(s).intent, "plan", s);
  assert.equal(parseCommand("take me to the next stop").intent, "navigate");
  console.log("PASS plan my day: 'plan my day' / 'build my route' / 'where should I go first' plan Today's route");
}

// 🗣 Notices and paperwork by voice (22 Oct).
{
  const { parseCommand } = await loadLib("voice-agent");
  assert.deepEqual(parseCommand("answer the notice for E R 0 1 9 8 7"), { intent: "reply-notice", ref: "ER01987", who: "" });
  assert.deepEqual(parseCommand("reply to Lewis"), { intent: "reply-notice", ref: "", who: "lewis" });
  assert.deepEqual(parseCommand("send the package for EQ17776"), { intent: "paperwork", ref: "EQ17776" });
  assert.equal(parseCommand("do the paperwork for this job").intent, "paperwork");
  console.log("PASS notices / paperwork by voice: answer the notice for a job / reply to Lewis or Gafur; do the paperwork / send the package");
}

// 🗣 Several questions in one sentence, and sentences that aren't commands (23 Oct "make AI much better").
{
  const { parseCommand, splitCommands } = await loadLib("voice-agent");
  assert.deepEqual(splitCommands("how many jobs did I win today and what bids are due tomorrow"), ["how many jobs did I win today", "what bids are due tomorrow"]);
  assert.deepEqual(splitCommands("read me the new bids then plan my day"), ["read me the new bids", "plan my day"]);
  assert.deepEqual(splitCommands("what do I have today? which notices are open?"), ["what do I have today", "which notices are open"]);
  assert.deepEqual(splitCommands("HOW MAY JOBS I WON TODAY READ ME DESCRIPTION"), ["HOW MAY JOBS I WON TODAY READ ME DESCRIPTION"], "the wins, read out: one thing");
  assert.deepEqual(splitCommands("fire escape ladder"), ["fire escape ladder"]);
  assert.equal(parseCommand("anything new from Gafur").intent, "ask", "said like a sentence: the AI");
  for (const s of ["mini split", "fire escape ladder", "jobs in brooklyn", "707 east 189"]) assert.equal(parseCommand(s).intent, "search", s);
  console.log("PASS many questions at once: split only when every part is understood; sentences go to the AI; searches stay searches");
}

// 🧠 Memory of the last list: "read me the descriptions" / "the first one" / "number two" (23 Oct).
{
  const { parseCommand } = await loadLib("voice-agent");
  assert.deepEqual(parseCommand("read me the descriptions"), { intent: "read-job", ref: "", all: true });
  assert.deepEqual(parseCommand("the second one"), { intent: "read-job", ref: "", pick: 2 });
  assert.deepEqual(parseCommand("what about number two"), { intent: "read-job", ref: "", pick: 2 });
  assert.deepEqual(parseCommand("read me this job"), { intent: "read-job", ref: "" });
  console.log("PASS memory words: the descriptions / the first one / number two pick from what was just listed");
}

// 💰 Award alert with where and what, and 💵 paid alerts (owner, 23 Oct: "build award alert and paid alert").
{
  const now = Date.parse("2026-10-23T15:00:00Z");
  const threads = [{ id: "aw1", subject: "Confirmation of Award - OMO# ER05729", omos: ["ER05729"], kind: "award", messages: [{ at: "2026-10-23T14:00:00Z", hpd: true, mine: false, from: "HPD ERP <erp@hpd.nyc.gov>", subject: "Confirmation of Award - OMO# ER05729", text: "You have been awarded OMO ER05729." }] }];
  const a = await findAlerts({ conversations: { threads }, bids: [], sent: {}, requests: {}, now, loadLib,
    addresses: { ER05729: "500 FT WASHINGTON AVENUE, 10033", EQ11111: "1 TEST STREET, 11111" },
    descriptions: { ER05729: "Remove and replace defective door lock at apartment entrance door." },
    payments: { recent: [{ date: "2026-10-21", status: "Paid", id: "EFT DSB 1", amount: 10629 }, { date: "2026-09-01", status: "Paid", id: "EFT DSB 0", amount: 500 }] },
    pip: { jobs: { EQ11111: { status: "paid", paid: 1250, outstanding: 0, lastDate: "2026-10-20" }, EQ22222: { status: "paid", paid: 900, outstanding: 0, lastDate: "2026-08-01" }, EQ33333: { status: "not paid yet", paid: 0, outstanding: 300, lastDate: "2026-10-22" } } } });
  const award = a.find((x) => x.tag === "a-ER05729");
  assert.ok(award, "award alert");
  assert.equal(award.title, "💰 You won ER05729 · 500 FT WASHINGTON AVENUE");
  assert.match(award.body, /lock/i, "the work in plain words");
  const paid = a.filter((x) => /^💵/.test(x.title));
  assert.deepEqual(paid.map((x) => x.title).sort(), ["💵 HPD paid you $10,629", "💵 Paid · EQ11111"], "recent payments only, not old ones or unpaid jobs");
  assert.match(paid.find((x) => x.title.includes("EQ11111")).body, /\$1,250 · 1 TEST STREET/);
  console.log("PASS award + paid alerts: 'You won ER05729 · 500 FT WASHINGTON AVENUE' with the work; 'HPD paid you $10,629' and 'Paid · EQ11111 $1,250'; old payments and unpaid jobs stay quiet");
}

// 📅 An appointment within the next hour rings once (23 Oct), even with the app closed.
{
  const now = Date.parse("2026-10-26T13:20:00Z"); // 9:20 AM New York
  const recs = {
    EQ15239: { Appointment: { date: "2026-10-26", start: "10:00", end: "11:00", state: "requested", contact: "Maria", phone: "", note: "", reminder: 60 } },
    EQ17776: { Appointment: { date: "2026-10-26", start: "14:00", end: "15:00", state: "confirmed", contact: "Tenant", phone: "", note: "", reminder: 60 } },
    EQ18710: { Appointment: { date: "2026-10-26", start: "09:45", end: "10:45", state: "cancelled", contact: "X", phone: "", note: "", reminder: 60 } },
  };
  const a = await findAlerts({ conversations: { threads: [] }, bids: [], sent: {}, requests: {}, now, loadLib, records: recs, addresses: { EQ15239: "1207 1 AVENUE, 10065" } });
  const ap = a.filter((x) => String(x.tag).startsWith("ap-"));
  assert.deepEqual(ap.map((x) => x.tag), ["ap-EQ15239"], "only the one within the hour, not later ones or cancelled ones");
  assert.equal(ap[0].title, "📅 Appointment in 40 min · 1207 1 AVENUE");
  assert.match(ap[0].body, /EQ15239 · Mon 10\/26 · 10–11 AM · Maria/);
  console.log("PASS appointment alert: 'Appointment in 40 min · 1207 1 AVENUE' once; later and cancelled ones stay quiet");
}

// 🔒 2nd try due (31 Oct): a no-access job past its 72 hours rings once from 10 AM on a weekday; not before 10, not on the
// weekend (Monday instead), not when the 2nd try is saved or isn't due yet.
{
  const recs = {
    EQ15239: { FieldOutcome: "NO_ACCESS_1_WAITING_72H", NoAccessFirstAttemptAt: "2026-10-23T15:00:00Z" },
    EQ17776: { FieldOutcome: "NO_ACCESS_1_WAITING_72H", NoAccessFirstAttemptAt: "2026-10-23T15:00:00Z", NoAccessSecondAttemptAt: "2026-10-26T15:00:00Z" },
    EQ18710: { FieldOutcome: "NO_ACCESS_1_WAITING_72H", NoAccessFirstAttemptAt: "2026-10-25T15:00:00Z" },
  };
  const at = async (iso) => (await findAlerts({ conversations: { threads: [] }, bids: [], sent: {}, requests: {}, now: Date.parse(iso), loadLib, records: recs, addresses: { EQ15239: "1207 1 AVENUE, 10065" } })).filter((x) => String(x.tag).startsWith("t2-"));
  assert.equal((await at("2026-10-24T15:00:00Z")).length, 0, "Saturday: no alert");
  assert.equal((await at("2026-10-26T13:30:00Z")).length, 0, "Monday 9:30 AM: not before 10");
  const mon = await at("2026-10-26T14:30:00Z"); // Monday 10:30 AM New York
  assert.deepEqual(mon.map((x) => x.tag), ["t2-EQ15239"], "only the one due, not the saved 2nd try or the one due Wednesday");
  assert.equal(mon[0].title, "🔒 2nd try due · 1207 1 AVENUE");
  assert.match(mon[0].body, /EQ15239: no access Fri 10\/23\. Knock again/);
  assert.equal((await at("2026-10-27T15:00:00Z")).find((x) => x.tag === "t2-EQ15239").key, mon[0].key, "same key: sent once");
  console.log("PASS 2nd try alert: '2nd try due · 1207 1 AVENUE' once from 10 AM on a weekday; weekend, before 10, saved or not yet due stay quiet");
}

// Quiet hours: no alerts 9 PM - 7 AM New York, except 24-hour notices and emergencies; held ones wait for morning.
{
  const at = (iso) => Date.parse(iso);
  assert.equal(quietHours(at("2026-11-03T02:30:00Z")), true, "9:30 PM EST is quiet");
  assert.equal(quietHours(at("2026-11-03T11:30:00Z")), true, "6:30 AM EST is quiet");
  assert.equal(quietHours(at("2026-11-03T12:30:00Z")), false, "7:30 AM EST is not quiet");
  assert.equal(quietHours(at("2026-11-03T20:00:00Z")), false, "3 PM EST is not quiet");
  const list = [{ kind: "bid" }, { kind: "notice" }, { kind: "urgent" }, { kind: "message" }, { kind: "award" }];
  const night = holdQuiet(list, at("2026-11-03T04:00:00Z"));
  assert.deepEqual(night.send.map((a) => a.kind), ["notice", "urgent"]);
  assert.equal(night.held.length, 3);
  assert.equal(holdQuiet(list, at("2026-11-03T16:00:00Z")).send.length, 5, "daytime sends everything");
  console.log("quiet hours ok");
}

// ⏰ 7 AM alert for jobs due soon (plan, 21 Nov): weekdays from 7 AM, awarded jobs late or due within 2 days, once a day.
{
  const awards = [
    { OMO: "ER07567", AwardDate: "11/10/26", WorkCompletionDate: "11/20/26" }, // 3 days late on Mon 11/23
    { OMO: "ER09417", AwardDate: "11/05/26", WorkCompletionDate: "11/25/26" }, // 2 days left
    { OMO: "ER09500", AwardDate: "11/05/26", WorkCompletionDate: "12/10/26" }, // far off: left out
    { OMO: "ER01000", AwardDate: "11/01/26", WorkCompletionDate: "11/22/26" }, // paperwork sent: left out
  ];
  const sent = { ER01000: { sentAt: "2026-11-20" } };
  const a = await dueSoonAlert({ awards, sent, closed: {}, now: Date.parse("2026-11-23T12:05:00Z"), loadLib }); // Mon 7:05 AM NY
  assert.equal(a.key, "ds:2026-11-23");
  assert.equal(a.title, "⏰ Finish dates: 1 late, 1 due in 2 days");
  assert.equal(a.body, "ER07567 3 days late · ER09417 2 days left");
  assert.equal(a.kind, "urgent");
  assert.equal(a.url, "/");
  assert.equal(await dueSoonAlert({ awards, sent, closed: {}, now: Date.parse("2026-11-23T11:30:00Z"), loadLib }), null, "not before 7 AM");
  assert.equal(await dueSoonAlert({ awards, sent, closed: {}, now: Date.parse("2026-11-21T15:00:00Z"), loadLib }), null, "not on Saturday");
  assert.equal(await dueSoonAlert({ awards: awards.slice(2), sent, closed: {}, now: Date.parse("2026-11-23T12:05:00Z"), loadLib }), null, "nothing due: no alert");
  const viaFind = await findAlerts({ conversations: { threads: [] }, bids: [], sent, requests: {}, awards, closed: {}, now: Date.parse("2026-11-23T12:05:00Z"), loadLib });
  assert.ok(viaFind.some((x) => x.key === "ds:2026-11-23"), "findAlerts includes the due-soon alert");
  console.log("due soon alert ok");
}

// 🔔 3 PM check for jobs due today (plan item 28): weekdays 3-8 PM, open awarded jobs whose finish date is today.
{
  const awards = [
    { OMO: "ER07567", AwardDate: "11/10/26", WorkCompletionDate: "11/23/26" }, // due today (Mon 11/23)
    { OMO: "ER07568", AwardDate: "11/10/26", WorkCompletionDate: "11/23/26" }, // due today but paperwork sent: left out
    { OMO: "ER09417", AwardDate: "11/05/26", WorkCompletionDate: "11/20/26" }, // late, not due today: left out
    { OMO: "ER09500", AwardDate: "11/05/26", WorkCompletionDate: "11/24/26" }, // tomorrow: left out
  ];
  const sent = { ER07568: { sentAt: "2026-11-23" } };
  const a = await dueTodayAlert({ awards, sent, closed: {}, now: Date.parse("2026-11-23T20:05:00Z"), loadLib }); // Mon 3:05 PM NY
  assert.equal(a.key, "dt:2026-11-23");
  assert.equal(a.title, "🔔 1 job due today not done yet");
  assert.ok(a.body.startsWith("ER07567: "), a.body);
  assert.equal(a.kind, "urgent");
  assert.equal(a.url, "/map/?view=all&map=1&omo=ER07567");
  assert.equal(await dueTodayAlert({ awards, sent, closed: {}, now: Date.parse("2026-11-23T19:55:00Z"), loadLib }), null, "not before 3 PM");
  assert.equal(await dueTodayAlert({ awards, sent, closed: {}, now: Date.parse("2026-11-21T20:05:00Z"), loadLib }), null, "not on Saturday");
  assert.equal(await dueTodayAlert({ awards, sent: { ...sent, ER07567: { sentAt: "2026-11-23" } }, closed: {}, now: Date.parse("2026-11-23T20:05:00Z"), loadLib }), null, "all done: no alert");
  const two = await dueTodayAlert({ awards: [...awards, { OMO: "ER01234", AwardDate: "11/10/26", WorkCompletionDate: "11/23/26" }], sent, closed: {}, now: Date.parse("2026-11-23T20:05:00Z"), loadLib });
  assert.equal(two.title, "🔔 2 jobs due today not done yet");
  assert.equal(two.url, "/");
  const viaFind = await findAlerts({ conversations: { threads: [] }, bids: [], sent, requests: {}, awards, closed: {}, now: Date.parse("2026-11-23T20:05:00Z"), loadLib });
  assert.ok(viaFind.some((x) => x.key === "dt:2026-11-23"), "findAlerts includes the due-today alert");
  console.log("due today alert ok");
}

// 🏁 Due tomorrow in the 6 PM wrap-up (plan item 31): open awarded jobs whose HPD finish date is tomorrow.
{
  const awards = [
    { OMO: "ER09500", AwardDate: "11/05/26", WorkCompletionDate: "11/24/26" }, // tomorrow (Tue 11/24)
    { OMO: "ER09501", AwardDate: "11/05/26", WorkCompletionDate: "11/24/26" }, // tomorrow but paperwork sent: left out
    { OMO: "ER07567", AwardDate: "11/10/26", WorkCompletionDate: "11/23/26" }, // today: left out
    { OMO: "ER09600", AwardDate: "11/05/26", WorkCompletionDate: "11/30/26" }, // next week: left out
  ];
  const sent = { ER09501: { sentAt: "2026-11-23" } };
  const w = await eveningWrapup({ conversations: { threads: [] }, bids: [], sent, records: {}, now: Date.parse("2026-11-23T23:30:00Z"), loadLib, awards, closed: {} }); // Mon 6:30 PM NY
  assert.match(w.body, /🏁 finish tomorrow: ER09500$/, w.body);
  const none = await eveningWrapup({ conversations: { threads: [] }, bids: [], sent: { ...sent, ER09500: { sentAt: "2026-11-23" } }, records: {}, now: Date.parse("2026-11-23T23:30:00Z"), loadLib, awards, closed: {} });
  assert.doesNotMatch(none.body, /finish tomorrow/, "all done: not named");
  const viaFind = await findAlerts({ conversations: { threads: [] }, bids: [], sent, requests: {}, awards, closed: {}, now: Date.parse("2026-11-23T23:30:00Z"), loadLib });
  assert.ok(viaFind.some((x) => x.key === "w:2026-11-23" && /finish tomorrow: ER09500/.test(x.body)), "findAlerts passes the jobs to the wrap-up");
  console.log(`PASS wrap-up names jobs due tomorrow: "${w.body}"`);
}

// 📷 Evening After-photo reminder (plan item 47): jobs due in 2 days or late with Before photos but no After.
{
  const awards = [
    { OMO: "ER09500", AwardDate: "11/05/26", WorkCompletionDate: "11/24/26" }, // tomorrow, Before only: named
    { OMO: "ER09501", AwardDate: "11/05/26", WorkCompletionDate: "11/25/26" }, // in 2 days, Before + After: left out
    { OMO: "ER09502", AwardDate: "11/05/26", WorkCompletionDate: "11/20/26" }, // late, Before only: named
    { OMO: "ER09600", AwardDate: "11/05/26", WorkCompletionDate: "11/30/26" }, // next week, Before only: left out
    { OMO: "ER09700", AwardDate: "11/05/26", WorkCompletionDate: "11/24/26" }, // tomorrow, no photos: left out
  ];
  const records = { ER09500: { BeforePhotoCount: 3 }, ER09501: { BeforePhotoCount: 2, AfterPhotoCount: 2 }, ER09502: { BeforePhotoCount: 1 }, ER09600: { BeforePhotoCount: 4 } };
  const w = await eveningWrapup({ conversations: { threads: [] }, bids: [], sent: {}, records, now: Date.parse("2026-11-23T23:30:00Z"), loadLib, awards, closed: {} });
  assert.match(w.body, /📷 After photos still missing: (ER09500, ER09502|ER09502, ER09500)$/, w.body);
  const none = await eveningWrapup({ conversations: { threads: [] }, bids: [], sent: {}, records: { ...records, ER09500: { BeforePhotoCount: 3, AfterPhotoCount: 1 }, ER09502: { BeforePhotoCount: 1, AfterPhotoCount: 2 } }, now: Date.parse("2026-11-23T23:30:00Z"), loadLib, awards, closed: {} });
  assert.doesNotMatch(none.body, /After photos/, "all have After: not named");
  console.log(`PASS wrap-up names jobs missing After photos: "${w.body}"`);
}

// 🌆 Plan item 23: places still missing a photo in the evening wrap-up (Clock out anyway today, WorkerClockLeft).
{
  const records = {
    ER09900: { WorkerClockKind: "out", WorkerClockAt: "2026-11-23T20:10:00Z", WorkerClockLeft: "Bathroom · #3 Hopper door" }, // today: named
    ER09901: { WorkerClockKind: "out", WorkerClockAt: "2026-11-22T20:10:00Z", WorkerClockLeft: "Kitchen" }, // yesterday: left out
    ER09902: { WorkerClockKind: "out", WorkerClockAt: "2026-11-23T21:00:00Z", WorkerClockLeft: "" }, // every place done: left out
    ER09903: { WorkerClockKind: "in", WorkerClockAt: "2026-11-23T21:30:00Z", WorkerClockLeft: "Hallway" }, // clocked back in: left out
  };
  const w = await eveningWrapup({ conversations: { threads: [] }, bids: [], sent: {}, records, now: Date.parse("2026-11-23T23:30:00Z"), loadLib });
  assert.match(w.body, /📍 places with no after photo: ER09900 \(Bathroom · #3 Hopper door\)$/, w.body);
  const none = await eveningWrapup({ conversations: { threads: [] }, bids: [], sent: {}, records: { ER09901: records.ER09901 }, now: Date.parse("2026-11-23T23:30:00Z"), loadLib });
  assert.doesNotMatch(none.body, /places with no after photo/, "yesterday's clock out is not today's");
  console.log(`PASS wrap-up names today's places with no after photo: "${w.body}"`);
}

// 🏁 Work done, not sent (plan item 50): work done or After photos saved 2+ days ago, paperwork not sent to HPD.
{
  const awards = [
    { OMO: "ER09800", AwardDate: "11/05/26", WorkCompletionDate: "11/28/26" }, // work completed 11/20, not sent: named
    { OMO: "ER09801", AwardDate: "11/05/26", WorkCompletionDate: "11/28/26" }, // After photos arrived 11/20: named
    { OMO: "ER09802", AwardDate: "11/05/26", WorkCompletionDate: "11/28/26" }, // After photos arrived last night: too new
    { OMO: "ER09803", AwardDate: "11/05/26", WorkCompletionDate: "11/28/26" }, // work completed 11/19 but sent: left out
    { OMO: "ER09804", AwardDate: "11/05/26", WorkCompletionDate: "11/28/26" }, // After photos 11/19 but HPD closed it: left out
  ];
  const records = {
    ER09800: { FieldOutcome: "WORK_COMPLETED", ActualWorkCompletionDate: "2026-11-20" },
    ER09801: { BeforePhotoCount: 2, AfterPhotoCount: 3, WorkerNewAt: "2026-11-20T15:00:00Z" },
    ER09802: { BeforePhotoCount: 2, AfterPhotoCount: 1, WorkerNewAt: "2026-11-23T01:00:00Z" },
    ER09803: { FieldOutcome: "WORK_COMPLETED", ActualWorkCompletionDate: "2026-11-19" },
    ER09804: { AfterPhotoCount: 2, AfterPhotoAt: "2026-11-19T15:00:00Z" },
  };
  const now = Date.parse("2026-11-23T23:30:00Z");
  const w = await eveningWrapup({ conversations: { threads: [] }, bids: [], sent: { ER09803: { at: "2026-11-21" } }, records, now, loadLib, awards, closed: { ER09804: true } });
  assert.match(w.body, /🏁 work done, not sent to HPD: ER09800 \(3d\), ER09801 \(3d\)$/, w.body);
  assert.doesNotMatch(w.body, /ER0980[234]/, "too new, sent or closed: left out");
  const quiet = await eveningWrapup({ conversations: { threads: [] }, bids: [], sent: { ER09800: true, ER09801: true, ER09803: true }, records, now, loadLib, awards, closed: { ER09804: true } });
  assert.doesNotMatch(quiet.body, /not sent to HPD/, "all sent: no line");
  console.log(`PASS wrap-up names work done, not sent: "${w.body}"`);
}
// ⏳ Stuck jobs in the 6 PM alert (plan item 52): Before photos 3+ days old, no After yet, longest stuck first.
{
  const awards = [
    { OMO: "ER09810", AwardDate: "11/05/26", WorkCompletionDate: "11/30/26" }, // Before 11/18, no After: stuck 5d
    { OMO: "ER09811", AwardDate: "11/05/26", WorkCompletionDate: "12/10/26" }, // worker Before 11/15, no After: stuck 8d
    { OMO: "ER09812", AwardDate: "11/05/26", WorkCompletionDate: "11/30/26" }, // Before yesterday: too new
    { OMO: "ER09813", AwardDate: "11/05/26", WorkCompletionDate: "11/30/26" }, // Before 11/15 but After saved: left out
    { OMO: "ER09814", AwardDate: "11/05/26", WorkCompletionDate: "11/30/26" }, // stuck but sent to HPD: left out
  ];
  const records = {
    ER09810: { BeforePhotoCount: 2, BeforePhotoAt: "2026-11-18T15:00:00Z" },
    ER09811: { BeforePhotoCount: 3, WorkerNewAt: "2026-11-15T15:00:00Z" },
    ER09812: { BeforePhotoCount: 1, BeforePhotoAt: "2026-11-22T15:00:00Z" },
    ER09813: { BeforePhotoCount: 2, AfterPhotoCount: 2, BeforePhotoAt: "2026-11-15T15:00:00Z" },
    ER09814: { BeforePhotoCount: 2, BeforePhotoAt: "2026-11-15T15:00:00Z" },
  };
  const now = Date.parse("2026-11-23T23:30:00Z");
  const w = await eveningWrapup({ conversations: { threads: [] }, bids: [], sent: { ER09814: { at: "2026-11-21" } }, records, now, loadLib, awards, closed: {} });
  assert.match(w.body, /⏳ stuck, call the worker: ER09811 \(8d\), ER09810 \(5d\)/, w.body);
  assert.doesNotMatch(w.body.split("⏳")[1] || "", /ER0981[234]/, "too new, has After or sent: left out");
  const quiet = await eveningWrapup({ conversations: { threads: [] }, bids: [], sent: { ER09810: true, ER09811: true, ER09814: true }, records, now, loadLib, awards, closed: {} });
  assert.doesNotMatch(quiet.body, /stuck/, "none stuck: no line");
  console.log(`PASS wrap-up names stuck jobs: "${w.body}"`);
}
// ⏳ Stuck jobs in the 8 AM alert (plan item 55): Before photos 3+ days old, no After yet, even when not due soon; longest first.
{
  const awards = [
    { OMO: "ER09820", AwardDate: "11/05/26", WorkCompletionDate: "12/20/26" }, // Before 11/18, no After, not due soon: stuck 5d
    { OMO: "ER09821", AwardDate: "11/05/26", WorkCompletionDate: "12/10/26" }, // worker Before 11/15, no After: stuck 8d
    { OMO: "ER09822", AwardDate: "11/05/26", WorkCompletionDate: "12/20/26" }, // Before 11/22: too new
    { OMO: "ER09823", AwardDate: "11/05/26", WorkCompletionDate: "12/20/26" }, // After saved: left out
    { OMO: "ER09824", AwardDate: "11/05/26", WorkCompletionDate: "12/20/26" }, // sent to HPD: left out
  ];
  const records = {
    ER09820: { BeforePhotoCount: 2, BeforePhotoAt: "2026-11-18T15:00:00Z" },
    ER09821: { BeforePhotoCount: 3, WorkerNewAt: "2026-11-15T15:00:00Z" },
    ER09822: { BeforePhotoCount: 1, BeforePhotoAt: "2026-11-22T15:00:00Z" },
    ER09823: { BeforePhotoCount: 2, AfterPhotoCount: 2, BeforePhotoAt: "2026-11-15T15:00:00Z" },
    ER09824: { BeforePhotoCount: 2, BeforePhotoAt: "2026-11-15T15:00:00Z" },
  };
  const now = Date.parse("2026-11-23T13:30:00Z"); // Mon 8:30 AM NY
  const b = await morningBriefing({ conversations: { threads: [] }, bids: [], sent: { ER09824: { sentAt: "2026-11-21" } }, requests: {}, records, now, loadLib, awards, closed: {} });
  assert.match(b.body, /⏳ stuck, stop by today: ER09821 \(7d\), ER09820 \(4d\)/, b.body);
  assert.doesNotMatch(b.body.split("⏳")[1] || "", /ER0982[234]/, "too new, has After or sent: left out");
  const quiet = await morningBriefing({ conversations: { threads: [] }, bids: [], sent: { ER09820: { sentAt: "x" }, ER09821: { sentAt: "x" }, ER09824: { sentAt: "x" } }, requests: {}, records, now, loadLib, awards, closed: {} });
  assert.doesNotMatch(quiet.body, /stuck/, "none stuck: no line");
  console.log(`PASS morning briefing names stuck jobs: "${b.body}"`);
}
// 🏁 Work done, not sent in the 8 AM alert (plan item 58): same list as the 6 PM alert, sent first thing.
{
  const awards = [
    { OMO: "ER09830", AwardDate: "11/05/26", WorkCompletionDate: "11/28/26" }, // work completed 11/20, not sent: named
    { OMO: "ER09831", AwardDate: "11/05/26", WorkCompletionDate: "11/28/26" }, // After photos arrived 11/19: named
    { OMO: "ER09832", AwardDate: "11/05/26", WorkCompletionDate: "11/28/26" }, // After photos last night: too new
    { OMO: "ER09833", AwardDate: "11/05/26", WorkCompletionDate: "11/28/26" }, // work completed 11/19 but sent: left out
    { OMO: "ER09834", AwardDate: "11/05/26", WorkCompletionDate: "11/28/26" }, // HPD closed it: left out
  ];
  const records = {
    ER09830: { FieldOutcome: "WORK_COMPLETED", ActualWorkCompletionDate: "2026-11-20" },
    ER09831: { BeforePhotoCount: 2, AfterPhotoCount: 3, WorkerNewAt: "2026-11-19T15:00:00Z" },
    ER09832: { BeforePhotoCount: 2, AfterPhotoCount: 1, WorkerNewAt: "2026-11-23T01:00:00Z" },
    ER09833: { FieldOutcome: "WORK_COMPLETED", ActualWorkCompletionDate: "2026-11-19" },
    ER09834: { AfterPhotoCount: 2, AfterPhotoAt: "2026-11-19T15:00:00Z" },
  };
  const now = Date.parse("2026-11-23T13:30:00Z"); // Mon 8:30 AM NY
  const b = await morningBriefing({ conversations: { threads: [] }, bids: [], sent: { ER09833: { at: "2026-11-21" } }, requests: {}, records, now, loadLib, awards, closed: { ER09834: true } });
  assert.match(b.body, /🏁 work done, send to HPD first: ER09830 \(\d+d\), ER09831 \(\d+d\)/, b.body);
  assert.doesNotMatch(b.body.split("send to HPD first")[1] || "", /ER0983[234]/, "too new, sent or closed: left out");
  const quiet = await morningBriefing({ conversations: { threads: [] }, bids: [], sent: { ER09830: true, ER09831: true, ER09833: true }, requests: {}, records, now, loadLib, awards, closed: { ER09834: true } });
  assert.doesNotMatch(quiet.body, /send to HPD first/, "all sent: no line");
  console.log(`PASS morning briefing names work done, not sent: "${b.body}"`);
}
