// 🚪 Plan 10 Dec (clock-out check): the worker taps Clock out while one of HPD's places has no AFTER photo = his page names
// that place first, with a camera button for it (not clocked out yet). The photo goes in as an AFTER photo of that place,
// the box turns green, and Clock out now clocks him out. A job not started yet (no photos) = Clock out goes straight away.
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
  const outs = [];
  const lefts = [];
  let files = [];
  const chat = () => [{ at: new Date(Date.now() - 60 * 60000).toISOString(), from: "worker", text: "🟢 Clocked in · 20 m", clock: { kind: "in", dist: 20 } }];
  await c.route(/\/api\/drive\/worker-chat$/, (r) => {
    let body = {};
    try { body = JSON.parse(r.request().postData() || "{}"); } catch {}
    if (body.clock?.kind === "out") { outs.push(r.request().headers()["x-hpd-job"]); lefts.push(body.clock.left || []); }
    return r.fulfill({ json: { messages: chat(), files } });
  });
  await c.route(/\/api\/drive\/worker-(start|piece)/, (r) => r.request().url().endsWith("worker-start") ? r.fulfill({ json: { session: "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=abc" } }) : r.fulfill({ json: { done: true, id: "f1" } }));
  // The short #o link reads HPD's description from the public job list: these two test jobs are served here.
  await c.route(/\/data\/COA_Fetcher_2026\.json/, (r) => r.fulfill({ json: ["EQ15301", "EQ15302", "EQ15303"].map((OMO) => ({ OMO, BuildingAddress: base.address, JobDescription: full })) }));
  await c.route(/googleapis\.com\/upload/, (r) => r.fulfill({ json: { id: "f1" } }));
  const open = async (id) => {
    await page.goto(`${baseUrl}/worker/#j=${b64(JSON.stringify({ ...base, id }))}`, { waitUntil: "load" });
    await page.reload({ waitUntil: "load" });
    await page.locator('[data-hpd-smoke="worker-job"]').waitFor({ timeout: 30000 });
    await page.goto(`${baseUrl}/worker/#o=${id}&k=${PASS}`, { waitUntil: "load" });
    await page.reload({ waitUntil: "load" });
    await page.waitForFunction(() => document.querySelector('[data-hpd-smoke="worker-clock"]')?.getAttribute("data-state") === "in", null, { timeout: 30000 });
  };
  // Both places have a before photo, only the bathroom ceiling has an after photo.
  files = [
    { mediaId: "m1", side: "before", where: "Bathroom ceiling", video: false, ok: true },
    { mediaId: "m2", side: "before", where: "Public hallway floor", video: false, ok: true },
    { mediaId: "m3", side: "after", where: "Bathroom ceiling", video: false, ok: true },
  ];
  await open("EQ15301");
  await page.waitForTimeout(1000);
  await page.locator('[data-hpd-smoke="worker-clock-out"]').click();
  const box = page.locator('[data-hpd-smoke="worker-out-check"]');
  await box.waitFor({ timeout: 10000 });
  assert.match(await box.innerText(), /Before you go: no AFTER photo yet for/);
  assert.deepEqual(await page.locator('[data-hpd-smoke="worker-out-place"]').evaluateAll((els) => els.map((e) => e.dataset.place)), ["Public hallway floor"], "only the place with no after photo");
  assert.equal(await page.locator('[data-hpd-smoke="worker-out-file"]').getAttribute("capture"), "environment", "opens the camera");
  const btn = await page.locator('[data-hpd-smoke="worker-out-place"]').boundingBox();
  assert.ok(btn && btn.height >= 50, "big camera button");
  await page.waitForTimeout(500);
  assert.deepEqual(outs, [], "not clocked out yet");
  // Spanish too.
  await page.locator('[data-hpd-smoke="worker-lang"]').click();
  await page.waitForFunction(() => /falta la foto de DESPUÉS/.test(document.querySelector('[data-hpd-smoke="worker-out-check"]')?.textContent || ""), null, { timeout: 5000 });
  await page.locator('[data-hpd-smoke="worker-lang"]').click();
  // He takes the after photo from the box (tapping the place picks it): it goes as an AFTER photo of the hallway floor.
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.locator('[data-hpd-smoke="worker-out-place"]').click()]);
  await chooser.setFiles({ name: "a.jpg", mimeType: "image/jpeg", buffer: Buffer.from("x") });
  await page.waitForFunction(() => document.querySelector('[data-hpd-smoke="worker-out-check"]')?.getAttribute("data-left") === "0", null, { timeout: 10000 });
  assert.match(await box.innerText(), /Every place has its after photo/);
  assert.match(await page.locator("body").innerText(), /1 AFTER \(Public hallway floor\) added/);
  await page.locator('[data-hpd-smoke="worker-out-anyway"]').click();
  await page.waitForFunction(() => !document.querySelector('[data-hpd-smoke="worker-out-check"]'), null, { timeout: 10000 });
  await page.waitForTimeout(500);
  assert.deepEqual(outs, ["EQ15301"], "clocked out after the check");
  // Job not started (no photos at all): Clock out goes straight away, no check.
  files = [];
  await open("EQ15302");
  await page.waitForTimeout(1000);
  await page.locator('[data-hpd-smoke="worker-clock-out"]').click();
  await page.waitForTimeout(1500);
  assert.equal(await page.locator('[data-hpd-smoke="worker-out-check"]').count(), 0, "no check before the job starts");
  assert.deepEqual(outs, ["EQ15301", "EQ15302"], "clocked out straight away");
  assert.deepEqual(lefts, [[], []], "every place had its after photo / job not started: no places named");
  // 🚪 Plan item 22: he taps Clock out anyway while the hallway floor still has no after photo: the clock out names it,
  // so the boss's phone alert says which place.
  files = [
    { mediaId: "m1", side: "before", where: "Bathroom ceiling", video: false, ok: true },
    { mediaId: "m2", side: "before", where: "Public hallway floor", video: false, ok: true },
    { mediaId: "m3", side: "after", where: "Bathroom ceiling", video: false, ok: true },
  ];
  await open("EQ15303");
  await page.waitForTimeout(1000);
  await page.locator('[data-hpd-smoke="worker-clock-out"]').click();
  await page.locator('[data-hpd-smoke="worker-out-check"]').waitFor({ timeout: 10000 });
  assert.match(await page.locator('[data-hpd-smoke="worker-out-anyway"]').innerText(), /Clock out anyway/);
  await page.locator('[data-hpd-smoke="worker-out-anyway"]').click();
  await page.waitForFunction(() => !document.querySelector('[data-hpd-smoke="worker-out-check"]'), null, { timeout: 10000 });
  await page.waitForTimeout(500);
  assert.deepEqual(outs, ["EQ15301", "EQ15302", "EQ15303"], "clocked out anyway");
  assert.deepEqual(lefts[2], ["Public hallway floor"], "the place with no after photo goes with the clock out");
  assert.deepEqual(errors, []);
  console.log("PASS worker clock-out check: names the place with no AFTER photo (English + Spanish), its camera button adds the after photo for that place, then Clock out; not-started job clocks out straight away; Clock out anyway names the place left for the boss's alert");
} finally { await browser.close(); }
