// 👷 Worker -> job card (25 Nov): the short pass, the worker's upload (only with a pass, only into that job's folder,
// labeled BEFORE / AFTER) and the owner's list / download / mark. No network: Google is faked.
import assert from "node:assert/strict";
import { makePass, checkPass, handleWorkerPublic, handleWorkerOwner, clockEntry, isWorkerStartText, stampWorkerStarted, stampWorkerWaiting, spotProps, spotsFrom, awayFar, visitProps, visitsFrom, nearProps, askedAfterLeft, returnVisitLeft } from "../server/worker-uploads.mjs";

const env = { HPD_DRIVE_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64url") };
const pass = await makePass(env, "ER08795");
assert.ok(pass.length <= 30, `short pass for a WhatsApp link: ${pass}`);
assert.equal(await checkPass(env, "ER08795", pass), true);
assert.equal(await checkPass(env, "ER08796", pass), false, "another job: no");
assert.equal(await checkPass(env, "ER08795", pass.slice(0, -1) + (pass.endsWith("A") ? "B" : "A")), false, "changed: no");
assert.equal(await checkPass(env, "ER08795", pass, Date.now() + 60 * 86400000), false, "ends after 45 days");
assert.equal(await checkPass(env, "ER08795", ""), false);

// Fake Drive: folders + files with appProperties.
const files = [];
let nextId = 1000000000;
const fake = async (url, opt = {}) => {
  const u = new URL(url);
  const method = opt.method || "GET";
  if (u.pathname === "/drive/v3/files" && method === "GET") {
    const q = u.searchParams.get("q");
    const kind = /value='([^']+)'/.exec(q)?.[1];
    const parent = /'([A-Za-z0-9_-]+)' in parents/.exec(q)?.[1];
    const name = /name = '([^']+)'/.exec(q)?.[1];
    const found = files.filter((f) => (f.appProperties.hpdKind === kind || f.appProperties.hpdMediaId === kind) && (!parent || f.parents?.includes(parent)) && (!name || f.name === name) && !(/trashed = false/.test(q) && f.trashed));
    return Response.json({ files: found });
  }
  if (u.pathname === "/drive/v3/files" && method === "POST") {
    const b = JSON.parse(opt.body); const f = { id: String(nextId++), ...b, ownedByMe: true }; files.push(f); return Response.json({ id: f.id });
  }
  const up1 = /^\/upload\/drive\/v3\/files\/(\d+)$/.exec(u.pathname);
  if (up1 && method === "PATCH") { const f = files.find((x) => x.id === up1[1]); f.content = opt.body; return Response.json({ id: f.id }); }
  if (u.pathname === "/upload/drive/v3/files") {
    const b = JSON.parse(opt.body); const f = { id: String(nextId++), ...b, mimeType: opt.headers["X-Upload-Content-Type"], ownedByMe: true }; files.push(f);
    return new Response(null, { status: 200, headers: { Location: `https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=up${f.id}` } });
  }
  const m = /^\/drive\/v3\/files\/(\d+)$/.exec(u.pathname);
  if (m) {
    const f = files.find((x) => x.id === m[1]);
    if (!f) return new Response("", { status: 404 });
    if (u.searchParams.get("alt") === "media") return new Response(f.content ?? "JPEGBYTES", { headers: { "Content-Type": f.mimeType } });
    if (method === "PATCH") { const b = JSON.parse(opt.body); if (b.appProperties) Object.assign(f.appProperties, b.appProperties); if ("trashed" in b) f.trashed = b.trashed; return Response.json({ id: f.id }); }
    return Response.json(f);
  }
  if (u.hostname === "api.twilio.com") { sms.push(Object.fromEntries(new URLSearchParams(opt.body))); return Response.json({ sid: "SM1", status: "queued" }); }
  if (u.hostname.endsWith(".workers.dev") && u.pathname === "/override") { stamps.push(JSON.parse(opt.body)); return Response.json({ ok: true }); }
  if (u.hostname.endsWith(".workers.dev") && u.pathname === "/overrides") return shared.down ? new Response("error code: 1102", { status: 503 }) : Response.json({ overrides: shared.overrides });
  throw new Error(`unexpected ${method} ${url}`);
};
const stamps = [];
const shared = { overrides: {}, down: false };
const sms = [];
const up = (headers, body) => new Request("https://app.example.test/api/drive/worker-start", { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
const photo = { mediaId: "w-1", size: 1234, mimeType: "image/jpeg", side: "before", n: 1, takenAt: "2026-11-20T15:00:00Z" };

let r;
r = await handleWorkerPublic(up({ "X-HPD-Job": "ER08795" }, photo), "worker-start", env, fake, async () => "tok");
assert.equal(r.status, 403, "no pass: no upload");
r = await handleWorkerPublic(up({ "X-HPD-Job": "ER08796", "X-HPD-Pass": pass }, photo), "worker-start", env, fake, async () => "tok");
assert.equal(r.status, 403, "pass for another job: no upload");
r = await handleWorkerPublic(up({ "X-HPD-Job": "ER08795", "X-HPD-Pass": pass }, { ...photo, mimeType: "text/html" }), "worker-start", env, fake, async () => "tok");
assert.equal(r.status, 400, "only photos and videos");
r = await handleWorkerPublic(up({ "X-HPD-Job": "ER08795", "X-HPD-Pass": pass }, photo), "worker-start", env, fake, async () => "");
assert.equal(r.status, 503, "owner's sign-in missing: clear message");
assert.match((await r.json()).error, /boss/);
r = await handleWorkerPublic(up({ "X-HPD-Job": "ER08795", "X-HPD-Pass": pass }, photo), "worker-start", env, fake, async () => "tok");
assert.equal(r.status, 200);
assert.match((await r.json()).session, /upload_id=/);
assert.equal(stamps.length, 0, "no announce: the status server isn't written");
r = await handleWorkerPublic(up({ "X-HPD-Job": "ER08795", "X-HPD-Pass": pass }, { ...photo, mediaId: "w-2", mimeType: "video/quicktime", side: "after", n: 1, takenAt: "2026-11-21T02:30:00Z" }), "worker-start", env, fake, async () => "tok");
assert.equal(r.status, 200);
const job = files.find((f) => f.appProperties.hpdKind === "hpd-worker-job");
assert.equal(job.name, "ER08795");
assert.equal(files.find((f) => f.appProperties.hpdKind === "hpd-worker-root").name, "HPD Worker Uploads");
const names = files.filter((f) => f.appProperties.hpdKind === "hpd-worker-file").map((f) => f.name);
assert.deepEqual(names, ["ER08795 BEFORE photo 1 2026-11-20.jpg", "ER08795 AFTER video 1 2026-11-20.mov"], "labeled Before / After + the day taken (New York) in the name");
// The same file again (phone retried): not twice.
r = await handleWorkerPublic(up({ "X-HPD-Job": "ER08795", "X-HPD-Pass": pass }, photo), "worker-start", env, fake, async () => "tok");
assert.equal((await r.json()).done, true);
assert.equal(files.filter((f) => f.appProperties.hpdKind === "hpd-worker-file").length, 2);
// The worker opens the link again later: the phone starts counting at 1, the server keeps going.
r = await handleWorkerPublic(up({ "X-HPD-Job": "ER08795", "X-HPD-Pass": pass }, { ...photo, mediaId: "w-3", n: 1 }), "worker-start", env, fake, async () => "tok");
assert.equal(r.status, 200);
r = await handleWorkerPublic(up({ "X-HPD-Job": "ER08795", "X-HPD-Pass": pass }, { ...photo, mediaId: "w-4", n: 1, side: "after", mimeType: "image/jpeg" }), "worker-start", env, fake, async () => "tok");
assert.deepEqual(files.filter((f) => f.appProperties.hpdKind === "hpd-worker-file").slice(2).map((f) => f.name),
  ["ER08795 BEFORE photo 2 2026-11-20.jpg", "ER08795 AFTER photo 1 2026-11-20.jpg"], "numbers keep going per Before / After and photo / video");
// 📍 Where it was taken: in the name, numbered per spot, kept for the job card's stamp.
for (const [mid, where] of [["w-5", "kitchen"], ["w-6", "Kitchen"], ["w-7", "Bathroom<script>"]]) {
  r = await handleWorkerPublic(up({ "X-HPD-Job": "ER08795", "X-HPD-Pass": pass }, { ...photo, mediaId: mid, n: 1, where }), "worker-start", env, fake, async () => "tok");
  assert.equal(r.status, 200);
}
assert.deepEqual(files.filter((f) => ["w-5", "w-6", "w-7"].includes(f.appProperties.hpdMediaId)).map((f) => [f.name, f.appProperties.hpdWhere]),
  [["ER08795 BEFORE Kitchen photo 1 2026-11-20.jpg", "Kitchen"], ["ER08795 BEFORE Kitchen photo 2 2026-11-20.jpg", "Kitchen"], ["ER08795 BEFORE Bathroomscript photo 1 2026-11-20.jpg", "Bathroomscript"]]);
for (const mid of ["w-5", "w-6", "w-7"]) files.splice(files.findIndex((f) => f.appProperties.hpdMediaId === mid), 1);
// 📁 15 Dec (owner: "work order, address, location like the kitchen, apt number ... the date, not the time"): the item,
// the date, the apartment and the address in the name (zip code off).
r = await handleWorkerPublic(up({ "X-HPD-Job": "ER08795", "X-HPD-Pass": pass }, { ...photo, mediaId: "w-8", n: 1, where: "4th room from north window upper sash", apt: "apt 3g", address: "123 Main St, Bronx, 10451" }), "worker-start", env, fake, async () => "tok");
assert.equal(files.find((f) => f.appProperties.hpdMediaId === "w-8").name, "ER08795 BEFORE 4th room from north window upper sash photo 1 2026-11-20 - Apt 3G - 123 Main St, Bronx.jpg");
files.splice(files.findIndex((f) => f.appProperties.hpdMediaId === "w-8"), 1);
files.splice(files.findIndex((f) => f.appProperties.hpdMediaId === "w-3"), 1);
files.splice(files.findIndex((f) => f.appProperties.hpdMediaId === "w-4"), 1);

// Owner: list, download, mark on the card.
const own = (body) => new Request("https://app.example.test/api/drive/x", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
let kept = 0;
r = await handleWorkerOwner(own({ jobId: "ER08795" }), "worker-ticket", {}, fake, env, async () => { kept++; });
assert.equal(kept, 1, "keeps the owner's access for the uploads");
assert.equal(await checkPass(env, "ER08795", (await r.json()).pass), true);
r = await handleWorkerOwner(own({ jobId: "ER08795" }), "worker-list", {}, fake, env, async () => {});
const listed = await r.json();
const list = listed.files;
assert.ok(typeof listed.folder === "string" && listed.folder.length > 0, "the job's Drive folder for the 📂 button");
assert.ok(list.every((f) => f.where === ""), "no spot: empty");
assert.deepEqual(list.map((f) => [f.side, f.mimeType, f.done, f.taken]), [["before", "image/jpeg", false, "2026-11-20T15:00:00.000Z"], ["after", "video/quicktime", false, "2026-11-21T02:30:00.000Z"]]);
r = await handleWorkerOwner(own({ fileId: list[0].id }), "worker-file", {}, fake, env, async () => {});
assert.equal(await r.text(), "JPEGBYTES");
r = await handleWorkerOwner(own({ fileId: job.id }), "worker-file", {}, fake, env, async () => {});
assert.equal(r.status, 403, "only worker uploads can be read this way");
r = await handleWorkerOwner(own({ fileIds: list.map((f) => f.id) }), "worker-done", {}, fake, env, async () => {});
assert.equal(r.status, 200);
r = await handleWorkerOwner(own({ jobId: "ER08795" }), "worker-list", {}, fake, env, async () => {});
assert.ok((await r.json()).files.every((f) => f.done), "marked: on the job card");
r = await handleWorkerOwner(own({ jobId: "ER09999" }), "worker-list", {}, fake, env, async () => {});
assert.deepEqual((await r.json()).files, [], "no folder yet: nothing");
// 📸 New worker photos (plan item 43): the visit's first photo stamps the job (number + time only).
r = await handleWorkerPublic(up({ "X-HPD-Job": "ER08795", "X-HPD-Pass": pass }, { ...photo, mediaId: "w-ann", announce: true }), "worker-start", env, fake, async () => "tok");
assert.equal(r.status, 200);
assert.equal(stamps.length, 1, "announce: one stamp");
assert.equal(stamps[0].key, "ER08795");
assert.deepEqual(Object.keys(stamps[0].patch), ["WorkerNewAt", "WorkerStartedAt"], "only the time, nothing private (a before photo = the work started, 3 Dec)");
assert.ok(Date.parse(stamps[0].patch.WorkerNewAt) > Date.now() - 60000);
// 📸 After photos in (plan item 60): the visit's first After photo also stamps WorkerAfterAt (one write); a Before one doesn't.
r = await handleWorkerPublic(up({ "X-HPD-Job": "ER08795", "X-HPD-Pass": pass }, { ...photo, mediaId: "w-aft-b", afterIn: true, side: "before" }), "worker-start", env, fake, async () => "tok");
assert.equal(stamps.length, 1, "afterIn on a Before photo: no stamp");
r = await handleWorkerPublic(up({ "X-HPD-Job": "ER08795", "X-HPD-Pass": pass }, { ...photo, mediaId: "w-aft", afterIn: true, side: "after" }), "worker-start", env, fake, async () => "tok");
assert.equal(r.status, 200);
assert.equal(stamps.length, 2, "afterIn: one stamp");
assert.deepEqual(Object.keys(stamps[1].patch).sort(), ["WorkerAfterAt", "WorkerNewAt"], "only times, nothing private");

// 💬 Chat (26 Nov): the worker with the pass, the boss signed in; one chat.json per job.
const say = (headers, body) => new Request("https://app.example.test/api/drive/worker-chat", { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
r = await handleWorkerPublic(say({ "X-HPD-Job": "ER08795" }, { text: "hi" }), "worker-chat", env, fake, async () => "tok");
assert.equal(r.status, 403, "no pass: no chat");
r = await handleWorkerPublic(say({ "X-HPD-Job": "ER08795", "X-HPD-Pass": pass }, {}), "worker-chat", env, fake, async () => "tok");
assert.deepEqual((await r.json()).messages, [], "nothing yet");
r = await handleWorkerPublic(say({ "X-HPD-Job": "ER08795", "X-HPD-Pass": pass }, { text: "  Door is done, need hinges?  " }), "worker-chat", env, fake, async () => "tok");
assert.deepEqual((await r.json()).messages.map((m) => [m.from, m.text]), [["worker", "Door is done, need hinges?"]]);
r = await handleWorkerOwner(own({ jobId: "ER08795", text: "Yes, 2 hinges in the van" }), "worker-chat-boss", {}, fake, env, async () => {});
assert.deepEqual((await r.json()).messages.map((m) => [m.from, m.text]), [["worker", "Door is done, need hinges?"], ["boss", "Yes, 2 hinges in the van"]]);
r = await handleWorkerPublic(say({ "X-HPD-Job": "ER08795", "X-HPD-Pass": pass }, {}), "worker-chat", env, fake, async () => "tok");
assert.equal((await r.json()).messages.length, 2, "the worker sees the boss's answer");
assert.equal(files.filter((f) => f.appProperties.hpdKind === "hpd-worker-chat").length, 1, "one chat file");
r = await handleWorkerOwner(own({ jobId: "ER09998" }), "worker-chat-boss", {}, fake, env, async () => {});
assert.deepEqual((await r.json()).messages, [], "no folder: empty, nothing created");
// 🔁 Delete a worker photo and ask for it again: the file goes to Drive's trash, the chat gets the request.
r = await handleWorkerOwner(own({ jobId: "ER08795", fileId: list[0].id, note: "Too dark, lights on" }), "worker-retake", {}, fake, env, async () => {});
assert.equal(r.status, 200);
const asked = (await r.json()).messages.slice(-1)[0];
assert.equal(asked.from, "boss");
assert.match(asked.text, /^🔁 Please take this again: BEFORE photo\. Too dark, lights on$/);
assert.deepEqual(asked.retake, { side: "before", where: "", video: false });
assert.equal(files.find((f) => f.id === list[0].id).trashed, true, "in Drive's trash (can come back for 30 days)");
// ⭕ 15 Dec: a redo carries the boss's circled photo (a small JPEG only); anything else is dropped.
r = await handleWorkerOwner(own({ jobId: "ER08795", fileId: list[1].id, note: "Show the whole window", mark: "data:image/jpeg;base64,/9j/AAAA" }), "worker-retake", {}, fake, env, async () => {});
assert.equal((await r.json()).messages.slice(-1)[0].retake.mark, "data:image/jpeg;base64,/9j/AAAA");
files.find((f) => f.id === list[1].id).trashed = false;
r = await handleWorkerOwner(own({ jobId: "ER08795" }), "worker-list", {}, fake, env, async () => {});
assert.ok(!(await r.json()).files.some((f) => f.id === list[0].id), "no longer listed");
r = await handleWorkerOwner(own({ jobId: "ER08795", fileId: job.id }), "worker-retake", {}, fake, env, async () => {});
assert.equal(r.status, 403, "only this job's worker uploads");
r = await handleWorkerOwner(own({ jobId: "ER09998", fileId: list[1].id }), "worker-retake", {}, fake, env, async () => {});
assert.equal(r.status, 403, "not another job's file");
// 👍 Boss marks a worker photo good; the worker's page reads it back (with files: true), only this job's files.
r = await handleWorkerOwner(own({ jobId: "ER08795", fileId: list[1].id, ok: true }), "worker-ok", {}, fake, env, async () => {});
assert.equal(r.status, 200);
assert.equal(files.find((f) => f.id === list[1].id).appProperties.hpdOk, "1");
r = await handleWorkerOwner(own({ jobId: "ER08795" }), "worker-list", {}, fake, env, async () => {});
assert.equal((await r.json()).files.find((f) => f.id === list[1].id).ok, true, "the boss's list shows it too");
r = await handleWorkerPublic(say({ "X-HPD-Job": "ER08795", "X-HPD-Pass": pass }, { files: true }), "worker-chat", env, fake, async () => "tok");
const mine = (await r.json()).files;
assert.ok(mine.length >= 1 && mine.every((f) => Object.keys(f).sort().join() === "mediaId,ok,side,video,where"), "no names, ids or links");
assert.equal(mine.filter((f) => f.ok).length, 1);
r = await handleWorkerOwner(own({ jobId: "ER08795", fileId: list[0].id, ok: true }), "worker-ok", {}, fake, env, async () => {});
assert.equal(r.status, 410, "a deleted one can't be marked");
r = await handleWorkerOwner(own({ jobId: "ER09998", fileId: list[1].id, ok: true }), "worker-ok", {}, fake, env, async () => {});
assert.equal(r.status, 403, "not another job's file");
r = await handleWorkerOwner(own({ jobId: "ER08795", fileId: list[1].id, ok: false }), "worker-ok", {}, fake, env, async () => {});
assert.equal(files.find((f) => f.id === list[1].id).appProperties.hpdOk, null, "taken back");
// 🕘 Clock in / out with the place: in the chat, with the distance from the building.
const at = "2026-11-30T14:02:00.000Z";
assert.equal(clockEntry({ kind: "in", lat: 40.6612345, lng: -73.9512345, dist: 40 }, at).text, "🟢 Clocked in at 9:02 AM · at the building (40 m away)");
assert.deepEqual(clockEntry({ kind: "in", lat: 40.6612345, lng: -73.9512345, dist: 40 }, at).clock, { kind: "in", lat: 40.66123, lng: -73.95123, dist: 40 });
assert.equal(clockEntry({ kind: "out", lat: 40.7, lng: -73.9, dist: 5200 }, at).text, "🔴 Clocked out at 9:02 AM · 3.2 miles from the building");
assert.equal(clockEntry({ kind: "out", lat: 40.7, lng: -73.9, dist: 400 }, at).text, "🔴 Clocked out at 9:02 AM · 400 m from the building");
assert.equal(clockEntry({ kind: "in" }, at).text, "🟢 Clocked in at 9:02 AM · place not shared");
assert.equal(clockEntry({ kind: "in", lat: 999, lng: 0 }, at).clock.lat, undefined, "bad numbers dropped");
assert.equal(clockEntry({ kind: "lunch" }, at), null);
// 🚪 Plan item 22: Clock out anyway names the places still missing an after photo (short, cleaned, max 6); clock in never.
assert.equal(clockEntry({ kind: "out", left: ["Public hallway floor", "#3 Hopper door"] }, at).text, "🔴 Clocked out at 9:02 AM · place not shared · ⚠️ no after photo: Public hallway floor, #3 Hopper door");
assert.deepEqual(clockEntry({ kind: "out", left: ["Bathroom<script>", "Bathroom script", 5, "x".repeat(80)] }, at).clock.left, ["Bathroom script", "x".repeat(40)]);
assert.equal(clockEntry({ kind: "in", left: ["Bathroom"] }, at).clock.left, undefined);
assert.equal(clockEntry({ kind: "out" }, at).clock.left, undefined);
r = await handleWorkerPublic(say({ "X-HPD-Job": "ER08795", "X-HPD-Pass": pass }, { clock: { kind: "in", lat: 40.66, lng: -73.95, dist: 30 }, text: "ignored with a clock" }), "worker-chat", env, fake, async () => "tok");
const clocked = (await r.json()).messages.slice(-1)[0];
assert.equal(clocked.from, "worker");
assert.match(clocked.text, /^🟢 Clocked in at .* · at the building \(30 m away\)$/);
assert.equal(clocked.clock.kind, "in");
// 🔔 Clock in stamps the job's shared entry (kind, time, meters only when far): the alert run rings the boss.
const clockStamp = stamps.filter((x) => x.patch?.WorkerClockKind).slice(-1)[0];
assert.equal(clockStamp.key, "ER08795");
assert.deepEqual(Object.keys(clockStamp.patch).sort(), ["WorkerClockAt", "WorkerClockFar", "WorkerClockKind"], "no place, no names");
assert.equal(clockStamp.patch.WorkerClockKind, "in");
assert.equal(clockStamp.patch.WorkerClockFar, 0, "at the building: not far");
r = await handleWorkerPublic(say({ "X-HPD-Job": "ER08795", "X-HPD-Pass": pass }, { clock: { kind: "out", lat: 40.7, lng: -73.9, dist: 2400 } }), "worker-chat", env, fake, async () => "tok");
assert.equal(stamps.slice(-1)[0].patch.WorkerClockFar, 2400);
r = await handleWorkerPublic(say({ "X-HPD-Job": "ER08795", "X-HPD-Pass": pass }, { text: "HPD job ER08795 is done. Before: 2, after: 1 (on the job card).", done: true }), "worker-chat", env, fake, async () => "tok");
assert.equal((await r.json()).messages.slice(-1)[0].done, true, "the done message is marked (the job card shows the report)");
assert.equal(stamps.slice(-1)[0].patch.WorkerClockKind, "done");
const before = stamps.length;
await handleWorkerPublic(say({ "X-HPD-Job": "ER08795", "X-HPD-Pass": pass }, { text: "just a message" }), "worker-chat", env, fake, async () => "tok");
assert.equal(stamps.length, before, "a plain message doesn't ring");
// ⏱ The week's hours: every job's clock in / out (time, kind, meters), nothing else from the chat.
r = await handleWorkerOwner(own({ days: 14 }), "worker-hours", {}, fake, env, async () => {});
assert.equal(r.status, 200);
const hrs = (await r.json()).jobs;
assert.equal(hrs.length, 1);
assert.equal(hrs[0].job, "ER08795");
assert.deepEqual(hrs[0].clocks.map((c) => c.kind), ["in", "out"]);
assert.deepEqual(Object.keys(hrs[0].clocks[1]).sort(), ["at", "dist", "kind"]);
// 👷 Live spot (plan 2 Dec item 3): kept on the job's chat file in the owner's Drive, never on the public status server.
assert.deepEqual(spotProps({ lat: 40.6612345, lng: -73.9512345 }, "2026-12-06T15:00:00.000Z"), { hpdSpot: "40.66123,-73.95123", hpdSpotAt: "2026-12-06T15:00:00.000Z", hpdSpotDay: "2026-12-06" });
assert.equal(spotProps({ lat: 999, lng: 0 }, "2026-12-06T15:00:00.000Z"), null, "bad numbers: nothing saved");
assert.equal(spotProps(null).hpdSpot, null, "clock out clears it");
assert.equal(spotsFrom([{ appProperties: { hpdJob: "ER08795", hpdSpot: "40.66,-73.95", hpdSpotAt: "2026-12-06T03:00:00Z" } }], Date.parse("2026-12-06T16:00:00Z")).length, 0, "older than 12 hours: not shown");
const chatFile = files.find((f) => f.appProperties.hpdKind === "hpd-worker-chat");
assert.equal(chatFile.appProperties.hpdSpot, null, "clocked out above: no spot");
// 🧭 Your worker's day on the map (plan 8 Dec): the clock out keeps its time with the job (no place), so the day's line stays.
assert.match(String(chatFile.appProperties.hpdVisitOut || ""), /^\d{4}-\d\d-\d\dT/, "clock out time kept for the day's line");
assert.equal(chatFile.appProperties.hpdVisitDay, chatFile.appProperties.hpdVisitOut ? new Date(chatFile.appProperties.hpdVisitOut).toLocaleDateString("en-CA", { timeZone: "America/New_York" }) : "x");
assert.deepEqual(visitProps("in", "2026-12-08T14:05:00.000Z"), { hpdVisitDay: "2026-12-08", hpdVisitIn: "2026-12-08T14:05:00.000Z", hpdVisitOut: null });
assert.deepEqual(visitProps("out", "2026-12-08T16:30:00.000Z"), { hpdVisitDay: "2026-12-08", hpdVisitOut: "2026-12-08T16:30:00.000Z" });
assert.equal(visitProps("onway", "2026-12-08T16:30:00.000Z"), null);
assert.deepEqual(visitsFrom([
  { appProperties: { hpdJob: "ER08795", hpdVisitDay: "2026-12-08", hpdVisitIn: "2026-12-08T17:00:00.000Z" } },
  { appProperties: { hpdJob: "EA12345", hpdVisitDay: "2026-12-08", hpdVisitIn: "2026-12-08T14:05:00.000Z", hpdVisitOut: "2026-12-08T16:30:00.000Z" } },
  { appProperties: { hpdJob: "EB22222", hpdVisitDay: "2026-12-07", hpdVisitIn: "2026-12-07T14:05:00.000Z" } },
  { appProperties: { hpdJob: "EC33333", hpdVisitDay: "2026-12-08", hpdVisitIn: "2026-12-07T14:05:00.000Z", hpdVisitOut: "2026-12-08T13:00:00.000Z" } },
], "2026-12-08"), [
  { job: "EC33333", in: "", out: "2026-12-08T13:00:00.000Z" },
  { job: "EA12345", in: "2026-12-08T14:05:00.000Z", out: "2026-12-08T16:30:00.000Z" },
  { job: "ER08795", in: "2026-12-08T17:00:00.000Z", out: "" },
], "today's jobs in order; yesterday left out");
// ⏱ Time at the building (plan 9 Dec): near spots add the minutes since the last near one (max 5), per day, no place.
let np = nearProps(null, 40, "2026-12-08T14:00:00.000Z", "in");
assert.deepEqual(np, { hpdNearDay: "2026-12-08", hpdNearMin: "0", hpdNearAt: "2026-12-08T14:00:00.000Z" }, "clock in at the building starts the count");
np = nearProps(np, 60, "2026-12-08T14:02:00.000Z", "spot");
assert.equal(np.hpdNearMin, "2");
np = nearProps(np, 900, "2026-12-08T14:04:00.000Z", "spot");
assert.equal(np.hpdNearMin, "2", "far: not counted"); assert.equal(np.hpdNearAt, null);
np = nearProps(np, 50, "2026-12-08T14:30:00.000Z", "spot");
assert.equal(np.hpdNearMin, "2", "back near: counting starts again from here"); 
np = nearProps(np, 50, "2026-12-08T15:00:00.000Z", "spot");
assert.equal(np.hpdNearMin, "7", "a 30-min gap (phone asleep) counts at most 5");
np = nearProps(np, 30, "2026-12-08T15:02:00.000Z", "out");
assert.equal(np.hpdNearMin, "9"); assert.equal(np.hpdNearAt, null, "clock out stops the count");
assert.equal(nearProps(np, 30, "2026-12-09T14:00:00.000Z", "spot").hpdNearMin, "0", "a new day starts at 0");
assert.deepEqual(visitsFrom([{ appProperties: { hpdJob: "EA12345", hpdVisitDay: "2026-12-08", hpdVisitIn: "2026-12-08T14:00:00.000Z", hpdNearDay: "2026-12-08", hpdNearMin: "9.4" } }], "2026-12-08"), [{ job: "EA12345", in: "2026-12-08T14:00:00.000Z", out: "", near: 9 }]);
const stampsBefore = stamps.length;
r = await handleWorkerPublic(say({ "X-HPD-Job": "ER08795", "X-HPD-Pass": pass }, { spot: { lat: 40.661, lng: -73.951 } }), "worker-chat", env, fake, async () => "tok");
assert.equal((await r.json()).ok, true);
assert.equal(stamps.length, stampsBefore, "the spot is not written to the status server");
assert.equal(chatFile.appProperties.hpdSpot, "40.661,-73.951");
assert.equal(typeof chatFile.appProperties.hpdNearMin, "string", "the spot keeps the minutes at the building on the chat file");
// 🚶 Left while clocked in (plan 6 Dec item 6): over 500 m from the building -> one stamp (metres only) per job a day.
assert.equal(awayFar({ dist: 120 }), 0, "near the building: nothing");
assert.equal(awayFar({ dist: 499 }), 0);
assert.equal(awayFar({ dist: 1234.4 }), 1234);
assert.equal(awayFar({ dist: "x" }), 0);
await handleWorkerPublic(say({ "X-HPD-Job": "ER08795", "X-HPD-Pass": pass }, { spot: { lat: 40.661, lng: -73.951, dist: 80 } }), "worker-chat", env, fake, async () => "tok");
assert.equal(stamps.length, stampsBefore, "at the building: no alert stamp");
r = await handleWorkerPublic(say({ "X-HPD-Job": "ER08795", "X-HPD-Pass": pass }, { spot: { lat: 40.67, lng: -73.95, dist: 1500 } }), "worker-chat", env, fake, async () => "tok");
assert.equal((await r.json()).ok, true);
assert.equal(stamps.length, stampsBefore + 1, "far while clocked in: one stamp");
assert.deepEqual(stamps.slice(-1)[0].patch, { WorkerAwayAt: stamps.slice(-1)[0].patch.WorkerAwayAt, WorkerAwayFar: 1500 }, "time and metres only, no place");
assert.equal(stamps.slice(-1)[0].key, "ER08795");
await handleWorkerPublic(say({ "X-HPD-Job": "ER08795", "X-HPD-Pass": pass }, { spot: { lat: 40.661, lng: -73.951, dist: 1800 } }), "worker-chat", env, fake, async () => "tok");
assert.equal(stamps.length, stampsBefore + 1, "still far 2 minutes later: no second stamp today");
r = await handleWorkerOwner(own({}), "worker-spots", {}, fake, env, async () => {});
let spots = (await r.json()).spots;
assert.equal(spots.length, 1);
assert.equal(spots[0].job, "ER08795");
assert.equal(spots[0].lat, 40.661);
assert.deepEqual(Object.keys(spots[0]).sort(), ["at", "job", "lat", "lng"], "job, place and time only");
r = await handleWorkerPublic(say({ "X-HPD-Job": "ER08796", "X-HPD-Pass": pass }, { spot: { lat: 40.661, lng: -73.951 } }), "worker-chat", env, fake, async () => "tok");
assert.equal(r.status, 403, "another job's pass: no spot");
await handleWorkerPublic(say({ "X-HPD-Job": "ER08795", "X-HPD-Pass": pass }, { clock: { kind: "out", lat: 40.7, lng: -73.9, dist: 2400 } }), "worker-chat", env, fake, async () => "tok");
r = await handleWorkerOwner(own({}), "worker-spots", {}, fake, env, async () => {});
assert.equal((await r.json()).spots.length, 0, "clocked out: off the map");
// 🚗 On my way (1 Dec idea 1): one fixed text to the tenant, once per job in 2 hours; a chat line + an alert stamp.
const tw = { ...env, TWILIO_ACCOUNT_SID: "AC1", TWILIO_AUTH_TOKEN: "x", TWILIO_FROM: "+12125550100" };
r = await handleWorkerPublic(say({ "X-HPD-Job": "ER08795", "X-HPD-Pass": pass }, { onway: true, minutes: 20, phone: "(718) 555-0101", address: "12 Main St, Bronx, 10451" }), "worker-chat", tw, fake, async () => "tok");
let w = await r.json();
assert.equal(w.texted, true);
assert.equal(sms.length, 1);
assert.equal(sms[0].To, "+17185550101");
assert.match(sms[0].Body, /^Hello, this is the repair worker from United Angel Construction for the NYC HPD repair at 12 Main St, Bronx \(HPD work order ER08795\)\. I'm on my way, about 20 minutes\./);
assert.ok(!/10451/.test(sms[0].Body), "zip left out");
assert.equal(w.messages.slice(-1)[0].text, "🚗 On my way · about 20 min · the tenant got a text");
assert.equal(stamps.slice(-1)[0].patch.WorkerClockKind, "onway");
r = await handleWorkerPublic(say({ "X-HPD-Job": "ER08795", "X-HPD-Pass": pass }, { onway: true, minutes: 10, phone: "7185550101" }), "worker-chat", tw, fake, async () => "tok");
w = await r.json();
assert.equal(w.why, "already", "a second tap within 2 hours doesn't text again");
assert.equal(sms.length, 1);
// No text service: nothing sent, the words come back for the phone's Messages; the boss still sees it.
r = await handleWorkerPublic(say({ "X-HPD-Job": "ER08796", "X-HPD-Pass": await makePass(env, "ER08796") }, { onway: true, minutes: 30, phone: "7185550101" }), "worker-chat", env, fake, async () => "tok");
w = await r.json();
assert.equal(w.texted, false); assert.equal(w.why, "not-set-up"); assert.match(w.text, /about 30 minutes/);
assert.equal(sms.length, 1);
console.log("worker upload tests passed");

// 🔨 3 Dec (ER00186): the worker's Start line stamps WorkerStartedAt with merge (keeps the rest of the job entry).
assert.ok(isWorkerStartText("▶ HPD job ER00186: I got in, starting the work."));
assert.ok(isWorkerStartText("▶ HPD job ER00186: I got in after all, starting the work."));
assert.ok(!isWorkerStartText("🚪 HPD job ER00186 · No access: nobody let me in."));
{
  const sent = [];
  const ok = await stampWorkerStarted({}, async (u, o) => { sent.push({ u, b: JSON.parse(o.body) }); return { ok: true }; }, "ER00186", "2026-12-03T17:40:00.000Z");
  assert.equal(ok, true);
  assert.deepEqual(sent[0].b, { key: "ER00186", merge: true, patch: { WorkerStartedAt: "2026-12-03T17:40:00.000Z" } });
  assert.match(sent[0].u, /\/override$/);
  assert.equal(await stampWorkerStarted({}, async () => ({ ok: true }), "not a job"), false);
}
console.log("PASS worker Start stamps the job (merge)");
// 📶 15 Dec: his phone's "N waiting" count goes on the job's shared entry (merge), a number only.
{
  const sent = [];
  assert.equal(await stampWorkerWaiting({}, async (u, o) => { sent.push(JSON.parse(o.body)); return { ok: true }; }, "ER00186", 3.4, new Date("2026-12-15T17:00:00.000Z")), true);
  assert.deepEqual(sent[0], { key: "ER00186", merge: true, patch: { WorkerWaiting: 3, WorkerWaitingAt: "2026-12-15T17:00:00.000Z" } });
  await stampWorkerWaiting({}, async (u, o) => { sent.push(JSON.parse(o.body)); return { ok: true }; }, "ER00186", -2);
  assert.equal(sent[1].patch.WorkerWaiting, 0);
  assert.equal(await stampWorkerWaiting({}, async () => ({ ok: true }), "not a job", 1), false);
}
console.log("PASS worker waiting count stamps the job (merge)");
// 🧪 The test job TEST-0001 (owner, 8 Dec: "I'm not able to send the work in my test link"): it gets a pass and its photos upload.
{
  const tp = await makePass(env, "TEST-0001");
  assert.equal(await checkPass(env, "TEST-0001", tp), true, "the test job has a working pass");
  const tr = await handleWorkerPublic(up({ "X-HPD-Job": "TEST-0001", "X-HPD-Pass": tp }, { ...photo, mediaId: "t-1" }), "worker-start", env, fake, async () => "tok");
  assert.equal(tr.status, 200, "the test link can send its photos");
  assert.match((await tr.json()).session, /upload_id=/);
  assert.equal(await checkPass(env, "TEST-0002", tp), false, "only the one test job");
}
// 👀 Opened (11 Dec): the worker's open stamps WorkerOpenAt (no Google needed); the boss's phone (marked, or signed in) doesn't.
{
  const n0 = stamps.length;
  let o = await handleWorkerPublic(up({ "X-HPD-Job": "ER08795", "X-HPD-Pass": pass }, { opened: true }), "worker-chat", env, fake, async () => "");
  assert.deepEqual(await o.json(), { counted: true });
  assert.equal(stamps.length, n0 + 1);
  assert.equal(stamps.at(-1).key, "ER08795");
  assert.ok(stamps.at(-1).patch.WorkerOpenAt && Object.keys(stamps.at(-1).patch).length === 1, "only the time");
  o = await handleWorkerPublic(up({ "X-HPD-Job": "ER08795", "X-HPD-Pass": pass }, { opened: true, boss: true }), "worker-chat", env, fake, async () => "");
  assert.deepEqual(await o.json(), { counted: false, boss: true });
  o = await handleWorkerPublic(up({ "X-HPD-Job": "ER08795", "X-HPD-Pass": pass }, { opened: true }), "worker-chat", env, fake, async () => "", async () => true);
  assert.deepEqual(await o.json(), { counted: false, boss: true }, "signed in as the owner: not counted");
  assert.equal(stamps.length, n0 + 1, "the boss's opens stamp nothing");
  o = await handleWorkerPublic(up({ "X-HPD-Job": "ER08795" }, { opened: true }), "worker-chat", env, fake, async () => "");
  assert.equal(o.status, 403, "no pass: nothing");
}
// 📸 28 Dec: the boss asked for an after photo; the job is stamped once every place he asked for is on Drive.
{
  const boss = (text) => handleWorkerOwner(own({ jobId: "ER08795", text }), "worker-chat-boss", {}, fake, env, async () => {});
  const tell = async (h = { "X-HPD-Job": "ER08795", "X-HPD-Pass": pass }) => handleWorkerPublic(say(h, { askedIn: true }), "worker-chat", env, fake, async () => "tok");
  const shot = (mediaId, where) => handleWorkerPublic(up({ "X-HPD-Job": "ER08795", "X-HPD-Pass": pass }, { ...photo, mediaId, side: "after", where }), "worker-start", env, fake, async () => "tok");
  const n0 = stamps.length;
  assert.deepEqual(await (await tell()).json(), { asked: false, left: 0, told: false }, "never asked: nothing");
  await boss("Send the after photo of: Zz hallway floor · #3 Zz door/frame");
  await shot("ask-1", "Zz hallway floor");
  assert.deepEqual(await (await tell()).json(), { asked: true, left: 1, told: false }, "one of two: not yet");
  assert.equal(stamps.length, n0, "nothing stamped yet");
  await shot("ask-2", "#3 Zz door/frame");
  assert.deepEqual(await (await tell()).json(), { asked: true, left: 0, told: true });
  assert.equal(stamps.length, n0 + 1);
  assert.deepEqual(Object.keys(stamps.at(-1).patch).sort(), ["WorkerAskedAt", "WorkerAskedInAt"], "only times, no place names");
  assert.equal((await tell({ "X-HPD-Job": "ER08795" })).status, 403, "no pass: nothing");
  const ask = [{ from: "boss", at: "2026-12-28T10:00:00Z", text: "Send the after photo of: " + "x".repeat(40) }];
  assert.equal(askedAfterLeft(ask, [{ side: "after", where: "x".repeat(46) }]).left.length, 0, "a long name cut to 40 letters still matches");
  assert.equal(askedAfterLeft(ask, [{ side: "before", where: "x".repeat(40) }]).left.length, 1, "a before photo doesn't count");
  assert.equal(askedAfterLeft([{ ...ask[0], from: "worker" }], []), null, "only the boss's ask");
}
// 📅 29 Dec: a return visit is stamped once every 🚫 place has an after photo taken since the boss sent it.
{
  const h = { "X-HPD-Job": "ER08795", "X-HPD-Pass": pass };
  const tell = async (b = { askedIn: true, revisit: true }, head = h) => handleWorkerPublic(say(head, b), "worker-chat", env, fake, async () => "tok");
  const visit = async () => (await (await tell()).json()).visit;
  const shot = (mediaId, where, takenAt) => handleWorkerPublic(up(h, { ...photo, mediaId, side: "after", where, takenAt }), "worker-start", env, fake, async () => "tok");
  const mine = () => stamps.filter((s) => s.patch.WorkerReturnInAt);
  const sentAt = "2026-12-20T15:00:00.000Z";
  assert.deepEqual(await visit(), { asked: false, left: 0, told: false }, "no return visit: nothing");
  shared.overrides = { ER08795: { ReturnVisitAt: sentAt, ReturnVisitPlaces: "Yy public hall · #4 Yy door/frame" } };
  await shot("rv-old", "Yy public hall", "2026-12-10T15:00:00Z");
  assert.deepEqual(await visit(), { asked: true, left: 2, told: false }, "a photo from before the return visit doesn't count");
  await shot("rv-1", "Yy public hall", "2026-12-21T15:00:00Z");
  assert.deepEqual(await visit(), { asked: true, left: 1, told: false }, "one of two: not yet");
  await shot("rv-2", "#4 Yy door/frame", "2026-12-21T15:10:00Z");
  shared.down = true;
  assert.deepEqual(await visit(), { asked: true, left: -1, told: false }, "status server busy: not told, his phone asks again");
  shared.down = false;
  assert.equal(mine().length, 0, "nothing stamped yet");
  assert.equal((await (await tell({ askedIn: true })).json()).visit, undefined, "a normal job never reads the shared list");
  assert.deepEqual(await visit(), { asked: true, left: 0, told: true });
  assert.equal(mine().length, 1);
  assert.equal(mine()[0].merge, true, "the job's other fields stay");
  assert.deepEqual(Object.keys(mine()[0].patch).sort(), ["WorkerReturnFor", "WorkerReturnInAt"], "only times");
  assert.equal(mine()[0].patch.WorkerReturnFor, sentAt);
  Object.assign(shared.overrides.ER08795, mine()[0].patch);
  assert.equal((await visit()).told, true);
  assert.equal(mine().length, 1, "another photo of the same visit: not stamped again");
  assert.equal((await tell({ askedIn: true, revisit: true }, { "X-HPD-Job": "ER08795" })).status, 403, "no pass: nothing");
  const long = "Second floor public hallway ceiling and the walls";
  assert.equal(returnVisitLeft({ ReturnVisitAt: sentAt, ReturnVisitPlaces: long }, [{ side: "after", where: long.slice(0, 40).trim(), taken: "2026-12-21T15:00:00Z" }]).left.length, 0, "a long name cut to 40 letters by the link still matches");
  assert.equal(returnVisitLeft({ ReturnVisitAt: sentAt, ReturnVisitPlaces: "Kitchen", HpdClosedReason: "Closed" }, []), null, "closed by HPD: nothing");
  console.log("PASS return visit done: stamped once, when every place is in");
}
console.log("PASS the test job link sends its photos");
