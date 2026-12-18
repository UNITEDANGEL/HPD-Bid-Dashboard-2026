// 👷 Worker view: the link made by "Send to a worker" opens a lite job page (address, work, navigate, call, photo ticks, done);
// the job rides in the # part (never sent to a server); no bid / money words.
import assert from "node:assert/strict";
import { chromium } from "playwright";
const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const b64 = (s) => Buffer.from(s, "utf8").toString("base64url");
const job = { id: "EQ15239", address: "1207 1 AVENUE, NEW YORK, 10065", apt: "4B", by: "11/20/2026", work: ["Replace kitchen faucet", "Patch ceiling 2 x 2 ft"], photos: ["Before photos", "After photos"], contact: { name: "Super Jose", phone: "(212) 555-0147", note: "basement door" }, tenant: { name: "Tenant A", phone: "(718) 555-0100" }, where: "Inside the apartment (apt 4B): kitchen", full: "REPLACE THE KITCHEN FAUCET.\nPATCH THE CEILING." };
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await c.addInitScript(() => { navigator.share = (d) => { window.__shared = d; return Promise.resolve(); }; });
  const page = await c.newPage();
  const errors = []; const requests = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => requests.push(r.url()));
  await page.goto(`${baseUrl}/worker/`, { waitUntil: "load" });
  await page.locator('[data-hpd-smoke="worker-empty"]').waitFor({ timeout: 30000 });
  await page.goto(`${baseUrl}/worker/#j=${b64(JSON.stringify(job))}`, { waitUntil: "load" });
  await page.reload({ waitUntil: "load" });
  await page.locator('[data-hpd-smoke="worker-job"]').waitFor({ timeout: 30000 });
  assert.match(await page.locator('[data-hpd-smoke="worker-id"]').innerText(), /EQ15239/);
  assert.match(await page.locator('[data-hpd-smoke="worker-address"]').innerText(), /1207 1 AVENUE, NEW YORK, apt 4B/);
  assert.match(await page.locator('[data-hpd-smoke="worker-nav"]').getAttribute("href"), /google\.com\/maps/);
  assert.equal(await page.locator('[data-hpd-smoke="worker-call-super"]').getAttribute("href"), "tel:2125550147");
  assert.equal(await page.locator('[data-hpd-smoke="worker-work"] li').count(), 2);
  assert.match(await page.locator('[data-hpd-smoke="worker-where"]').innerText(), /Where: Inside the apartment \(apt 4B\): kitchen/);
  assert.match(await page.locator('[data-hpd-smoke="worker-full"]').innerText(), /REPLACE THE KITCHEN FAUCET\.\nPATCH THE CEILING\./);
  assert.equal(await page.locator('[data-hpd-smoke="worker-call-tenant"]').getAttribute("href"), "tel:7185550100");
  // 🛒 3 Dec (plan): the worker sees the same store list as the job card.
  assert.match(await page.locator('[data-hpd-smoke="worker-buy"]').innerText(), /What to buy[\s\S]*plumbing fittings[\s\S]*trash bags/);
  // 25 Nov (owner: "labels for the before and after pictures ... a video button ... multiple before photos, multiple before
  // videos, same as after"): a BEFORE part and an AFTER part, each with 📷 Photo, 🎥 Video and 🖼 From phone; every one is
  // labeled. This link has no upload pass (an older link): they wait for the WhatsApp button.
  // ▶ 2 Dec (owner: "being at the location is visiting, not starting ... when he starts the job, the before pictures;
  // when he says finish, the after pictures"): at the door the worker is asked "did you get in?" first; no photo parts yet.
  // ①②③④ 3 Dec (owner: "ask him to take the before pictures so then we'll do the outcome ... then click start the job"):
  // the steps bar, the BEFORE photos at the door first, and "did you get in?" below them.
  // 📍 17 Dec (owner: "start a visit ... then it could be started the job, no access, refused access ... or something custom"):
  // at the door only "what did you find?" (no photo parts, no steps bar); the photos come after he starts the work.
  await page.locator('[data-hpd-smoke="worker-gate"]').waitFor({ timeout: 10000 });
  assert.equal(await page.locator('[data-hpd-smoke="worker-steps"]').count(), 0, "no steps bar before he starts");
  assert.equal(await page.locator('[data-hpd-smoke="worker-side-before"]').count(), 0, "no photos before he starts");
  assert.equal(await page.locator('[data-hpd-smoke="worker-found-other"]').count(), 1, "something else, in his own words");
  await page.locator('[data-hpd-smoke="worker-start"]').click();
  assert.equal(await page.locator('[data-hpd-smoke="worker-steps"]').getAttribute("data-now"), "before", "started, before photos still to take");
  assert.deepEqual(await page.locator('[data-hpd-smoke="worker-steps"] li').evaluateAll((els) => els.map((e) => e.dataset.step)), ["visit", "start", "before", "after"]);
  await page.locator('[data-hpd-smoke="worker-side-before"]').waitFor({ timeout: 5000 });
  assert.equal(await page.locator('[data-hpd-smoke="worker-side-after"]').count(), 0, "no after photos until Finish");
  // 📸 6 Dec (plan 2026-12-06-a): the same photo box as the job card: what is still needed and one big Take photo button.
  const box = page.locator('[data-hpd-smoke="worker-photo-box"]');
  assert.match(await box.locator('[data-hpd-smoke="worker-photo-head"]').innerText(), /Still to take: before photos, before video/);
  assert.deepEqual(await box.locator('li').evaluateAll((els) => els.map((e) => e.dataset.hpdSmoke)), ["worker-photo-box-before-photos", "worker-photo-box-before-video"], "no after items until Finish");
  assert.equal(await page.locator('[data-hpd-smoke="worker-photo-take"]').getAttribute("data-side"), "before");
  assert.match(await page.locator('[data-hpd-smoke="worker-photo-take"]').innerText(), /📷 Take before photo/);
  { const r = await page.locator('[data-hpd-smoke="worker-photo-take"]').boundingBox(); assert.ok(r && r.height >= 44 && r.x + r.width <= 390, "Take photo: big and fits"); }
  await page.locator('[data-hpd-smoke="worker-finish"]').click();
  await page.locator('[data-hpd-smoke="worker-side-after"]').waitFor({ timeout: 5000 });
  for (const side of ["before", "after"]) {
    const sec = page.locator(`[data-hpd-smoke="worker-side-${side}"]`);
    assert.match(await sec.innerText(), side === "before" ? /BEFORE the work/ : /AFTER the work/);
    assert.equal(await page.locator(`[data-hpd-smoke="worker-photo-file-${side}"]`).getAttribute("capture"), "environment");
    assert.equal(await page.locator(`[data-hpd-smoke="worker-video-file-${side}"]`).getAttribute("accept"), "video/*");
    for (const k of ["photo", "video"]) { const r = await page.locator(`[data-hpd-smoke="worker-${k}-${side}"]`).boundingBox(); assert.ok(r && r.height >= 44 && r.x + r.width <= 390, `${side} ${k}: big enough and fits the phone`); }
  }
  // 📍 Spot first (owner, 25 Nov: "label the location where the picture is taken"): tapping Photo before a spot asks for it.
  // 📍 4 Dec (owner: "if there's only one location you automatically do that for him"): kitchen faucet = the kitchen, one place:
  // picked by itself, the place buttons folded away behind ✏️ Change place.
  assert.match(await page.locator('[data-hpd-smoke="worker-spot-now"]').innerText(), /Taking photos in: Kitchen faucet[\s\S]*From the work description/);
  assert.equal(await page.locator('[data-hpd-smoke="worker-spot"]').count(), 0, "one place: nothing to pick");
  await page.locator('[data-hpd-smoke="worker-spot-change"]').click();
  assert.deepEqual(await page.locator('[data-hpd-smoke="worker-spot"][data-from-hpd="1"]').evaluateAll((els) => els.map((e) => [e.dataset.spot, e.textContent])), [["Kitchen faucet", "📄 Kitchen faucet"], ["Kitchen", "📄 Kitchen"]], "the spots HPD's description names come first (26 Nov)");
  assert.equal(await page.locator('[data-hpd-smoke="worker-spot"]').first().getAttribute("data-spot"), "Kitchen faucet");
  await page.locator('[data-hpd-smoke="worker-spot"][data-spot="Kitchen"]').click();
  assert.match(await page.locator('[data-hpd-smoke="worker-spot-now"]').innerText(), /Taking photos in: Kitchen/);
  await page.locator('[data-hpd-smoke="worker-photo-file-before"]').setInputFiles([{ name: "a.jpg", mimeType: "image/jpeg", buffer: Buffer.from("x") }, { name: "b.jpg", mimeType: "image/jpeg", buffer: Buffer.from("y") }]);
  await page.locator('[data-hpd-smoke="worker-video-file-before"]').setInputFiles({ name: "v.mp4", mimeType: "video/mp4", buffer: Buffer.from("video") });
  await page.locator('[data-hpd-smoke="worker-photo-file-after"]').setInputFiles({ name: "c.jpg", mimeType: "image/jpeg", buffer: Buffer.from("z") });
  await page.waitForFunction(() => document.querySelectorAll('[data-hpd-smoke="worker-item"]').length === 4, null, { timeout: 5000 });
  // 📸 18 Dec: the count for the spot he is in, on the side he is on (after): 1 of 2 photos, 0 of 2 videos, no ✅ yet.
  await page.waitForFunction(() => document.querySelector('[data-hpd-smoke="worker-spot-count"]')?.getAttribute("data-photos") === "1", null, { timeout: 5000 });
  assert.match(await page.locator('[data-hpd-smoke="worker-spot-count"]').innerText(), /Here: 📷 1 of 2 · 🎥 0 of 2$/);
  assert.equal(await page.locator('[data-hpd-smoke="worker-spot-full"]').count(), 0);
  assert.equal(await page.locator('[data-hpd-smoke="worker-item"][data-side="before"]').count(), 3);
  // The video can finish before the photos (28 Nov: CI saw it first), so the labels are compared in any order.
  assert.deepEqual((await page.locator('[data-hpd-smoke="worker-item"] b').allInnerTexts()).sort(), ["BEFORE · Kitchen", "BEFORE · Kitchen", "BEFORE 🎥 · Kitchen", "AFTER · Kitchen"].sort());
  assert.match(await page.locator('[data-hpd-smoke="worker-count-before"]').innerText(), /3 taken/);
  assert.equal(await page.locator('[data-hpd-smoke="worker-photo-box"] li').count(), 4, "after Finish: before and after in the box");
  assert.match(await page.locator('[data-hpd-smoke="worker-photo-head"]').innerText(), /Still to take: after video$/);
  assert.equal(await page.locator('[data-hpd-smoke="worker-photo-take"]').getAttribute("data-video"), "1");
  assert.match(await page.locator('[data-hpd-smoke="worker-photo-take"]').innerText(), /🎥 Take after video/);
  assert.equal(await page.locator('[data-hpd-smoke="worker-photo-box-before-video"]').getAttribute("data-done"), "1");
  // 25 Nov (owner: "I don't need them to send me back on WhatsApp"): no WhatsApp button; an old link (no upload pass) says
  // to ask for the job again.
  assert.equal(await page.locator('[data-hpd-smoke="worker-send-photos"]').count(), 0, "no WhatsApp step");
  assert.match(await page.locator('[data-hpd-smoke="worker-old-link"]').innerText(), /old link.+Ask your boss to send you the job again/);
  // 🏷 25 Nov (owner: "label for the work order number, address, location, bathroom or public hallway"): what's printed on each photo.
  assert.match(await page.locator('[data-hpd-smoke="worker-label-before"]').innerText(), /BEFORE · OMO EQ15239 · KITCHEN · Inside the apartment \(apt 4B\): kitchen · .+, apt 4B · date taken/);
  assert.match(await page.locator('[data-hpd-smoke="worker-label-after"]').innerText(), /AFTER · OMO EQ15239/);
  await page.evaluate(() => { window.__shared = null; });
  await page.locator('[data-hpd-smoke="worker-done"]').click();
  await page.waitForFunction(() => window.__shared, null, { timeout: 5000 });
  assert.match(await page.evaluate(() => window.__shared.text), /EQ15239 is done\. Before: 3, after: 1\./);
  await page.reload({ waitUntil: "load" });
  await page.locator('[data-hpd-smoke="worker-done"]').waitFor();
  assert.match(await page.locator('[data-hpd-smoke="worker-done"]').innerText(), /Done/);
  // 🔒 3 Dec (owner: "with the Worker job done ... closed"): one big CLOSED box once it's done.
  assert.match(await page.locator('[data-hpd-smoke="worker-closed"]').innerText(), /CLOSED[\s\S]*Job done/);
  const body = await page.locator("body").innerText();
  assert.ok(!/\b(bid|price|invoice|\$\d)/i.test(body), "no money words");
  assert.ok(!requests.some((u) => u.includes("EQ15239") || u.includes("Jose")), "job never sent to a server");
  // 20 Nov (owner's screenshot from WhatsApp: an empty Worker page): a short link without HPD's description still shows
  // it (read from the public job list by the job number), and a link cut on the way says so.
  await page.goto(`${baseUrl}/worker/#o=EQ15239&t=Ana&p=7185550100`, { waitUntil: "load" });
  await page.reload({ waitUntil: "load" });
  await page.locator('[data-hpd-smoke="worker-job"]').waitFor({ timeout: 30000 });
  await page.waitForFunction(() => /DRAINAGE/i.test(document.querySelector('[data-hpd-smoke="worker-full"]')?.textContent || ""), null, { timeout: 30000 });
  assert.match(await page.locator('[data-hpd-smoke="worker-address"]').innerText(), /📍 \S.*\d/);
  assert.ok((await page.locator('[data-hpd-smoke="worker-work"] li').count()) >= 1, "the work lines from HPD's description");
  // 🏢 The building's Street View, from the job's spot (owner, 2 Dec); no phone numbers in HPD's description.
  assert.match(await page.locator('[data-hpd-smoke="worker-building"]').getAttribute("href"), /google\.com\/maps\/@\?.*map_action=pano/);
  assert.doesNotMatch(await page.locator('[data-hpd-smoke="worker-full"]').innerText(), /\(?\d{3}\)?[\s.-]*\d{3}[\s.-]?\d{4}/);
  assert.equal(await page.locator('[data-hpd-smoke="worker-call-tenant"]').getAttribute("href"), "tel:7185550100");
  assert.match(await page.locator('[data-hpd-smoke="worker-call-tenant"]').innerText(), /Ana/);
  assert.equal(await page.locator('[data-hpd-smoke^="worker-side-"]').count(), 2, "Before and After parts");
  await page.goto(`${baseUrl}/worker/#j=${b64(JSON.stringify(job)).slice(0, 60)}`, { waitUntil: "load" });
  await page.reload({ waitUntil: "load" });
  await page.locator('[data-hpd-smoke="worker-cut"]').waitFor({ timeout: 30000 });
  assert.ok(!requests.some((u) => u.includes("EQ15239") || u.includes("Jose")), "job never sent to a server");
  // With the upload pass (k=…, 25 Nov): each one goes straight to the job card as soon as it's taken, in pieces, labeled.
  const ups = [];
  // 💬 26 Nov: the chat with the boss on the job page (same pass).
  let remoteFiles = [];
  const starts = [];
  const onways = [];
  const chatLog = [{ at: "2026-11-26T14:00:00.000Z", from: "boss", text: "Call me when you get there" }];
  await c.route(/\/api\/drive\/worker-chat$/, async (r) => {
    const h = r.request().headers();
    if (h["x-hpd-pass"] !== "1a2.ABCDEFGHIJKLMNOPQRSTUV") return r.fulfill({ status: 403, json: { error: "no pass" } });
    const b = JSON.parse(r.request().postData() || "{}");
    if (b.onway) { onways.push({ job: h["x-hpd-job"], ...b }); const again = onways.filter((o) => o.job === h["x-hpd-job"]).length > 1; if (!again) chatLog.push({ at: new Date().toISOString(), from: "worker", text: `🚗 On my way · about ${b.minutes} min · the tenant got a text`, onway: true }); return r.fulfill({ json: { messages: chatLog, texted: !again, why: again ? "already" : "", text: "Hello…" } }); }
    if (b.clock) chatLog.push({ at: new Date().toISOString(), from: "worker", text: `${b.clock.kind === "in" ? "🟢 Clocked in" : "🔴 Clocked out"} · ${b.clock.dist ?? "?"} m`, clock: b.clock });
    else if (b.text) chatLog.push({ at: new Date().toISOString(), from: "worker", text: b.text, ...(b.done ? { done: true } : {}) });
    return r.fulfill({ json: b.files ? { messages: chatLog, files: h["x-hpd-job"] === "EQ15239" ? remoteFiles : [] } : { messages: chatLog } });
  });
  await c.route(/\/api\/drive\/worker-(start|piece)/, async (r) => {
    const h = r.request().headers();
    if (r.request().url().endsWith("worker-start")) { const b = JSON.parse(r.request().postData()); starts.push(b); ups.push({ job: h["x-hpd-job"], pass: h["x-hpd-pass"], side: b.side, type: b.mimeType, n: b.n, where: b.where }); return r.fulfill({ json: { session: "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=abc" } }); }
    return r.fulfill({ json: { done: true, id: "f1" } });
  });
  await page.goto(`${baseUrl}/worker/#o=EQ15239&k=1a2.ABCDEFGHIJKLMNOPQRSTUV`, { waitUntil: "load" });
  await page.reload({ waitUntil: "load" });
  await page.locator('[data-hpd-smoke="worker-job"]').waitFor({ timeout: 30000 });
  await page.locator('[data-hpd-smoke="worker-spot-other"]').click();
  await page.locator('[data-hpd-smoke="worker-spot-type"]').fill("back bedroom closet");
  await page.locator('[data-hpd-smoke="worker-spot-type"]').press("Enter");
  await page.locator('[data-hpd-smoke="worker-photo-file-before"]').setInputFiles({ name: "a.jpg", mimeType: "image/jpeg", buffer: Buffer.from("x") });
  await page.locator('[data-hpd-smoke="worker-video-file-after"]').setInputFiles({ name: "v.mov", mimeType: "video/quicktime", buffer: Buffer.from("video") });
  await page.waitForFunction(() => [...document.querySelectorAll('[data-hpd-smoke="worker-item"]')].filter((e) => e.dataset.state === "sent").length === 2, null, { timeout: 10000 });
  // Both go up, in either order (the photo is shrunk first, so the video can finish first).
  ups.sort((x, y) => (x.side === "before" ? 0 : 1) - (y.side === "before" ? 0 : 1));
  assert.deepEqual(ups, [{ job: "EQ15239", pass: "1a2.ABCDEFGHIJKLMNOPQRSTUV", side: "before", type: "image/jpeg", n: 1, where: "Back bedroom closet" }, { job: "EQ15239", pass: "1a2.ABCDEFGHIJKLMNOPQRSTUV", side: "after", type: "video/quicktime", n: 1, where: "Back bedroom closet" }]);
  assert.match(await page.locator('[data-hpd-smoke="worker-sent-line"]').innerText(), /All 2 are on job EQ15239's card/);
  assert.equal(await page.locator('[data-hpd-smoke="worker-send-photos"]').count(), 0, "no WhatsApp step with a pass");
  // A real photo is labeled on the worker's phone (OMO / location / address / date printed on it) and sent as "labeled".
  const jpg = Buffer.from(await page.evaluate(() => { const c = document.createElement("canvas"); c.width = 800; c.height = 600; const x = c.getContext("2d"); for (let i = 0; i < 400; i++) { x.fillStyle = `hsl(${(i * 37) % 360},70%,${30 + (i % 40)}%)`; x.fillRect((i * 53) % 800, (i * 29) % 600, 60, 40); } return c.toDataURL("image/jpeg", 0.9).split(",")[1]; }), "base64");
  const bodies = [];
  page.on("request", (r) => { if (r.url().endsWith("worker-start")) bodies.push(JSON.parse(r.postData())); });
  await page.locator('[data-hpd-smoke="worker-photo-file-after"]').setInputFiles({ name: "IMG_1.jpg", mimeType: "image/jpeg", buffer: jpg });
  await page.waitForFunction(() => [...document.querySelectorAll('[data-hpd-smoke="worker-item"]')].filter((e) => e.dataset.state === "sent").length === 3, null, { timeout: 15000 });
  assert.equal(bodies.length, 1);
  assert.equal(bodies[0].labeled, true, "photo labeled on the worker's phone");
  await page.locator('[data-hpd-smoke="worker-chat-msg"][data-from="boss"]').waitFor({ timeout: 10000 });
  assert.match(await page.locator('[data-hpd-smoke="worker-chat-msg"]').first().innerText(), /Boss · .*Call me when you get there/s);
  await page.locator('[data-hpd-smoke="worker-chat-input"]').fill("I'm here, door is open");
  await page.locator('[data-hpd-smoke="worker-chat-send"]').click();
  await page.locator('[data-hpd-smoke="worker-chat-msg"][data-from="worker"]').waitFor({ timeout: 10000 });
  assert.equal(await page.locator('[data-hpd-smoke="worker-chat-input"]').inputValue(), "", "box empties after sending");
  assert.match(chatLog.slice(-1)[0].text, /I'm here, door is open/);
  // 🔁 28 Nov: the boss asks for a retake: a red box on top; "Take it again" picks the spot and goes to that side.
  chatLog.push({ at: "2026-11-28T14:00:00.000Z", from: "boss", text: "🔁 Please take this again: BEFORE photo · Kitchen. Too dark", retake: { side: "before", where: "Kitchen", video: false, mark: `data:image/jpeg;base64,${jpg.toString("base64")}` } });
  await page.locator('[data-hpd-smoke="worker-retake"]').waitFor({ timeout: 25000 });
  assert.match(await page.locator('[data-hpd-smoke="worker-retake"]').innerText(), /Please take this again: BEFORE photo · Kitchen\. Too dark/);
  // ⭕ 15 Dec: the boss's circled photo shows in the red box; the button is the camera for that item.
  assert.equal(await page.locator('[data-hpd-smoke="worker-retake-mark"]').count(), 1);
  assert.equal(await page.locator('[data-hpd-smoke="worker-retake-file"]').getAttribute("capture"), "environment");
  await page.locator('[data-hpd-smoke="worker-retake-go"]').click();
  assert.match(await page.locator('[data-hpd-smoke="worker-spot-now"]').innerText(), /Taking photos in: Kitchen/);
  await page.locator('[data-hpd-smoke="worker-photo-file-before"]').setInputFiles({ name: "IMG_2.jpg", mimeType: "image/jpeg", buffer: jpg });
  await page.locator('[data-hpd-smoke="worker-retake"]').waitFor({ state: "detached", timeout: 20000 });
  // ✅ Job done goes into the chat (no WhatsApp). (Marked done earlier in this test: undo first.)
  if (/tap to undo/.test(await page.locator('[data-hpd-smoke="worker-done"]').innerText())) await page.locator('[data-hpd-smoke="worker-done"]').click();
  await page.locator('[data-hpd-smoke="worker-done"]').click();
  await page.waitForFunction(() => /Your boss sees it in the chat/.test(document.querySelector('[data-hpd-smoke="worker-msg"]')?.textContent || ""), null, { timeout: 10000 });
  assert.match(chatLog.slice(-1)[0].text, /HPD job EQ15239 is done/);
  assert.equal(chatLog.slice(-1)[0].done, true, "marked done: the boss gets an alert and the finished report");
  // 🚪 30 Nov (ER00108): couldn't do it: the outcome buttons show while not done, and the pick goes into the chat.
  await page.locator('[data-hpd-smoke="worker-done"]').click(); // undo
  await page.locator('[data-hpd-smoke="worker-outcome"]').waitFor({ timeout: 5000 });
  assert.equal(await page.locator('[data-hpd-smoke="worker-closed"]').count(), 0, "undo opens it again");
  // 2 Dec: after Start, No access / Done by others are not asked again (the door asks them): only Refused / Partial work.
  assert.equal(await page.locator('[data-hpd-smoke="worker-outcome-btn"]').count(), 2);
  assert.equal(await page.locator('[data-hpd-smoke="worker-outcome-btn"][data-outcome="no_access"]').count(), 0, "no access is asked at the door only");
  assert.match(await page.locator('[data-hpd-smoke="worker-outcome"]').innerText(), /Had to stop\?/);
  await page.locator('[data-hpd-smoke="worker-outcome-note"]').fill("Super not home");
  await page.locator('[data-hpd-smoke="worker-outcome-btn"][data-outcome="refused_access"]').click();
  await page.waitForFunction(() => /Sent to your boss: Refused access/.test(document.querySelector('[data-hpd-smoke="worker-msg"]')?.textContent || ""), null, { timeout: 10000 });
  assert.match(chatLog.slice(-1)[0].text, /^🚫 HPD job EQ15239 · Refused access: they would not let me do the work\. Before photos: \d+, after: \d+\. Note: Super not home$/);
  assert.equal(await page.locator('[data-hpd-smoke="worker-outcome-btn"][data-outcome="refused_access"]').getAttribute("aria-pressed"), "true");
  await page.locator('[data-hpd-smoke="worker-done"]').click(); // back to done for the rest of the test
  // ✅ 30 Nov idea list. Room checklist + 👍 from the boss: what reached the job card, per room.
  remoteFiles = starts.map((b) => ({ mediaId: b.mediaId, side: b.side, where: b.where, video: b.mimeType.startsWith("video/"), ok: b.mediaId === bodies[0].mediaId }));
  // 🕘 Clock in / out with the place (and how far from the building).
  await c.grantPermissions(["geolocation"], { origin: baseUrl });
  await c.setGeolocation({ latitude: 40.6501, longitude: -73.9496 });
  await page.locator('[data-hpd-smoke="worker-clock-in"]').click();
  await page.waitForFunction(() => document.querySelector('[data-hpd-smoke="worker-clock"]')?.getAttribute("data-state") === "in", null, { timeout: 15000 });
  const inMsg = chatLog.find((m) => m.clock?.kind === "in");
  assert.ok(inMsg && Math.abs(inMsg.clock.lat - 40.6501) < 1e-6 && Math.abs(inMsg.clock.lng + 73.9496) < 1e-6, "place sent");
  assert.equal(await page.locator('[data-hpd-smoke="worker-clock-out"]').isEnabled(), true);
  // ⏱ 2 Dec: a timer counts from the clock in, every second.
  await page.waitForFunction(() => /⏱ 0:00:0[2-9]/.test(document.querySelector('[data-hpd-smoke="worker-clock-timer"]')?.textContent || ""), null, { timeout: 15000 });
  await page.locator('[data-hpd-smoke="worker-item-ok"]').first().waitFor({ timeout: 10000 });
  const room = page.locator('[data-hpd-smoke="worker-room"][data-room="Back bedroom closet"]');
  assert.equal(await room.getAttribute("data-before"), "1");
  assert.equal(await room.getAttribute("data-after"), "2");
  assert.match(await room.innerText(), /✅ Back bedroom closet[\s\S]*✓ Before 1[\s\S]*✓ After 2[\s\S]*👍1/);
  assert.equal(await page.locator('[data-hpd-smoke="worker-room"][data-room="Kitchen"]').getAttribute("data-after"), "0", "Kitchen: before only");
  assert.match(await page.locator('[data-hpd-smoke="worker-rooms-left"]').innerText(), /still need/);
  await page.locator('[data-hpd-smoke="worker-clock-out"]').click();
  // 🚪 11 Dec: HPD's Bathroom has no after photo yet, so the clock-out check opens first; Clock out anyway still clocks out
  // and (plan item 22) names the Bathroom for the boss's alert.
  await page.locator('[data-hpd-smoke="worker-out-anyway"]').click();
  await page.waitForFunction(() => document.querySelector('[data-hpd-smoke="worker-clock"]')?.getAttribute("data-state") === "out", null, { timeout: 15000 });
  assert.deepEqual(chatLog.find((m) => m.clock?.kind === "out")?.clock.left, ["Bathroom"], "the place with no after photo goes with the clock out");
  // 🌑 A dark photo: shown with the reason; Send anyway sends it, Retake drops it.
  const dark = Buffer.from(await page.evaluate(() => { const c = document.createElement("canvas"); c.width = 400; c.height = 300; const x = c.getContext("2d"); x.fillStyle = "#050505"; x.fillRect(0, 0, 400, 300); return c.toDataURL("image/jpeg", 0.9).split(",")[1]; }), "base64");
  const sentBefore = bodies.length;
  await page.locator('[data-hpd-smoke="worker-photo-file-before"]').setInputFiles({ name: "IMG_3.jpg", mimeType: "image/jpeg", buffer: dark });
  await page.locator('[data-hpd-smoke="worker-doubt"]').waitFor({ timeout: 10000 });
  assert.match(await page.locator('[data-hpd-smoke="worker-doubt-why"]').innerText(), /Too dark/);
  assert.equal(bodies.length, sentBefore, "not sent by itself");
  await page.locator('[data-hpd-smoke="worker-doubt-send"]').click();
  await page.locator('[data-hpd-smoke="worker-doubt"]').waitFor({ state: "detached", timeout: 5000 });
  await page.waitForTimeout(1500);
  assert.equal(bodies.length, sentBefore + 1, "sent anyway");
  await page.locator('[data-hpd-smoke="worker-photo-file-before"]').setInputFiles({ name: "IMG_4.jpg", mimeType: "image/jpeg", buffer: dark });
  await page.locator('[data-hpd-smoke="worker-doubt"]').waitFor({ timeout: 10000 });
  await page.locator('[data-hpd-smoke="worker-doubt-retake"]').click();
  await page.locator('[data-hpd-smoke="worker-doubt"]').waitFor({ state: "detached", timeout: 5000 });
  assert.equal(bodies.length, sentBefore + 1, "retake: the dark one is not sent");
  // 🗂 One link for all the worker's jobs: the list, then a job, then back to the list.
  await page.goto(`${baseUrl}/worker/#w=EQ15239.1a2.ABCDEFGHIJKLMNOPQRSTUV.4B~EQ15489.1a2.ABCDEFGHIJKLMNOPQRSTUV~ER09354.1a2.ABCDEFGHIJKLMNOPQRSTUV`, { waitUntil: "load" });
  await page.reload({ waitUntil: "load" });
  await page.locator('[data-hpd-smoke="worker-list"]').waitFor({ timeout: 30000 });
  assert.equal(await page.locator('[data-hpd-smoke="worker-list-job"]').count(), 3);
  await page.waitForFunction(() => /395 MAPLE STREET/.test(document.querySelector('[data-hpd-smoke="worker-list-job"][data-job="EQ15489"]')?.textContent || ""), null, { timeout: 30000 });
  assert.match(await page.locator('[data-hpd-smoke="worker-list-job"][data-job="EQ15239"]').innerText(), /apt 4B/);
  await page.locator('[data-hpd-smoke="worker-list-job"][data-job="EQ15489"]').click();
  await page.locator('[data-hpd-smoke="worker-job"]').waitFor({ timeout: 30000 });
  assert.equal(await page.locator('[data-hpd-smoke="worker-id"]').innerText(), "EQ15489");
  await page.locator('[data-hpd-smoke="worker-next"][data-next="visit"]').waitFor({ timeout: 10000 });
  await page.locator('[data-hpd-smoke="worker-back-list"]').click();
  await page.locator('[data-hpd-smoke="worker-list"]').waitFor({ timeout: 30000 });
  // One spot named several ways in HPD's description ("Building entrance door", "Entrance door", "Entrance") is one row.
  await page.locator('[data-hpd-smoke="worker-list-job"][data-job="ER09354"]').click();
  await page.locator('[data-hpd-smoke="worker-rooms"]').waitFor({ timeout: 30000 });
  assert.deepEqual(await page.locator('[data-hpd-smoke="worker-room"]').evaluateAll((els) => els.map((e) => e.dataset.room)), ["Building entrance door", "Public hall"]);
  // 🗣 30 Nov idea 4: Español (remembered on the phone); HPD's words and the room names stay in English.
  assert.equal(await page.locator('[data-hpd-smoke="worker-lang"]').innerText(), "🌐 Español");
  await page.locator('[data-hpd-smoke="worker-lang"]').click();
  await page.waitForFunction(() => document.querySelector('[data-hpd-smoke="worker-lang"]')?.getAttribute("data-lang") === "es");
  assert.equal(await page.locator('[data-hpd-smoke="worker-nav"]').innerText(), "🧭 Cómo llegar");
  await page.locator('button[data-hpd-smoke="worker-next-go"]').click(); // 📍 start the visit first
  assert.match(await page.locator('[data-hpd-smoke="worker-start"]').innerText(), /Sí, entré/);
  await page.locator('[data-hpd-smoke="worker-start"]').click();
  assert.match(await page.locator('[data-hpd-smoke="worker-side-before"] h3').innerText(), /ANTES del trabajo/);
  assert.match(await page.locator('[data-hpd-smoke="worker-photo-before"]').innerText(), /📷 Foto/);
  assert.match(await page.locator('[data-hpd-smoke="worker-done"]').innerText(), /Trabajo terminado/);
  assert.match(await page.locator('[data-hpd-smoke="worker-back-list"]').innerText(), /Todos mis trabajos/);
  assert.deepEqual(await page.locator('[data-hpd-smoke="worker-room"]').evaluateAll((els) => els.map((e) => e.dataset.room)), ["Building entrance door", "Public hall"], "room names stay English (printed on the photos for HPD)");
  await page.reload({ waitUntil: "load" });
  await page.locator('[data-hpd-smoke="worker-job"]').waitFor({ timeout: 30000 });
  await page.waitForFunction(() => document.querySelector('[data-hpd-smoke="worker-lang"]')?.getAttribute("data-lang") === "es", null, { timeout: 10000 });
  await page.locator('[data-hpd-smoke="worker-back-list"]').click();
  await page.locator('[data-hpd-smoke="worker-list"]').waitFor({ timeout: 30000 });
  assert.match(await page.locator('[data-hpd-smoke="worker-list"] .ios-navbar').innerText(), /Tus trabajos[\s\S]*3 trabajos/i);
  await page.locator('[data-hpd-smoke="worker-lang"]').click();
  assert.match(await page.locator('[data-hpd-smoke="worker-list"] .ios-navbar').innerText(), /Your jobs[\s\S]*3 jobs/i);
  // 30 Nov (owner: "once the Worker clicks on the link, the job should be automatically added to the list"): a new job's
  // own link joins the worker's list by itself, and the list opens it with its tenant (the job's own link is kept).
  await page.goto(`${baseUrl}/worker/#o=EQ15240&k=1a2.ABCDEFGHIJKLMNOPQRSTUV&t=Ana&p=7185550100`, { waitUntil: "load" });
  await page.reload({ waitUntil: "load" });
  await page.locator('[data-hpd-smoke="worker-job"]').waitFor({ timeout: 30000 });
  await page.locator('[data-hpd-smoke="worker-clock-in"]').waitFor({ timeout: 10000 });
  await page.locator('[data-hpd-smoke="worker-back-list"]').click();
  await page.locator('[data-hpd-smoke="worker-list"]').waitFor({ timeout: 30000 });
  assert.deepEqual(await page.locator('[data-hpd-smoke="worker-list-job"]').evaluateAll((els) => els.map((e) => e.dataset.job)), ["EQ15239", "EQ15489", "ER09354", "EQ15240"]);
  assert.match(await page.locator('[data-hpd-smoke="worker-list-job"][data-job="EQ15240"]').getAttribute("href"), /#o=EQ15240&k=.*&t=Ana/);
  // 🗺 1 Dec idea 5: the day in order (from where the phone is) and one route button for the open jobs.
  await c.setGeolocation({ latitude: 40.8448, longitude: -73.8648 });
  await page.locator('[data-hpd-smoke="worker-day-order"]').click();
  await page.locator('[data-hpd-smoke="worker-day-how"]').waitFor({ timeout: 15000 });
  assert.match(await page.locator('[data-hpd-smoke="worker-day-how"]').innerText(), /Nearest first from where you are/);
  const order = await page.locator('[data-hpd-smoke="worker-list-job"]').evaluateAll((els) => els.map((e) => e.dataset.job));
  assert.equal(order.length, 4); assert.deepEqual([...order].sort(), ["EQ15239", "EQ15240", "EQ15489", "ER09354"]);
  const route = new URL(await page.locator('[data-hpd-smoke="worker-day-route"]').getAttribute("href"));
  assert.equal(route.hostname, "www.google.com"); assert.equal(route.pathname, "/maps/dir/");
  assert.match(await page.locator('[data-hpd-smoke="worker-day-route"]').innerText(), /Drive the whole route \(\d+ stops\)/);
  // 🚗 1 Dec idea 1: On my way: one tap, the tenant's phone and the minutes go to the server; a second tap doesn't text again.
  { const keep = chatLog.filter((m) => !m.clock); chatLog.length = 0; chatLog.push(...keep); } // the real server keeps each job's chat apart
  await page.locator('[data-hpd-smoke="worker-list-job"][data-job="EQ15240"]').click();
  await page.locator('[data-hpd-smoke="worker-onway"]').waitFor({ timeout: 30000 });
  await page.locator('[data-hpd-smoke="worker-onway-btn"][data-min="20"]').click();
  await page.waitForFunction(() => /tenant got a text/.test(document.querySelector('[data-hpd-smoke="worker-msg"]')?.textContent || ""), null, { timeout: 15000 });
  assert.equal(onways[0].job, "EQ15240"); assert.equal(onways[0].minutes, 20); assert.equal(onways[0].phone, "7185550100");
  await page.locator('[data-hpd-smoke="worker-onway-btn"][data-min="10"]').click();
  await page.waitForFunction(() => /Already told/.test(document.querySelector('[data-hpd-smoke="worker-msg"]')?.textContent || ""), null, { timeout: 15000 });
  // 🚪 2 Dec (owner 20261202183948: "bigger display of the address ... no access, refused access or work done by others ... he
  // might not be able to take a picture, that's OK, just write I could not take image"): big address; 3 choices at the door.
  assert.ok(await page.locator('[data-hpd-smoke="worker-address"] strong').evaluate((e) => parseFloat(getComputedStyle(e).fontSize)) >= 26, "big address");
  await page.locator('button[data-hpd-smoke="worker-next-go"]').click(); // 📍 17 Dec: start the visit, then the choices
  for (const g of ["noaccess", "refused", "others"]) await page.locator(`[data-hpd-smoke="worker-gate-${g}"]`).waitFor({ timeout: 10000 });
  await page.locator('[data-hpd-smoke="worker-gate-refused"]').click();
  await page.locator('[data-hpd-smoke="worker-noaccess"][data-gate="refused_access"]').waitFor({ timeout: 10000 });
  assert.ok(chatLog.some((m) => /HPD job EQ15240 · Refused access/.test(m.text)), "refused access goes to the boss");
  assert.match(await page.locator('[data-hpd-smoke="worker-side-before"] h3').innerText(), /Photo of the door \(refused access\)/);
  assert.equal(await page.locator('[data-hpd-smoke="worker-second-try-day"]').count(), 0, "refused: no 2nd try");
  // 🔁 3 Dec (plan): No access shows the day of the 2nd try, 3 days later.
  await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (/EQ15240/.test(k) && !/link/.test(k)) { const o = JSON.parse(localStorage.getItem(k) || "{}"); if (o && typeof o === "object" && "gate" in o) localStorage.setItem(k, JSON.stringify({ ...o, gate: "no_access", gateAt: new Date().toISOString() })); } });
  await page.reload({ waitUntil: "load" });
  const second = page.locator('[data-hpd-smoke="worker-second-try-day"]');
  await second.waitFor({ timeout: 20000 });
  const due = new Date(Date.now() + 3 * 86400000).toLocaleDateString("en-US", { timeZone: "America/New_York", weekday: "long", month: "short", day: "numeric" });
  assert.match(await second.innerText(), new RegExp(`2nd try: ${due} \\(72 hours later\\)`));
  await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (/EQ15240/.test(k) && !/link/.test(k)) { const o = JSON.parse(localStorage.getItem(k) || "{}"); if (o && typeof o === "object" && "gate" in o) localStorage.setItem(k, JSON.stringify({ ...o, gate: "refused_access" })); } });
  await page.reload({ waitUntil: "load" });
  await page.locator('[data-hpd-smoke="worker-noaccess"][data-gate="refused_access"]').waitFor({ timeout: 20000 });
  // 📷 2 Dec (owner: "they should ask me to take the image ... and if I couldn't take it then ... I couldn't take the image"):
  // the camera button comes first, then From phone, then I could not take a photo.
  const doorOrder = await page.locator('[data-hpd-smoke="worker-noaccess"]').evaluate((s) => [...s.querySelectorAll("[data-hpd-smoke]")].map((e) => e.getAttribute("data-hpd-smoke")).filter((k) => /^worker-(noaccess-photo|noaccess-upload|nophoto)$/.test(k)));
  assert.deepEqual(doorOrder, ["worker-noaccess-photo", "worker-noaccess-upload", "worker-nophoto"], "camera first, I could not take a photo last");
  assert.equal(await page.locator('[data-hpd-smoke="worker-noaccess-photo-file"]').getAttribute("capture"), "environment", "opens the camera");
  await page.locator('[data-hpd-smoke="worker-nophoto"]').click();
  await page.waitForFunction(() => /Told your boss: no photo/.test(document.querySelector('[data-hpd-smoke="worker-nophoto"]')?.textContent || ""), null, { timeout: 10000 });
  assert.ok(chatLog.some((m) => m.text === "📵 HPD job EQ15240: I could not take a picture."), "no photo goes to the boss");
  // 🚪 18 Dec (owner: "automatically check him out ... close out the job, send me the message, I'll take care of the rest"):
  // refused + no photo = the visit closes by itself: one line to the boss, "Closed out" on his page.
  await page.locator('[data-hpd-smoke="worker-closed-out"]').waitFor({ timeout: 15000 });
  await page.waitForFunction(() => true);
  for (let i = 0; i < 30 && !chatLog.some((m) => /^✅ HPD job EQ15240: visit closed · Refused access · no photo\. Boss, the rest is yours\.$/.test(m.text || "")); i++) await page.waitForTimeout(300);
  assert.ok(chatLog.some((m) => /^✅ HPD job EQ15240: visit closed · Refused access · no photo\. Boss, the rest is yours\.$/.test(m.text || "")), JSON.stringify(chatLog.slice(-3)));
  const closedMsgs = chatLog.filter((m) => /visit closed/.test(m.text || "")).length;
  await page.reload({ waitUntil: "load" });
  await page.locator('[data-hpd-smoke="worker-closed-out"]').waitFor({ timeout: 15000 });
  assert.equal(chatLog.filter((m) => /visit closed/.test(m.text || "")).length, closedMsgs, "sent once, not again after a reload");
  // 📍 4 Dec: two places (bathroom and public hallway) = the worker is asked which one before the first photo; two spots of
  // one room (bathroom ceiling + bathroom wall) = the bathroom, picked by itself.
  for (const [id, full, auto] of [["EQ15291", "REPAIR THE CEILING AT THE BATHROOM.\nREPAIR THE FLOOR AT THE PUBLIC HALLWAY.", ""], ["EQ15292", "REPAIR THE CEILING AT THE BATHROOM. PATCH THE BATHROOM WALL.", "Bathroom"]]) {
    await page.goto(`${baseUrl}/worker/#j=${b64(JSON.stringify({ ...job, id, work: ["Repair"], full, where: "" }))}`, { waitUntil: "load" });
    await page.reload({ waitUntil: "load" });
    await page.locator('[data-hpd-smoke="worker-start"]').click({ timeout: 30000 }); // 📍 17 Dec: photos come after he starts
    await page.locator('[data-hpd-smoke="worker-side-before"]').waitFor({ timeout: 30000 });
    if (auto) {
      assert.match(await page.locator('[data-hpd-smoke="worker-spot-now"]').innerText(), new RegExp(`Taking photos in: ${auto}\\b`));
      assert.equal(await page.locator('[data-hpd-smoke="worker-spot-now"]').getAttribute("data-auto"), "1");
      assert.equal(await page.locator('[data-hpd-smoke^="worker-place-tag"]').count(), 0, "one place: no tag on the buttons");
    } else {
      // 🏷 Plan item 4 (7 Dec): two places = asked one item at a time, "📍 Bathroom ceiling: before?", then the next item.
      const now = page.locator('[data-hpd-smoke="worker-spot-now"]');
      assert.equal(await now.getAttribute("data-ask"), "before");
      assert.match(await now.innerText(), /Bathroom ceiling: before?/);
      assert.match(await now.innerText(), /Next: Public hallway floor/);
      assert.equal(await page.locator('[data-hpd-smoke="worker-spot"]').count(), 0, "place list folded away");
      // 📍 Plan 9 Dec item 16: the Take photo buttons say which place the photo is for.
      assert.match(await page.locator('[data-hpd-smoke="worker-place-tag-photo-before"]').innerText(), /📍 Bathroom ceiling/);
      assert.match(await page.locator('[data-hpd-smoke="worker-place-tag-video-before"]').innerText(), /📍 Bathroom ceiling/);
      await page.locator('[data-hpd-smoke="worker-photo-file-before"]').setInputFiles({ name: "a.jpg", mimeType: "image/jpeg", buffer: Buffer.from("x") });
      await page.waitForFunction(() => /Public hallway floor: before?/.test(document.querySelector('[data-hpd-smoke="worker-spot-now"]')?.textContent || ""), null, { timeout: 10000 });
      assert.ok(!/Next:/.test(await now.innerText()), "last place: nothing next");
      assert.match(await page.locator('[data-hpd-smoke="worker-place-tag-photo-before"]').innerText(), /📍 Public hallway floor/, "button moves to the next place");
      await page.locator('[data-hpd-smoke="worker-spot-change"]').click();
      assert.deepEqual(await page.locator('[data-hpd-smoke="worker-spot"][data-from-hpd="1"]').evaluateAll((els) => els.map((e) => e.dataset.spot)).then((v) => v.slice(0, 2)), ["Bathroom", "Public hallway"]);
    }
  }
  // 🚪 11 Dec (owner: "10 doors and I can only see seven items", ER07755): a numbered list of 10 doors = 10 places, asked in order.
  {
    const pad = " MAKE ALL NECESSARY REPAIRS TO DOOR AND FRAME..ENSURE DOOR SELF CLOSE AND LATCH";
    const doors = ["HOPPER DOOR LOCATED AT :PUBLIC HALL", "STAIR A BULKHEAD DOOR", "STAIR B BULKHEAD DOOR", "5TH STY PUBLIC HALL STAIR B", "5TH STY HOPPER CHUTE", "1ST STY PUBLIC HALL STAIR B", "1ST STY LAUNDRY ROOM", "1ST STY REAR YARD DOOR", "1ST STY PUBLIC HALL VESTIBULE DOOR", "BUILDING ENTRANCE DOOR"];
    const full = doors.map((d, i) => `${i + 1}) AT ${d}${pad}`).join("\n");
    await page.goto(`${baseUrl}/worker/#j=${b64(JSON.stringify({ ...job, id: "EQ15293", work: ["Door closer · 10 doors"], full, where: "" }))}`, { waitUntil: "load" });
    await page.reload({ waitUntil: "load" });
    await page.locator('[data-hpd-smoke="worker-start"]').click({ timeout: 30000 }); // 📍 17 Dec: photos come after he starts
    await page.locator('[data-hpd-smoke="worker-side-before"]').waitFor({ timeout: 30000 });
    const now = page.locator('[data-hpd-smoke="worker-spot-now"]');
    assert.match(await now.innerText(), /#1 Hopper door: before?/);
    assert.match(await now.innerText(), /Next: #2 Stair a bulkhead door/);
    await page.locator('[data-hpd-smoke="worker-spot-change"]').click();
    const listed = await page.locator('[data-hpd-smoke="worker-spot"][data-from-hpd="1"]').evaluateAll((els) => els.map((e) => e.dataset.spot));
    assert.equal(listed.length, 10, "all 10 doors are places");
    assert.equal(listed[9], "#10 Building entrance door");
    // 🚫 11 Dec (owner: "mark the other items as refused access ... bulkhead has an alarm ... You need to have the reason ...
    // partial work completed"): a door he can't do gets a reason, the page stops asking for it, Job done goes as Partial work.
    await page.goto(`${baseUrl}/worker/#j=${b64(JSON.stringify({ ...job, id: "EQ15294", work: ["Door closer · 10 doors"], full, where: "" }))}&k=1a2.ABCDEFGHIJKLMNOPQRSTUV`, { waitUntil: "load" });
    await page.reload({ waitUntil: "load" });
    await page.locator('button[data-hpd-smoke="worker-next-go"]').click(); await page.locator('[data-hpd-smoke="worker-start"]').click(); // 📍 visit, then start the work
    await page.locator('[data-hpd-smoke="worker-room-row"][data-room="#1 Hopper door"]').waitFor({ timeout: 30000 });
    assert.match(await now.innerText(), /#1 Hopper door: before?/);
    const row = (r) => page.locator(`[data-hpd-smoke="worker-room-row"][data-room="${r}"]`);
    await row("#1 Hopper door").locator('[data-hpd-smoke="worker-room-skip"]').click();
    assert.deepEqual(await page.locator('[data-hpd-smoke="worker-skip-reason"]').evaluateAll((els) => els.map((e) => e.dataset.reason)), ["Next visit (another day)", "Refused access", "Alarm on the door", "Locked, no key"]);
    await page.locator('[data-hpd-smoke="worker-skip-reason"][data-reason="Alarm on the door"]').click();
    await page.waitForFunction(() => /#2 Stair a bulkhead door: before?/.test(document.querySelector('[data-hpd-smoke="worker-spot-now"]')?.textContent || ""), null, { timeout: 10000 });
    assert.equal(await row("#1 Hopper door").locator('[data-hpd-smoke="worker-room"]').getAttribute("data-skip"), "Alarm on the door");
    await page.waitForFunction(() => document.querySelector('[data-hpd-smoke="worker-msg"]')?.textContent?.includes("Your boss sees it"), null, { timeout: 10000 });
    assert.ok(chatLog.some((m) => m.text === "⛔ HPD job EQ15294 · Can't do #1 Hopper door: Alarm on the door."), "boss gets the door and the reason");
    // 📷 Plan 14 Dec: the Can't do door asks for one photo of it (proof for HPD), marked with that door.
    assert.match(await page.locator('[data-hpd-smoke="worker-msg"]').innerText(), /Now take 1 photo of it/);
    const proof = row("#1 Hopper door").locator('[data-hpd-smoke="worker-skip-proof"]');
    assert.match(await proof.innerText(), /Take 1 photo of it \(proof for HPD\)/);
    assert.equal(await row("#2 Stair a bulkhead door").locator('[data-hpd-smoke="worker-skip-proof"]').count(), 0, "only the Can't do door asks for proof");
    await proof.dispatchEvent("click");
    await row("#1 Hopper door").locator('[data-hpd-smoke="worker-skip-proof-file"]').setInputFiles({ name: "alarm.jpg", mimeType: "image/jpeg", buffer: Buffer.from("x") });
    await page.waitForFunction(() => /BEFORE \(#1 Hopper door\) added/.test(document.querySelector('[data-hpd-smoke="worker-msg"]')?.textContent || ""), null, { timeout: 10000 });
    // Own words, then Undo puts the door back on the list.
    await row("#2 Stair a bulkhead door").locator('[data-hpd-smoke="worker-room-skip"]').click();
    await page.locator('[data-hpd-smoke="worker-skip-other"]').fill("Tenant dog in the hall");
    await page.locator('[data-hpd-smoke="worker-skip-send"]').click();
    await page.waitForFunction(() => document.querySelector('[data-hpd-smoke="worker-room-row"][data-room="#2 Stair a bulkhead door"] [data-skip]')?.getAttribute("data-skip") === "Tenant dog in the hall", null, { timeout: 10000 });
    await row("#2 Stair a bulkhead door").locator('[data-hpd-smoke="worker-room-unskip"]').click();
    await row("#2 Stair a bulkhead door").locator('[data-hpd-smoke="worker-room-skip"]').waitFor({ timeout: 5000 });
    const doneBtn = page.locator('[data-hpd-smoke="worker-done"]');
    assert.match(await doneBtn.innerText(), /Job done · Partial work \(1 not done\)/);
    await doneBtn.click();
    await page.locator('[data-hpd-smoke="worker-closed"]').waitFor({ timeout: 10000 });
    assert.match(await page.locator('[data-hpd-smoke="worker-closed"]').innerText(), /Partial work/);
    const last = chatLog[chatLog.length - 1];
    assert.ok(last.text.startsWith("🔁 HPD job EQ15294 · Partial work") && last.text.includes("Not done: #1 Hopper door (Alarm on the door).") && !last.done, last.text);
  }
  assert.deepEqual(errors, []);
  console.log("PASS worker view: job, navigate, call, BEFORE / AFTER photos and videos (labeled; straight to the job card with the pass, WhatsApp without), done; nothing about bids or money; job stays in the link; 10 numbered doors = 10 places; Can't do a door with the reason, Job done = Partial work");
} finally { await browser.close(); }
