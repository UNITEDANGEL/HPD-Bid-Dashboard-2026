// 👷 Send a job to a worker (idea list): the job card's button opens the share sheet (faked) with the job number, the
// address, the work, the photos HPD still needs, the super saved for the building and the map link; no tenant name or
// phone unless "add the tenant's name and phone" is ticked. Nothing is sent by the app.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";
import { loadLib } from "./daily-report.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const { buildingKey } = await loadLib("building-history");
const JOB = "EQ15239";
const job = (await (await fetch(`${baseUrl}/data/COA_Fetcher_2026.json`)).json()).find((j) => j.OMO === JOB);
// 21 Dec: just after midnight New York, "clocked in 90 min ago" was yesterday and the 🕘 Worker today line was empty
// (the 12:51 AM deploy failed). Then the test and the page both run 3 hours later.
const nyHour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" }).format(new Date()));
const SHIFT = nyHour < 3 ? 3 * 3600000 : 0;
const now = () => Date.now() + SHIFT;
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await routePrivate(c);
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }));
  await c.addInitScript((k) => {
    navigator.share = (d) => { window.__shared = d; return Promise.resolve(); };
    navigator.canShare = () => true;
    localStorage.setItem("hpd-building-contacts", JSON.stringify({ [k]: { name: "Super Jose", phone: "2125550147", note: "basement door", savedAt: "2026-11-08T12:00:00Z" } }));
  }, buildingKey(job.BuildingAddress));
  // 👷 25 Nov: the worker link carries the job's upload pass; what the worker sent comes onto the card by itself (faked Drive).
  const PASS = "1a2.ABCDEFGHIJKLMNOPQRSTUV";
  const pulled = { done: [] };
  const itb = { open: false };
  await c.route(/\/api\/private\/itb\//, (r) => (itb.open ? r.fallback() : r.fulfill({ status: 503, body: "" })));
  const jpg0 = Buffer.from("/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=", "base64");
  // 💬 26 Nov: the chat with the worker on the job card.
  const chatLog = [{ at: "2026-11-26T14:00:00.000Z", from: "worker", text: "Need the super's key" }];
  await c.route(/\/api\/drive\/worker-chat-boss$/, async (r) => {
    const b = JSON.parse(r.request().postData() || "{}");
    if (b.text) chatLog.push({ at: new Date(now()).toISOString(), from: "boss", text: b.text });
    return r.fulfill({ json: { messages: chatLog } });
  });
  const retakes = [];
  const oks = [];
  const hoursAsked = [];
  await c.route(/\/api\/drive\/worker-hours$/, async (r) => {
    hoursAsked.push(JSON.parse(r.request().postData() || "{}"));
    const at = (h, m) => { const d = new Date(now()); d.setHours(h, m, 0, 0); return d.toISOString(); };
    return r.fulfill({ json: { jobs: [{ job: JOB, clocks: [{ at: at(8, 0), kind: "in", dist: 30 }, { at: at(11, 45), kind: "out", dist: 20 }] }, { job: "ER09354", clocks: [{ at: at(12, 30), kind: "in", dist: 900 }, { at: at(14, 0), kind: "out" }] }] } });
  });
  // ⏱ Time at the building (plan 9 Dec): today's visit carries the minutes his phone was near the building.
  await c.route(/\/api\/drive\/worker-spots$/, (r) => r.fulfill({ json: { spots: [{ job: JOB, lat: Number(job.Latitude), lng: Number(job.Longitude), at: new Date(now() - 2 * 60000).toISOString() }], visits: [{ job: JOB, in: new Date(now() - 90 * 60000).toISOString(), out: "", near: 62 }] } }));
  await c.route(/\/api\/drive\/worker-ok$/, async (r) => { const b = JSON.parse(r.request().postData() || "{}"); oks.push(b); return r.fulfill({ json: { ok: b.ok } }); });
  await c.route(/\/api\/drive\/worker-retake$/, async (r) => { const b = JSON.parse(r.request().postData() || "{}"); retakes.push(b); chatLog.push({ at: new Date(now()).toISOString(), from: "boss", text: `🔁 Please take this again: BEFORE photo · Kitchen. ${b.note}`, retake: { side: "before", where: "Kitchen", video: false } }); return r.fulfill({ json: { messages: chatLog } }); });
  await c.route(/\/api\/drive\/worker-(ticket|list|file|done)/, async (r) => {
    const a = r.request().url().split("/").pop();
    const b = JSON.parse(r.request().postData() || "{}");
    if (a === "worker-ticket") return r.fulfill({ json: { pass: PASS } });
    if (a === "worker-list") return r.fulfill({ json: { files: [{ id: "f0000000001", name: `${JOB} BEFORE photo 1.jpg`, mimeType: "image/jpeg", side: "before", done: pulled.done.includes("f0000000001"), ok: Boolean(oks.findLast((o) => o.fileId === "f0000000001")?.ok), taken: "2026-11-20T15:00:00Z", where: "Kitchen" }, { id: "f0000000002", name: `${JOB} AFTER photo 1.jpg`, mimeType: "image/jpeg", side: "after", done: pulled.done.includes("f0000000002"), ok: Boolean(oks.findLast((o) => o.fileId === "f0000000002")?.ok), taken: "2026-11-22T16:00:00Z" }], folder: "fold00000001" } });
    if (a === "worker-file") return r.fulfill({ body: jpg0, contentType: "image/jpeg" });
    pulled.done.push(...b.fileIds); return r.fulfill({ json: { ok: true } });
  });
  if (SHIFT) await c.clock.install({ time: new Date(now()) });
  const page = await c.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?omo=${JOB}&view=all`, { waitUntil: "load", timeout: 180000 });
  await page.locator("#fc-job-card").waitFor({ timeout: 60000 });
  await page.waitForFunction(() => /From your worker: 1 before \+ 1 after added to job/.test(document.querySelector('[data-hpd-smoke="jc-crew-in-pulled"]')?.textContent || ""), null, { timeout: 30000 });
  assert.match(await page.locator('[data-hpd-smoke="jc-crew-in-pulled"]').innerText(), /ready for the affidavit package/);
  assert.deepEqual(pulled.done, ["f0000000001", "f0000000002"], "marked as on the card in Drive (not pulled twice)");
  // 📸 3 Dec (app request 20261203173557): the worker's photos show on the card straight from Drive; tap = full size + Save.
  assert.equal(await page.locator('[data-hpd-smoke="jc-crew-box"]').isVisible(), false, "👷 Crew box starts folded");
  await page.locator('[data-hpd-smoke="jc-crew-toggle"]').click(); // 👷 6 Dec: the worker's photos sit in the Crew box
  const strip = page.locator('[data-hpd-smoke="jc-worker-photos"]');
  await strip.waitFor({ timeout: 20000 });
  assert.equal(await strip.getAttribute("data-count"), "2");
  await page.waitForFunction(() => document.querySelectorAll('[data-hpd-smoke="jc-worker-photo"] img').length === 2, null, { timeout: 20000 });
  assert.match(await strip.innerText(), /AFTER/);
  assert.match(await strip.innerText(), /BEFORE · Kitchen/);
  await page.locator('[data-hpd-smoke="jc-worker-photo"][data-file="f0000000001"]').click();
  await page.locator('[data-hpd-smoke="jc-worker-view-img"]').waitFor({ timeout: 10000 });
  assert.equal(await page.locator('[data-hpd-smoke="jc-worker-save"]').getAttribute("download"), `${JOB} BEFORE photo 1.jpg`);
  assert.match(await page.locator('[data-hpd-smoke="jc-worker-save"]').getAttribute("href") || "", /^blob:/);
  assert.match(await page.locator('[data-hpd-smoke="jc-worker-open-drive"]').getAttribute("href") || "", /drive\.google\.com\/file\/d\/f0000000001\/view/);
  await page.locator('[data-hpd-smoke="jc-worker-view-close"]').click();
  assert.equal(await page.locator('[data-hpd-smoke="jc-worker-view"]').count(), 0);
  // Stamped (owner, 25 Nov: "omo number, address and location printed on the photo and video as well as before and after; the
  // date in the file name"): saved as stamped evidence, dated the day the worker took it, the date in the file name.
  const rows = await page.evaluate((id) => new Promise((res) => { const q = indexedDB.open("hpd-field-photos-v1"); q.onsuccess = () => { const t = q.result.transaction("photos").objectStore("photos").getAll(); t.onsuccess = () => res(t.result.filter((x) => x.jobId === id).map((x) => [x.kind, x.stamped, x.capturedAt, x.name]).sort()); }; }), JOB);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((r) => [r[0], r[1], r[2]]), [["after", true, "2026-11-22T16:00:00.000Z"], ["before", true, "2026-11-20T15:00:00.000Z"]]);
  assert.match(rows[1][3], /^EQ15239_KITCHEN.+_BEFORE-WORK-EVIDENCE_PHOTO_20261120\.jpg$/); // 📍 the spot the worker tapped
  assert.match(rows[0][3], /^EQ15239_.+_AFTER-WORK-EVIDENCE_PHOTO_20261122\.jpg$/);
  await page.locator('[data-hpd-smoke="jc-chat-new"]').waitFor({ timeout: 20000 });
  assert.match(await page.locator('[data-hpd-smoke="jc-chat-new"]').innerText(), /1 new from your worker: “Need the super's key”/);
  assert.equal(await page.locator('[data-hpd-smoke="jc-crew-whatsapp"]').count(), 0, "chat instead of the WhatsApp button");
  await page.locator('[data-hpd-smoke="jc-chat-new"]').click();
  await page.locator('[data-hpd-smoke="jc-chat-new"]').waitFor({ state: "detached", timeout: 5000 });
  assert.equal(await page.locator('[data-hpd-smoke="jc-crew-box"]').isVisible(), true, "Open the chat opens the 👷 Crew box");
  // 🕘 30 Nov: the worker clocked in (with the place): a line on the card with the time and hours, a 📍 link in the chat.
  chatLog.push({ at: new Date(now() - 90 * 60000).toISOString(), from: "worker", text: "🟢 Clocked in at 9:02 AM · at the building (40 m away)", clock: { kind: "in", lat: 40.6501, lng: -73.9496, dist: 40 } });
  await page.locator('[data-hpd-smoke="jc-chat-input"]').fill("Jose has it, basement door");
  await page.locator('[data-hpd-smoke="jc-chat-send"]').click();
  await page.locator('[data-hpd-smoke="jc-chat-msg"][data-from="boss"]').waitFor({ timeout: 10000 });
  await page.locator('[data-hpd-smoke="jc-worker-clock"]').waitFor({ timeout: 10000 });
  assert.match(await page.locator('[data-hpd-smoke="jc-worker-clock"]').innerText(), /🕘 Worker today: in \d{1,2}:\d\d [AP]M · still on site · 1 h (29|30|31) m$/);
  assert.match(await page.locator('[data-hpd-smoke="jc-worker-atbuilding"]').innerText(), /^📍 Phone at the building 1 h 02 m of 1 h (29|30|31) m clocked \((68|69|70)%\) · ⚠️ less than he clocked: ask him$/, "⏱ time at the building next to the clocked hours");
  // 👷 3 Dec (app request 20261203185423): the worker's steps as one bar on your card (clocked in, before, started, after).
  assert.deepEqual(await page.locator('[data-hpd-smoke="jc-worker-steps"] li.is-ok').evaluateAll((els) => els.map((e) => e.dataset.step)), ["clock", "before", "start", "after"]);
  assert.equal(await page.locator('[data-hpd-smoke="jc-worker-steps"]').getAttribute("data-now"), "done");
  assert.equal(await page.locator('[data-hpd-smoke="jc-chat-place"]').getAttribute("href"), "https://www.google.com/maps/search/?api=1&query=40.6501,-73.9496");
  assert.deepEqual(chatLog.map((m) => m.from), ["worker", "worker", "boss"]);
  // 26 Nov (owner: "it didn't save to the job card ... I should be able to see it from anywhere"): the status sits on the card;
  // opening it again doesn't bring them in twice; another phone (nothing saved there yet) brings them in even though Drive
  // already says "on the card".
  const idbRows = (id) => page.evaluate((jid) => new Promise((res) => { const q = indexedDB.open("hpd-field-photos-v1"); q.onsuccess = () => { const t = q.result.transaction("photos").objectStore("photos").getAll(); t.onsuccess = () => res(t.result.filter((x) => x.jobId === jid).length); }; }), id);
  assert.match(await page.locator('[data-hpd-smoke="jc-worker-status"]').innerText(), /From your worker: 1 before \+ 1 after|All 2 from your worker are on this job card/); // the next regular check changes the words
  // 📂 The worker's files are saved in Google Drive by themselves; one tap opens that job's folder.
  assert.equal(await page.locator('[data-hpd-smoke="jc-worker-drive"]').getAttribute("href"), "https://drive.google.com/drive/folders/fold00000001");
  assert.match(await page.locator('[data-hpd-smoke="jc-worker-drive"]').innerText(), /saved in your Google Drive by themselves/);
  // Only the worker's files on the card: no "only on this phone" warning (they are in Drive already).
  const bk = page.locator('[data-hpd-smoke="jc-backup"]');
  if (await bk.count()) assert.doesNotMatch(await bk.innerText(), /These photos are only on this phone/);
  await page.goto(`${baseUrl}/map/?omo=${JOB}&view=all`, { waitUntil: "load", timeout: 180000 });
  await page.locator("#fc-job-card").waitFor({ timeout: 60000 });
  await page.waitForFunction(() => /All 2 from your worker are on this job card/.test(document.querySelector('[data-hpd-smoke="jc-worker-status"]')?.textContent || ""), null, { timeout: 30000 });
  assert.equal(await idbRows(JOB), 2, "opened again: not brought in twice");
  await page.evaluate((jid) => new Promise((res) => { localStorage.removeItem(`hpd-worker-got-${jid}`); const q = indexedDB.open("hpd-field-photos-v1"); q.onsuccess = () => { const st = q.result.transaction("photos", "readwrite").objectStore("photos"); const g = st.getAll(); g.onsuccess = () => { for (const x of g.result.filter((y) => y.jobId === jid)) st.delete(x.id); st.transaction.oncomplete = () => res(); }; }; }), JOB);
  await page.goto(`${baseUrl}/map/?omo=${JOB}&view=all`, { waitUntil: "load", timeout: 180000 });
  await page.locator("#fc-job-card").waitFor({ timeout: 60000 });
  await page.waitForFunction(() => /From your worker: 1 before \+ 1 after/.test(document.querySelector('[data-hpd-smoke="jc-worker-status"]')?.textContent || ""), null, { timeout: 30000 });
  assert.equal(await idbRows(JOB), 2, "another phone: brought in there too");
  // (HPD's PDF is held back until the pages step below, so these first shares are the plain message to check word by word.)
  const tenantPhone = ((await page.locator('[data-hpd-smoke="jc-contact-call"]').getAttribute("href").catch(() => "")) || "").replace(/^tel:/, "").replace(/\D/g, "").slice(-10);
  // 👷 6 Dec plan: crew tools sit in one folded 👷 Crew box: closed at first, the summary says chat / on site / finished.
  // 👷 8 Dec plan: the worker is clocked in on this job today, so the 👷 Crew box opens by itself; ▴ still folds it.
  await page.waitForFunction(() => document.querySelector('[data-hpd-smoke="jc-crew-box"]')?.hidden === false, null, { timeout: 15000 });
  assert.match(await page.locator('[data-hpd-smoke="jc-crew-toggle-sum"]').innerText(), /💬 \d+( new)? · 🕘 on site/);
  await page.locator('[data-hpd-smoke="jc-crew-toggle"]').click();
  assert.equal(await page.locator('[data-hpd-smoke="jc-crew-box"]').isVisible(), false, "▴ folds the crew box");
  await page.locator('[data-hpd-smoke="jc-crew-toggle"]').click();
  await page.locator('[data-hpd-smoke="jc-crew-send"]').waitFor({ state: "visible", timeout: 5000 });
  await page.locator('[data-hpd-smoke="jc-crew-send"]').click();
  await page.waitForFunction(() => window.__shared, null, { timeout: 5000 });
  const t1 = await page.evaluate(() => window.__shared.text);
  // 30 Nov (owner: "one link for one job"): ONE tap (the pass came when the card opened), ONE link, no map link and no
  // PDF next to it (the job link has Navigate, the work, HPD's description, clock in and the photos).
  assert.match(t1, new RegExp(`^HPD job ${JOB}\\n👷 Open your job \\(navigate, the work, clock in, photos\\): https?://\\S+/worker/#o=\\S+\\n📍 1207 1 AVENUE`));
  assert.equal((t1.match(/https?:\/\//g) || []).length, 1, "one link only");
  assert.equal(await page.evaluate(() => (window.__shared.files || []).length), 0, "no separate PDF");
  assert.match(await page.locator('[data-hpd-smoke="jc-crew-send"]').innerText(), /one link|Sent to your worker/);
  assert.ok(t1.includes(`&k=${PASS}`), "the link carries the job's upload pass");
  assert.match(t1, /\nThe work:\n• /);
  // 👷 Finish-by date (plan, 21 Nov): HPD's completion date in plain words with the days left / late.
  assert.match(t1, /\n⏰ HPD expects it done by (Sun|Mon|Tue|Wed|Thu|Fri|Sat), [A-Z][a-z]{2} \d{1,2}(, \d{4})? \((\d+ days? (left|late)|due today)\)\n/);
  // The worker's Before / After photos came in by themselves (above), so only the videos are still needed.
  assert.match(t1, /📸 Photos HPD needs: before video, after video\./);
  assert.match(t1, /🏢 Building: Super Jose \(212\) 555-0147 \(basement door\)/);
  assert.ok(!/Map: https:/.test(t1), "no map link to tap by mistake");
  // 20 Nov: the tenant's name and phone go in by default; HPD's full description and where the work is too.
  if (tenantPhone) assert.ok(t1.replace(/\D/g, "").includes(tenantPhone), "tenant phone by default");
  assert.match(t1, /🔔 Tenant: /);
  assert.match(t1, /\nHPD's full description:\n\S/);
  if (/PUBLIC HAL|APT|APARTMENT|KITCHEN|BATHROOM|STAIR|ENTRANCE/i.test(job.JobDescription || "")) assert.match(t1, /\n🚪 Where: (Inside the apartment|Public part of the building)/);
  // 20 Nov (owner: "the link is too long ... make it a smaller nicer link"): only the job number (+ apartment, tenant,
  // super) is in the link; opening it shows the job with the address and HPD's full description.
  const href = /https?:\/\/\S+\/worker\/#o=\S+/.exec(t1)[0];
  assert.ok(href.length < 200, `worker link is short (${href.length}): ${href}`);
  assert.ok(href.includes(`#o=${JOB}`), "job number in the link");
  const wp = await page.context().newPage();
  await wp.goto(href.replace(/^https?:\/\/[^/]+/, baseUrl), { waitUntil: "load" });
  await wp.locator('[data-hpd-smoke="worker-job"]').waitFor({ timeout: 30000 });
  await wp.waitForFunction(() => (document.querySelector('[data-hpd-smoke="worker-full"]')?.textContent || "").length > 30, null, { timeout: 30000 });
  // 2 Dec: at the door the worker is asked "did you get in?"; Start shows BEFORE, I finished shows AFTER.
  if (await wp.locator('[data-hpd-smoke="worker-next"][data-next="visit"]').count()) await wp.locator('button[data-hpd-smoke="worker-next-go"]').click(); // 📍 17 Dec: start the visit first
  await wp.locator('[data-hpd-smoke="worker-gate"]').waitFor({ timeout: 10000 });
  await wp.locator('[data-hpd-smoke="worker-start"]').click();
  await wp.locator('[data-hpd-smoke="worker-finish"]').click();
  { const body = await wp.locator("body").innerText(); assert.ok(/BEFORE the work/.test(body) && /AFTER the work/.test(body), "before and after parts for the worker"); }
  assert.doesNotMatch(await wp.locator('[data-hpd-smoke="worker-address"]').innerText(), /Loading|not found/);
  assert.match(await wp.locator('[data-hpd-smoke="worker-finish-by"]').innerText(), /⏰ HPD expects it done by \w{3}, \w{3} \d{1,2}.*\((\d+ days? (left|late)|due today)\)/);
  await wp.close();
  assert.match(await page.locator('[data-hpd-smoke="jc-crew-msg"]').innerText(), /Sent to your worker/);
  // 📄 HPD's pages for the worker (21 Nov): drawn from the invitation PDF (signed in), then shared as pictures.
  if (job.ITBFile) {
    itb.open = true;
    await page.locator('[data-hpd-smoke="jc-crew-pages"]').click();
    // 1 Dec (owner: "all the links at the same time ... the work description and everything"; "one link"): once HPD's pages
    // are drawn, their own button goes away and 👷 Send to a worker shares the one link AND the pages in one message.
    const ready = await page.waitForFunction(() => !document.querySelector('[data-hpd-smoke="jc-crew-pages"]') ? "drawn" : /Couldn't open/.test(document.querySelector('[data-hpd-smoke="jc-crew-msg"]')?.textContent || "") ? "none" : "", null, { timeout: 60000 }).then((h) => h.jsonValue());
    if (ready === "none") console.log("HPD pages: PDF not readable here (no key)");
    if (ready !== "none") {
      await page.evaluate(() => { window.__shared = null; });
      await page.locator('[data-hpd-smoke="jc-crew-send"]').click();
      await page.waitForFunction(() => window.__shared, null, { timeout: 5000 });
      const one = await page.evaluate(() => ({ names: (window.__shared.files || []).map((f) => f.name), text: window.__shared.text || "" }));
      assert.ok(one.names.length >= 1, "HPD's pages go with the link");
      assert.ok(one.names.every((n) => /^EQ15239-HPD-page-\d\.jpg$/.test(n)), one.names.join(","));
      assert.match(one.text, /^HPD job EQ15239\n👷 Open your job \(navigate, the work, clock in, photos\): https?:\/\/\S+\/worker\/#o=EQ15239&k=/);
      assert.equal((one.text.match(/https?:\/\//g) || []).length, 1, "one link only");
      assert.doesNotMatch(one.text, /🧭 Navigate: /);
      assert.match(one.text, /They go straight to the boss's job card, labeled\. No WhatsApp needed\./);
      assert.match(await page.locator('[data-hpd-smoke="jc-crew-msg"]').innerText(), /in one message: .*HPD's \d description page/);
      console.log(`One share: the link + ${one.names.join(", ")}`);
    }
  }
  // 📇 8 Dec (owner: "auto send tenant contact to worker for every job card its available do not auto text tenant"): no
  // tick box any more: the tenant's name and phone always go with the job when HPD gave them.
  assert.equal(await page.locator('input[data-hpd-smoke="jc-crew-tenant"]').count(), 0, "no tick box");
  assert.match(await page.locator('[data-hpd-smoke="jc-crew-tenant"]').innerText(), tenantPhone ? /tenant's name and phone go with the job: your worker texts and calls them \(the app never texts the tenant by itself\)/ : /no tenant phone/);
  // 👷 8 Dec ("let the worker do every move worker does, i need to be notified on real job card very clearly"): the
  // Worker live strip at the top of the card: sent → his clock in shows big with 🔔 NEW until 👀 Seen.
  const live = page.locator('[data-hpd-smoke="jc-worker-live"]');
  await live.waitFor({ timeout: 5000 });
  assert.match(await page.locator('[data-hpd-smoke="jc-worker-live-now"]').innerText(), /WORKER · Sent: waiting for his first move/);
  assert.match(await page.locator('[data-hpd-smoke="jc-worker-live-top"]').innerText(), /You sent him the job just now/);
  assert.match(await page.locator('[data-hpd-smoke="jc-worker-live-list"]').innerText(), /Need the super's key/, "his earlier message is in the list");
  chatLog.push({ at: new Date(now() + 1000).toISOString(), from: "worker", text: "🚗 On my way · about 20 min", onway: true });
  chatLog.push({ at: new Date(now() + 2000).toISOString(), from: "worker", text: "", clock: { kind: "in", dist: 12 } });
  await page.locator('[data-hpd-smoke="jc-chat-input"]').fill("Good, thanks");
  await page.locator('[data-hpd-smoke="jc-chat-send"]').click();
  await page.waitForFunction(() => /On site now/.test(document.querySelector('[data-hpd-smoke="jc-worker-live-now"]')?.textContent || ""), null, { timeout: 10000 });
  assert.equal(await live.getAttribute("data-new"), "1");
  assert.match(await page.locator('[data-hpd-smoke="jc-worker-live-top"]').innerText(), /Clocked in at the building/);
  assert.match(await page.locator('[data-hpd-smoke="jc-worker-live-list"]').innerText(), /On my way, about 20 min[\s\S]*You sent him the job/);
  assert.ok(await live.evaluate((el) => el.getBoundingClientRect().top < document.querySelector('[data-hpd-smoke="jc-crew-toggle"]').getBoundingClientRect().top), "above the crew box, near the top of the card");
  if (process.env.SHOTS) await live.screenshot({ path: `${process.env.SHOTS}/worker-live.png` });
  await page.locator('[data-hpd-smoke="jc-worker-live-seen"]').click();
  assert.equal(await live.getAttribute("data-new"), "0", "👀 Seen clears the NEW");
  assert.equal(await page.locator('[data-hpd-smoke="jc-worker-live-new"]').count(), 0);
  // 📍 11 Dec (owner: "I should know where he's standing in the building ... and the location"): his phone's newest spot
  // against the building in the live box, and 💬 Write to him opens the chat with the cursor in it.
  await page.waitForFunction(() => /At the building · \d+ min ago/.test(document.querySelector('[data-hpd-smoke="jc-worker-live-where"]')?.textContent || ""), null, { timeout: 70000 });
  assert.equal(await page.locator('[data-hpd-smoke="jc-worker-live-where"]').getAttribute("data-tone"), "on");
  assert.ok((await page.locator('[data-hpd-smoke="jc-worker-live-where"]').evaluate((el) => parseFloat(getComputedStyle(el).fontSize))) >= 16, "large text");
  const talk = page.locator('[data-hpd-smoke="jc-worker-live-talk"]');
  assert.ok((await talk.boundingBox()).height >= 44, "big enough to tap");
  await page.locator('[data-hpd-smoke="jc-crew-toggle"]').evaluate((el) => { if (el.getAttribute("aria-expanded") === "true") el.click(); });
  await talk.click();
  await page.locator('[data-hpd-smoke="jc-chat-input"]').waitFor({ state: "visible", timeout: 5000 });
  await page.waitForFunction(() => document.activeElement?.getAttribute("data-hpd-smoke") === "jc-chat-input", null, { timeout: 5000 });
  // 📥 The worker's photos back into the job card: named Before / After by the worker's page, sorted by their name
  // (even from the After button), saved on the job (backed up to Drive by itself).
  const jpg = await page.evaluate(() => { const c = document.createElement("canvas"); c.width = 320; c.height = 240; const g = c.getContext("2d"); for (let i = 0; i < 40; i++) { g.fillStyle = `hsl(${i * 9},70%,${40 + (i % 5) * 8}%)`; g.fillRect((i * 37) % 320, (i * 23) % 240, 60, 40); } return c.toDataURL("image/jpeg", 0.9).split(",")[1]; });
  const buf = Buffer.from(jpg, "base64");
  const chooser = page.waitForEvent("filechooser");
  await page.locator('[data-hpd-smoke="jc-crew-in-after"]').click();
  await (await chooser).setFiles([{ name: `${JOB}-Before-photos-1.jpg`, mimeType: "image/jpeg", buffer: buf }, { name: `${JOB}-After-photos-1.jpg`, mimeType: "image/jpeg", buffer: buf }, { name: "IMG_0001.jpg", mimeType: "image/jpeg", buffer: buf }]);
  await page.waitForFunction(() => /Saved on job/.test(document.querySelector('[data-hpd-smoke="jc-crew-msg"]')?.textContent || ""), null, { timeout: 20000 });
  assert.match(await page.locator('[data-hpd-smoke="jc-crew-msg"]').innerText(), /1 before \+ 2 after\. They go to your Drive \(HPD Photo Backup \/ EQ15239\)/);
  // 🗑 / 🔁 28 Nov (owner: "delete any photo that the worker sent and ask him to retake it"): in 👁 See, the worker's photo
  // says it came from the worker; 🗑 → a note → "Delete and ask to retake" removes it here and sends the request.
  await page.locator('[data-hpd-smoke="jc-media-see-before"]').click();
  await page.locator('[data-hpd-smoke="fc-media-viewer"]').waitFor({ timeout: 10000 });
  const fromW = page.locator('[data-hpd-smoke="fc-media-item"]').filter({ has: page.locator('[data-hpd-smoke="fc-media-from-worker"]') });
  await fromW.first().waitFor({ timeout: 10000 });
  assert.match(await fromW.first().innerText(), /From your worker · Kitchen/);
  // 👍 30 Nov: mark the worker's photo good (the worker's page shows "Boss OK").
  await fromW.first().locator('[data-hpd-smoke="fc-media-ok"]').click();
  await page.waitForFunction(() => /sees “Boss OK”/.test(document.querySelector('[data-hpd-smoke="fc-media-said"]')?.textContent || ""), null, { timeout: 10000 });
  assert.deepEqual(oks, [{ jobId: JOB, fileId: "f0000000001", ok: true }]);
  assert.match(await fromW.first().locator('[data-hpd-smoke="fc-media-ok"]').innerText(), /Good · told your worker/);
  // 📄 30 Nov idea 1: the 👍 is kept for the AFFIDAVIT package; "only my 👍 photos" is a per-job choice.
  assert.deepEqual(await page.evaluate((j) => JSON.parse(localStorage.getItem(`hpd-good-${j}`) || "[]"), JOB), ["2026-11-20T15:00:00.000Z"]);
  await page.locator('[data-hpd-smoke="fc-media-only-good"]').waitFor({ timeout: 5000 });
  assert.match(await page.locator('[data-hpd-smoke="fc-media-only-good"]').innerText(), /only my 👍 photos \(1 picked\)/);
  await page.locator('[data-hpd-smoke="fc-media-only-good"] input').check();
  assert.equal(await page.evaluate((j) => localStorage.getItem(`hpd-only-good-${j}`), JOB), "1");
  assert.match(await page.locator('[data-hpd-smoke="fc-media-said"]').innerText(), /only your 👍 photos/);
  await page.locator('[data-hpd-smoke="fc-media-only-good"] input').uncheck();
  assert.equal(await page.evaluate((j) => localStorage.getItem(`hpd-only-good-${j}`), JOB), null);
  const beforeN = await page.locator('[data-hpd-smoke="fc-media-item"]').count();
  await fromW.first().locator('[data-hpd-smoke="fc-media-delete"]').click();
  await page.locator('[data-hpd-smoke="fc-media-delete-no"]').click();
  assert.equal(await page.locator('[data-hpd-smoke="fc-media-item"]').count(), beforeN, "Keep it: nothing deleted");
  await fromW.first().locator('[data-hpd-smoke="fc-media-delete"]').click();
  // 🔁 9 Dec (plan item 13): one-tap reasons fill the note (tap again takes it off), then typing still adds more.
  const reason = (r) => page.locator(`[data-hpd-smoke="retake-reason"][data-reason="${r}"]`).first();
  await reason("Too dark").click();
  await reason("Blurry").click();
  assert.equal(await page.locator('[data-hpd-smoke="fc-media-retake-note"]').inputValue(), "Too dark, Blurry");
  assert.equal(await reason("Blurry").getAttribute("aria-pressed"), "true");
  await reason("Blurry").click();
  assert.equal(await page.locator('[data-hpd-smoke="fc-media-retake-note"]').inputValue(), "Too dark");
  await page.locator('[data-hpd-smoke="fc-media-retake-note"]').fill("Too dark, lights on");
  await page.locator('[data-hpd-smoke="fc-media-retake-yes"]').click();
  await page.waitForFunction(() => /Your worker sees the retake request/.test(document.querySelector('[data-hpd-smoke="fc-media-said"]')?.textContent || ""), null, { timeout: 10000 });
  assert.deepEqual(retakes, [{ jobId: JOB, fileId: "f0000000001", note: "Too dark, lights on" }]);
  await page.waitForFunction((n) => document.querySelectorAll('[data-hpd-smoke="fc-media-item"]').length === n - 1, beforeN, { timeout: 10000 });
  await page.locator('[data-hpd-smoke="fc-media-viewer-close"]').click();
  // 👍 9 Dec (plan): one 👍 All good under the worker's photos OKs every one not OK'd yet (same Boss OK + affidavit 👍 list).
  const okAll = page.locator('[data-hpd-smoke="jc-worker-ok-all"]');
  await okAll.waitFor({ timeout: 10000 });
  assert.equal(await okAll.getAttribute("data-left"), "1");
  assert.match(await okAll.innerText(), /👍 All good \(all 1\)/);
  await okAll.click();
  await page.waitForFunction(() => /All 1 good · your worker sees “Boss OK”/.test(document.querySelector('[data-hpd-smoke="jc-worker-ok-said"]')?.textContent || ""), null, { timeout: 10000 });
  assert.deepEqual(oks.slice(1), [{ jobId: JOB, fileId: "f0000000002", ok: true }]);
  assert.equal(await okAll.count(), 0, "button goes once all are OK");
  assert.match(await page.locator('[data-hpd-smoke="jc-worker-photo"][data-file="f0000000002"]').innerText(), /^👍 AFTER/);
  assert.ok((await page.evaluate((j) => JSON.parse(localStorage.getItem(`hpd-good-${j}`) || "[]"), JOB)).includes("2026-11-22T16:00:00.000Z"));
  // 🔁 9 Dec (plan item 11): 🔁 Retake under a photo in the grid asks the worker to take it again, without the full-size view.
  await page.locator('[data-hpd-smoke="jc-worker-retake"][data-file="f0000000002"]').click();
  const rAsk = page.locator('[data-hpd-smoke="jc-worker-retake-ask"]');
  await rAsk.waitFor({ timeout: 10000 });
  assert.match(await rAsk.innerText(), /Ask your worker to retake: AFTER/);
  await page.locator('[data-hpd-smoke="jc-worker-retake-no"]').click();
  assert.equal(await rAsk.count(), 0, "Keep it closes the box, nothing sent");
  assert.equal(retakes.length, 1);
  // 🗂 30 Nov: one link with all the worker's jobs (each with its own pass).
  await page.locator('[data-hpd-smoke="jc-worker-basket-fold"] summary').click();
  await page.locator('[data-hpd-smoke="jc-basket-add"]').click();
  assert.match(await page.locator('[data-hpd-smoke="jc-basket-list"]').innerText(), new RegExp(`In the list: ${JOB}`));
  await page.evaluate(() => { window.__shared = null; });
  await page.locator('[data-hpd-smoke="jc-basket-send"]').click();
  await page.waitForFunction(() => window.__shared, null, { timeout: 10000 });
  const listText = await page.evaluate(() => window.__shared.text);
  assert.match(listText, new RegExp(`Your HPD jobs \\(1\\): ${JOB}`));
  assert.ok(listText.includes(`/worker/#w=${JOB}.${PASS}`), listText);
  await page.locator('[data-hpd-smoke="jc-basket-clear"]').click();
  await page.locator('[data-hpd-smoke="jc-basket-add"]').waitFor({ state: "attached" });
  // 🧾 30 Nov idea 5 (the Kitchen photo went back for a retake above, so 1 file is left): the worker taps Job done: one report on the card (rooms, photos, hours, Drive folder).
  chatLog.push({ at: new Date(now()).toISOString(), from: "worker", text: `HPD job ${JOB} is done. Before: 1, after: 1 (on the job card).`, done: true });
  await page.locator('[data-hpd-smoke="jc-chat-input"]').fill("Thanks");
  await page.locator('[data-hpd-smoke="jc-chat-send"]').click();
  await page.locator('[data-hpd-smoke="jc-worker-report"]').waitFor({ timeout: 10000 });
  assert.match(await page.locator('[data-hpd-smoke="jc-report-rooms"]').innerText(), /Rooms: 0 of 1 with before and after \(⚠️ No room picked 0\/1\)/);
  assert.match(await page.locator('[data-hpd-smoke="jc-report-photos"]').innerText(), /0 before · 1 after/);
  assert.match(await page.locator('[data-hpd-smoke="jc-report-hours"]').innerText(), /On site: still on site/);
  assert.equal(await page.locator('[data-hpd-smoke="jc-report-folder"]').getAttribute("href"), "https://drive.google.com/drive/folders/fold00000001");
  await page.evaluate(() => { window.__shared = null; });
  await page.locator('[data-hpd-smoke="jc-report-share"]').click();
  await page.waitForFunction(() => window.__shared, null, { timeout: 10000 });
  assert.match(await page.evaluate(() => window.__shared.text), new RegExp(`^🧾 ${JOB} finished\\nRooms: 0 of 1`));
  // 💵 1 Dec idea 3: profit on the card: award − receipts − worker hours × the pay you set once (clock out not in yet: 0 h).
  await page.locator('[data-hpd-smoke="jc-profit"]').waitFor({ timeout: 10000 });
  assert.match(await page.locator('[data-hpd-smoke="jc-profit"] b').innerText(), /^💵 Profit so far: \$690$/);
  await page.locator('[data-hpd-smoke="jc-profit-rate"]').fill("25");
  await page.locator('[data-hpd-smoke="jc-profit-rate-save"]').click();
  await page.locator('[data-hpd-smoke="jc-profit-rate-edit"]').waitFor({ timeout: 5000 });
  assert.equal(await page.locator('[data-hpd-smoke="jc-profit-rate-edit"]').innerText(), "✏️ $25/h");
  assert.match(await page.locator('[data-hpd-smoke="jc-profit-detail"]').innerText(), /^\$690 award − \$0 materials − \$0 worker \(0 h 00 m × \$25\/h\)$/);
  assert.equal(await page.evaluate(() => localStorage.getItem("hpd-worker-rate")), "25");
  // 🔁 9 Dec: now send the retake from the grid (after the job report, which counts this photo).
  await page.locator('[data-hpd-smoke="jc-worker-retake"][data-file="f0000000002"]').click();
  await page.locator('[data-hpd-smoke="jc-worker-retake-ask"] [data-hpd-smoke="retake-reason"][data-reason="Show the whole wall"]').click();
  assert.equal(await page.locator('[data-hpd-smoke="jc-worker-retake-note"]').inputValue(), "Show the whole wall");
  await page.locator('[data-hpd-smoke="jc-worker-retake-yes"]').click();
  await page.waitForFunction(() => /Asked your worker to retake the AFTER photo/.test(document.querySelector('[data-hpd-smoke="jc-worker-retake-said"]')?.textContent || ""), null, { timeout: 10000 });
  assert.deepEqual(retakes.slice(1), [{ jobId: JOB, fileId: "f0000000002", note: "Show the whole wall" }]);
  assert.equal(await page.locator('[data-hpd-smoke="jc-worker-photo"][data-file="f0000000002"]').count(), 0, "the photo leaves the grid");
  // ⏱ 30 Nov idea 3: this week's hours from every job's clock in / out.
  await page.locator('[data-hpd-smoke="jc-hours-open"]').click();
  await page.locator('[data-hpd-smoke="jc-hours-table"]').waitFor({ timeout: 10000 });
  assert.deepEqual(hoursAsked, [{ days: 21 }]);
  const hourRows = await page.locator('[data-hpd-smoke="jc-hours-row"]').allInnerTexts();
  assert.equal(hourRows.length, 2);
  assert.match(hourRows[0], new RegExp(`${JOB}\\s+8:00 AM\\s+11:45 AM\\s+3 h 45 m`));
  assert.match(hourRows[1], /ER09354\s+12:30 PM\s+2:00 PM\s+1 h 30 m ⚠️/);
  assert.equal(await page.locator('[data-hpd-smoke="jc-hours-total"]').innerText(), "5 h 15 m");
  // 🕘 9 Dec plan: his day in words on top: today's jobs in order with times.
  const dayRows = await page.locator('[data-hpd-smoke="jc-worker-day-row"]').allInnerTexts();
  assert.equal(dayRows.length, 2);
  assert.match(dayRows[0], new RegExp(`^8:00 AM–11:45 AM · ${JOB} · .+ · 3 h 45 m$`));
  assert.match(dayRows[1], /^12:30 PM–2:00 PM · ER09354 · .+ · 1 h 30 m$/);
  assert.match(await page.locator('[data-hpd-smoke="jc-worker-day"] b').innerText(), /Your worker today: 2 jobs · 5 h 15 m/);
  assert.match(decodeURIComponent(await page.locator('[data-hpd-smoke="jc-hours-csv"]').getAttribute("href")), /Day,Job,In,Out,Hours[\s\S]*"Total","","","","5.25"/);
  await page.locator('[data-hpd-smoke="jc-hours-prev"]').click();
  await page.locator('[data-hpd-smoke="jc-hours-none"]').waitFor({ timeout: 5000 });
  await page.locator('[data-hpd-smoke="jc-hours-next"]').click();
  await page.locator('[data-hpd-smoke="jc-hours-table"]').waitFor({ timeout: 5000 });
  assert.deepEqual(errors, []);
  console.log("PASS crew share: worker photos come back into the job card (Before / After by name), job, address, the work, photos still needed, the super, map link; the tenant always (no tick box), 👷 Worker live strip (sent → on my way → clocked in, 🔔 NEW until Seen);, where the work is, HPD's full description, before/after spots, the finish-by date, HPD's pages as pictures");
} finally {
  await browser.close();
}
