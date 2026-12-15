// 👀 Check his work, item by item (owner, 15 Dec: "see the before and after pictures nice and clear ... hit approve and
// that gets locked in ... if I don't like it, tell him where to take the picture ... until I approve, then job done, then
// the invoice"). Faked Drive: 2 items (#1 Bathroom glass pane, #2 Living room glass pane), before + after each.
// Tap 👀 Check his work -> item 1: before above after -> ✅ Approve marks both files 👍 and moves to item 2 ->
// ↩ Redo: tap the after photo (red circle), tap "Too dark", 📤 Send: the retake carries the circled JPEG ->
// approve item 2 -> "All 2 approved 🔒" with the papers link.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const JOB = "EQ15239";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await routePrivate(c);
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }));
  // A real 64x48 JPEG (so the circle can be drawn on it).
  const page0 = await c.newPage();
  const jpgB64 = await page0.evaluate(() => { const cv = document.createElement("canvas"); cv.width = 64; cv.height = 48; const x = cv.getContext("2d"); x.fillStyle = "#8899aa"; x.fillRect(0, 0, 64, 48); return cv.toDataURL("image/jpeg", 0.8).split(",")[1]; });
  await page0.close();
  const jpg = Buffer.from(jpgB64, "base64");
  const PASS = "1a2.ABCDEFGHIJKLMNOPQRSTUV";
  const where1 = "#1 Bathroom glass pane", where2 = "#2 Living room glass pane";
  const files = [
    { id: "r0000000001", name: `${JOB} BEFORE ${where1} photo 1.jpg`, mimeType: "image/jpeg", side: "before", taken: "2026-12-15T14:05:00Z", where: where1 },
    { id: "r0000000002", name: `${JOB} AFTER ${where1} photo 1.jpg`, mimeType: "image/jpeg", side: "after", taken: "2026-12-15T15:40:00Z", where: where1 },
    { id: "r0000000003", name: `${JOB} BEFORE ${where2} photo 1.jpg`, mimeType: "image/jpeg", side: "before", taken: "2026-12-15T14:10:00Z", where: where2 },
    { id: "r0000000004", name: `${JOB} AFTER ${where2} photo 1.jpg`, mimeType: "image/jpeg", side: "after", taken: "2026-12-15T15:50:00Z", where: where2 },
  ];
  const oks = [], retakes = [];
  const chatLog = [];
  await c.route(/\/api\/drive\/worker-chat-boss$/, (r) => r.fulfill({ json: { messages: chatLog } }));
  await c.route(/\/api\/drive\/worker-(hours|spots)$/, (r) => r.fulfill({ json: { jobs: [], spots: [], visits: [] } }));
  await c.route(/\/api\/drive\/worker-ok$/, async (r) => { const b = JSON.parse(r.request().postData() || "{}"); oks.push(b); const f = files.find((x) => x.id === b.fileId); if (f) f.ok = b.ok; return r.fulfill({ json: { ok: b.ok } }); });
  await c.route(/\/api\/drive\/worker-retake$/, async (r) => {
    const b = JSON.parse(r.request().postData() || "{}");
    retakes.push(b);
    const gone = files.findIndex((f) => f.id === b.fileId); if (gone >= 0) files.splice(gone, 1); // Drive trashes it
    chatLog.push({ at: new Date().toISOString(), from: "boss", text: `🔁 Please take this again: AFTER photo · ${where2}. ${b.note}`, retake: { side: "after", where: where2, video: false, mark: b.mark } });
    return r.fulfill({ json: { messages: chatLog } });
  });
  await c.route(/\/api\/drive\/worker-(ticket|list|file|done)/, async (r) => {
    const a = r.request().url().split("/").pop();
    if (a === "worker-ticket") return r.fulfill({ json: { pass: PASS } });
    if (a === "worker-list") return r.fulfill({ json: { files: files.map((f) => ({ ...f, done: true })) } });
    if (a === "worker-file") return r.fulfill({ body: jpg, contentType: "image/jpeg" });
    return r.fulfill({ json: { ok: true } });
  });
  const page = await c.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?omo=${JOB}&view=all`, { waitUntil: "load", timeout: 180000 });
  await page.locator("#fc-job-card").waitFor({ timeout: 60000 });
  await page.locator('[data-hpd-smoke="jc-crew-toggle"]').click();
  const check = page.locator('[data-hpd-smoke="jc-crew-check"]');
  await check.waitFor({ timeout: 30000 });
  assert.match(await check.innerText(), /Check his work: 2 of 2 to approve/);
  await check.click();
  const dlg = page.locator('[data-hpd-smoke="jc-review"]');
  await dlg.waitFor({ timeout: 10000 });
  assert.equal(await page.locator('[data-hpd-smoke="jc-review-where"]').innerText(), where1, "item 1 first");
  // Before above after, both loaded, medium size (not a thumbnail, not full screen).
  await page.waitForFunction(() => document.querySelectorAll('[data-hpd-smoke="jc-review-img"]').length === 2, null, { timeout: 15000 });
  const [bBox, aBox] = await Promise.all([page.locator('[data-hpd-smoke="jc-review-before"]').boundingBox(), page.locator('[data-hpd-smoke="jc-review-after"]').boundingBox()]);
  assert.ok(bBox.y < aBox.y, "before is above after");
  assert.ok(bBox.height >= 180 && bBox.height <= 844 * 0.45, `medium size (${bBox.height}px)`);
  assert.equal(await page.locator('[data-hpd-smoke="jc-review-before"]').getAttribute("data-file"), "r0000000001");
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/review-1-item.png` });
  // Tap a photo: full screen, tap again: back.
  await page.locator('[data-hpd-smoke="jc-review-before"] img').click();
  await page.locator('[data-hpd-smoke="jc-review-zoom"]').waitFor();
  await page.locator('[data-hpd-smoke="jc-review-zoom"]').click();
  await page.locator('[data-hpd-smoke="jc-review-zoom"]').waitFor({ state: "detached" });
  // ✅ Approve item 1: both of its files get 👍 (locked) and the next item opens by itself.
  await page.locator('[data-hpd-smoke="jc-review-approve"]').click();
  await page.waitForFunction(() => document.querySelector('[data-hpd-smoke="jc-review"]')?.getAttribute("data-at") === "1", null, { timeout: 10000 });
  assert.deepEqual(oks.map((o) => [o.fileId, o.ok]).sort(), [["r0000000001", true], ["r0000000002", true]]);
  assert.equal(await dlg.getAttribute("data-approved"), "1");
  assert.equal(await page.locator('[data-hpd-smoke="jc-review-where"]').innerText(), where2);
  // ↩ Redo: circle the spot on the after photo, a reason, send.
  await page.waitForFunction(() => document.querySelectorAll('[data-hpd-smoke="jc-review-img"]').length === 2, null, { timeout: 15000 });
  await page.locator('[data-hpd-smoke="jc-review-redo-open"]').click();
  await page.locator('[data-hpd-smoke="jc-review-redo"]').waitFor();
  const img = page.locator('[data-hpd-smoke="jc-review-after"] img');
  const box = await img.boundingBox();
  await page.mouse.click(box.x + box.width * 0.7, box.y + box.height * 0.3);
  await page.locator('[data-hpd-smoke="jc-review-ring"]').waitFor();
  await page.locator('[data-hpd-smoke="jc-review-redo"] [data-hpd-smoke="retake-reason"][data-reason="Too dark"]').click();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/review-2-redo.png` });
  await page.locator('[data-hpd-smoke="jc-review-send"]').click();
  await page.waitForFunction(() => /Sent to him: AFTER/.test(document.querySelector('[data-hpd-smoke="jc-review-said"]')?.textContent || ""), null, { timeout: 10000 });
  assert.equal(retakes.length, 1);
  assert.equal(retakes[0].fileId, "r0000000004", "the after photo of item 2");
  assert.equal(retakes[0].note, "Too dark");
  assert.match(retakes[0].mark || "", /^data:image\/jpeg;base64,/, "the circled photo goes with it");
  // His new after photo comes back: item 2 shows it, approve it -> all approved, the papers unlock.
  files.push({ id: "r0000000005", name: `${JOB} AFTER ${where2} photo 2.jpg`, mimeType: "image/jpeg", side: "after", taken: "2026-12-15T16:30:00Z", where: where2 });
  await page.locator('[data-hpd-smoke="jc-review-close"]').click();
  await page.locator('[data-hpd-smoke="jc-crew-in-check"]').click();
  await page.waitForFunction(() => /1 of 2 to approve/.test(document.querySelector('[data-hpd-smoke="jc-crew-check"]')?.textContent || ""), null, { timeout: 20000 });
  await page.locator('[data-hpd-smoke="jc-crew-check"]').click();
  await page.waitForFunction(() => document.querySelector('[data-hpd-smoke="jc-review-where"]')?.textContent === "#2 Living room glass pane", null, { timeout: 10000 });
  assert.equal(await page.locator('[data-hpd-smoke="jc-review-after"]').getAttribute("data-file"), "r0000000005", "his new after photo is shown");
  await page.locator('[data-hpd-smoke="jc-review-approve"]').click();
  await page.locator('[data-hpd-smoke="jc-review-all"]').waitFor({ timeout: 10000 });
  assert.match(await page.locator('[data-hpd-smoke="jc-review-all"]').innerText(), /All 2 approved/);
  await page.locator('[data-hpd-smoke="jc-review-all"]').scrollIntoViewIfNeeded();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/review-3-all.png` });
  assert.match(await page.locator('[data-hpd-smoke="jc-review-papers"]').getAttribute("href") || "", new RegExp(`/paperwork/?\\?job=${JOB}`));
  assert.equal(await page.locator('[data-hpd-smoke="jc-review-approved"]').count(), 1, "item shows Approved 🔒");
  await page.locator('[data-hpd-smoke="jc-review-close"]').click();
  assert.match(await page.locator('[data-hpd-smoke="jc-crew-check"]').innerText(), /All 2 approved/);
  assert.deepEqual(errors, []);
  console.log("PASS job review: before above after (medium), full screen on tap, Approve locks both files and opens the next item, Redo sends the circled photo + reason, his new photo comes back, all approved -> papers");
} finally {
  await browser.close();
}
