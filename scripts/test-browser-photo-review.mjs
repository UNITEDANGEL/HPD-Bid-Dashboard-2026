// 🔍 18 Dec (owner: "I need to verify the images, nice large images ... when I click on them they become nice large ...
// a close button ... before images: next, next, approve; after images: next, next, next, approve"): with 2 before and 2
// after photos on a job, 🔍 Check the photos opens the first before photo full screen: ✓ Approve → before 2, Next ▶ →
// after 1 (before → after in order), ✓ Approve → after 2, Next ▶ → "2 of 4 approved"; ✓ Approved shows in the list;
// tapping a photo in the list opens it big; ✕ Close goes back. Nothing is sent.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const JOB = "ER06362";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block", timezoneId: "America/New_York" });
  await routePrivate(c);
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => (r.request().method() === "POST" ? r.fulfill({ json: { ok: true } }) : r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } })));
  await c.route("**/api/drive/**", (r) => r.fulfill({ json: {} }));
  const page = await c.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?omo=${JOB}&view=all&map=1`, { waitUntil: "load", timeout: 180000 });
  await page.locator("#fc-job-card").waitFor({ timeout: 60000 });
  while (await page.locator('[data-hpd-smoke="fc-critical-snooze"]').count()) await page.locator('[data-hpd-smoke="fc-critical-snooze"]').first().click();
  const pic = async (color) => Buffer.from((await page.evaluate((col) => {
    const cv = document.createElement("canvas"); cv.width = 800; cv.height = 600;
    const x = cv.getContext("2d"); x.fillStyle = col; x.fillRect(0, 0, 800, 600);
    x.fillStyle = "#fafaf9"; for (let y = 0; y < 600; y += 40) { x.fillRect(0, y, 800, 6); for (let i = (y / 40) % 2 ? 0 : 50; i < 800; i += 100) x.fillRect(i, y, 6, 40); }
    return cv.toDataURL("image/jpeg", 0.9);
  }, color)).split(",")[1], "base64");
  const add = async (n, colors) => {
    await page.locator(".jc-stage").nth(n).click();
    const chooser = page.waitForEvent("filechooser");
    await page.locator(".fc-photo-source-actions button", { hasText: "Add photos" }).first().click();
    await (await chooser).setFiles(await Promise.all(colors.map(async (col, i) => ({ name: `${n}-${i}.jpg`, mimeType: "image/jpeg", buffer: await pic(col) }))));
    await page.locator('[data-hpd-smoke="fc-media-viewer"]').waitFor({ timeout: 60000 });
    await page.waitForFunction((k) => document.querySelectorAll('[data-hpd-smoke="fc-media-item"]').length === k, colors.length, { timeout: 30000 });
    await page.locator('[data-hpd-smoke="fc-media-viewer-close"]').click();
  };
  await add(0, ["#b91c1c", "#1d4ed8"]);
  await add(1, ["#15803d", "#ca8a04"]);
  const check = page.locator('[data-hpd-smoke="jc-check-photos"]');
  await check.scrollIntoViewIfNeeded();
  await check.click();
  const where = page.locator('[data-hpd-smoke="fc-review-where"]');
  await page.locator('[data-hpd-smoke="fc-review"]').waitFor({ timeout: 15000 });
  assert.equal(await where.innerText(), "Before 1 of 2");
  // Big: the photo fills the screen width.
  const box = await page.locator('[data-hpd-smoke="fc-review-img"]').boundingBox();
  assert.ok(box && box.width >= 380, `photo is big: ${JSON.stringify(box)}`);
  await page.locator('[data-hpd-smoke="fc-review-approve"]').click();
  assert.equal(await where.innerText(), "Before 2 of 2");
  await page.locator('[data-hpd-smoke="fc-review-back"]').click();
  assert.equal(await page.locator('[data-hpd-smoke="fc-review-is-ok"]').count(), 1, "the first one shows ✓ Approved");
  await page.locator('[data-hpd-smoke="fc-review-next"]').click();
  await page.locator('[data-hpd-smoke="fc-review-next"]').click();
  assert.equal(await where.innerText(), "After 1 of 2", "before → after in order");
  await page.locator('[data-hpd-smoke="fc-review-approve"]').click();
  assert.equal(await where.innerText(), "After 2 of 2");
  await page.locator('[data-hpd-smoke="fc-review-next"]').click();
  assert.match(await page.locator('[data-hpd-smoke="fc-review-done"]').innerText(), /2 of 4 approved/);
  await page.locator('[data-hpd-smoke="fc-review-finish"]').click();
  await page.locator('[data-hpd-smoke="fc-review"]').waitFor({ state: "detached" });
  assert.match(await page.locator('[data-hpd-smoke="fc-review-start"]').innerText(), /2 of 4 approved/);
  assert.equal(await page.locator('[data-hpd-smoke="fc-media-approved"]').count(), 1, "before tab: one ✓ Approved");
  // Tap a photo in the list → big; ✕ Close → back to the list.
  await page.locator('[data-hpd-smoke="fc-media-img"]').nth(1).click();
  assert.equal(await where.innerText(), "Before 2 of 2");
  await page.locator('[data-hpd-smoke="fc-review-close"]').click();
  await page.locator('[data-hpd-smoke="fc-review"]').waitFor({ state: "detached" });
  assert.equal(await page.locator('[data-hpd-smoke="fc-media-viewer"]').count(), 1);
  assert.deepEqual(errors, []);
  console.log("PASS photo review: 🔍 Check the photos → big, Before 1 → ✓ Approve → Before 2 → After 1 → ✓ → After 2 → 2 of 4 approved; tap a photo = big; ✕ Close");
} finally { await browser.close(); }
