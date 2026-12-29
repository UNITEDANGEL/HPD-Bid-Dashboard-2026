// 🌅 18 Dec (auto upgrade, "his missing photos first, the next day"): he clocked out anyway yesterday while the hallway floor
// still had no AFTER photo = the next day his page shows that place at the very top, with its camera button. The same day,
// or once every place has its after photo, the box isn't there.
import assert from "node:assert/strict";
import { chromium } from "playwright";
const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const b64 = (s) => Buffer.from(s, "utf8").toString("base64url");
const PASS = "1a2.ABCDEFGHIJKLMNOPQRSTUV";
const full = "REPAIR THE CEILING AT THE BATHROOM.\nREPAIR THE FLOOR AT THE PUBLIC HALLWAY.";
const base = { address: "1207 1 AVENUE, NEW YORK, 10065", apt: "4B", by: "11/20/2026", work: ["Repair"], photos: ["Before photos", "After photos"], where: "", full };
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  const page = await c.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let outHoursAgo = 30;
  let files = [];
  const chat = () => [
    { at: new Date(Date.now() - (outHoursAgo + 3) * 3600000).toISOString(), from: "worker", text: "🟢 Clocked in · 20 m", clock: { kind: "in", dist: 20 } },
    { at: new Date(Date.now() - outHoursAgo * 3600000).toISOString(), from: "worker", text: "🔴 Clocked out", clock: { kind: "out", dist: 20 } },
  ];
  await c.route(/\/api\/drive\/worker-chat$/, (r) => r.fulfill({ json: { messages: chat(), files } }));
  await c.route(/\/data\/COA_Fetcher_2026\.json/, (r) => r.fulfill({ json: ["EQ15311", "EQ15312", "EQ15313"].map((OMO) => ({ OMO, BuildingAddress: base.address, JobDescription: full })) }));
  const open = async (id) => {
    await page.goto(`${baseUrl}/worker/#j=${b64(JSON.stringify({ ...base, id }))}`, { waitUntil: "load" });
    await page.reload({ waitUntil: "load" });
    await page.locator('[data-hpd-smoke="worker-job"]').waitFor({ timeout: 30000 });
    await page.goto(`${baseUrl}/worker/#o=${id}&k=${PASS}`, { waitUntil: "load" });
    await page.reload({ waitUntil: "load" });
    await page.locator('[data-hpd-smoke="worker-timeline"]').waitFor({ timeout: 30000 });
    await page.waitForTimeout(1200);
  };
  files = [
    { mediaId: "m1", side: "before", where: "Bathroom ceiling", video: false, ok: true },
    { mediaId: "m2", side: "before", where: "Public hallway floor", video: false, ok: true },
    { mediaId: "m3", side: "after", where: "Bathroom ceiling", video: false, ok: true },
  ];
  // Clocked out 30 hours ago (another day) with the hallway floor missing: the box is on top.
  await open("EQ15311");
  const box = page.locator('[data-hpd-smoke="worker-left-first"]');
  await box.waitFor({ timeout: 10000 });
  assert.match(await box.innerText(), /First today: the AFTER photos you didn't take/);
  assert.deepEqual(await page.locator('[data-hpd-smoke="worker-left-place"]').evaluateAll((els) => els.map((e) => e.dataset.place)), ["Public hallway floor"], "only the place with no after photo");
  assert.equal(await page.locator('[data-hpd-smoke="worker-left-file"]').getAttribute("capture"), "environment", "opens the camera");
  const top = await page.evaluate(() => { const b = document.querySelector('[data-hpd-smoke="worker-left-first"]'), n = document.querySelector('[data-hpd-smoke="worker-next"]'); return !!(b && n && (b.compareDocumentPosition(n) & 4)); });
  assert.ok(top, "above the step card");
  const bb = await page.locator('[data-hpd-smoke="worker-left-place"]').boundingBox();
  assert.ok(bb && bb.height >= 50, "big camera button");
  // Spanish too.
  await page.locator('[data-hpd-smoke="worker-lang"]').click();
  await page.waitForFunction(() => /Primero hoy/.test(document.querySelector('[data-hpd-smoke="worker-left-first"]')?.textContent || ""), null, { timeout: 5000 });
  await page.locator('[data-hpd-smoke="worker-lang"]').click();
  // 🌅 28 Dec: "All my jobs" has that job on top with a red tag naming the place, though it is last in the link.
  const list = async () => {
    await page.goto(`${baseUrl}/worker/#w=${["EQ15312", "EQ15313", "EQ15311"].map((id) => `${id}.${PASS}`).join("~")}`, { waitUntil: "load" });
    await page.reload({ waitUntil: "load" });
    await page.locator('[data-hpd-smoke="worker-list-job"]').nth(2).waitFor({ timeout: 30000 });
    return page.locator('[data-hpd-smoke="worker-list-job"]').evaluateAll((els) => els.map((e) => e.dataset.job));
  };
  const tag = page.locator('[data-hpd-smoke="worker-list-left"]');
  assert.equal((await list())[0], "EQ15311", "left without an after photo = first on the list");
  assert.equal(await tag.count(), 1, "only that job has the tag");
  assert.equal((await tag.innerText()).trim(), "🌅 Go here first. AFTER photo missing: Public hallway floor");
  assert.ok(await tag.evaluate((el) => parseFloat(getComputedStyle(el).fontSize)) >= 18, "large text");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "fits the phone");
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  await page.locator('[data-hpd-smoke="worker-lang"]').click();
  await page.waitForFunction(() => /Vaya aquí primero/.test(document.querySelector('[data-hpd-smoke="worker-list-left"]')?.textContent || ""), null, { timeout: 5000 });
  await page.locator('[data-hpd-smoke="worker-lang"]').click();
  // A tap opens the job with its missing places on top; once the photo is in, the tag is gone from the list.
  await tag.click();
  await box.waitFor({ timeout: 30000 });
  files = [...files, { mediaId: "m4", side: "after", where: "Public hallway floor", video: false, ok: true }];
  await open("EQ15311");
  await list();
  assert.equal(await tag.count(), 0, "photo in = no tag");
  files = files.slice(0, 3);
  // Every place has its after photo: no box.
  files = [...files, { mediaId: "m4", side: "after", where: "Public hallway floor", video: false, ok: true }];
  await open("EQ15312");
  assert.equal(await box.count(), 0, "all after photos in = no box");
  // Clocked out a minute ago (same day): no box yet.
  files = files.slice(0, 3);
  outHoursAgo = 1 / 60;
  await open("EQ15313");
  const sameDay = await page.evaluate(() => new Date(Date.now() - 60000).toLocaleDateString("en-US", { timeZone: "America/New_York" }) === new Date().toLocaleDateString("en-US", { timeZone: "America/New_York" }));
  if (sameDay) assert.equal(await box.count(), 0, "same day = no box");
  if (sameDay) { await list(); assert.equal(await tag.count(), 0, "same day = no tag on the list yet"); }
  // 📸 28 Dec: the boss asked for that after photo: once it is sent, his page tells the server to check (after the upload).
  outHoursAgo = 30;
  const calls = [];
  await c.unroute(/\/api\/drive\/worker-chat$/);
  await c.route(/\/api\/drive\/worker-chat$/, (r) => {
    if (r.request().postDataJSON()?.askedIn) { calls.push("askedIn"); return r.fulfill({ json: { asked: true, left: 0, told: true } }); }
    return r.fulfill({ json: { messages: [...chat(), { at: new Date().toISOString(), from: "boss", text: "Send the after photo of: Public hallway floor" }], files } });
  });
  await c.route(/\/api\/drive\/worker-start$/, (r) => r.fulfill({ json: { session: "s" } }));
  await c.route(/\/api\/drive\/worker-piece$/, (r) => { calls.push("piece"); return r.fulfill({ json: { done: true } }); });
  await open("EQ15311");
  await page.locator('[data-hpd-smoke="worker-left-file"]').setInputFiles({ name: "a.jpg", mimeType: "image/jpeg", buffer: Buffer.from("x") });
  for (let i = 0; i < 100 && !calls.includes("askedIn"); i++) await page.waitForTimeout(100);
  assert.deepEqual(calls, ["piece", "askedIn"], "one check, after the photo arrived");
  assert.deepEqual(errors, []);
  console.log("ok worker left-first");
} finally {
  await browser.close();
}
