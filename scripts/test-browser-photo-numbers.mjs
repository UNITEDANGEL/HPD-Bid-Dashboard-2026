// 🔢 Photo numbers (owner, 1 Dec: "if I upload from the phone, I want it to display the before and after; let me pick in
// the app, like picture number one, number two"): picking 2 Before photos from the phone opens 👁 See on them with #1 /
// #2; ▶ moves the first one to #2 (kept on the phone); Pairs follow the numbers. Nothing is sent.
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
  while (await page.locator('[data-hpd-smoke="fc-critical-snooze"]').count()) await page.locator('[data-hpd-smoke="fc-critical-snooze"]').click();
  // Two sharp test pictures (different colors, so the order can be seen).
  const pic = async (color) => Buffer.from((await page.evaluate((col) => {
    const cv = document.createElement("canvas"); cv.width = 800; cv.height = 600;
    const x = cv.getContext("2d"); x.fillStyle = col; x.fillRect(0, 0, 800, 600);
    x.fillStyle = "#fafaf9"; for (let y = 0; y < 600; y += 40) { x.fillRect(0, y, 800, 6); for (let i = (y / 40) % 2 ? 0 : 50; i < 800; i += 100) x.fillRect(i, y, 6, 40); }
    return cv.toDataURL("image/jpeg", 0.9);
  }, color)).split(",")[1], "base64");
  await page.locator(".jc-stage").nth(0).click();
  const chooser = page.waitForEvent("filechooser");
  await page.locator(".fc-photo-source-actions button", { hasText: "Add photos" }).first().click();
  await (await chooser).setFiles([{ name: "red.jpg", mimeType: "image/jpeg", buffer: await pic("#b91c1c") }, { name: "blue.jpg", mimeType: "image/jpeg", buffer: await pic("#1d4ed8") }]);
  await page.locator('[data-hpd-smoke="fc-media-viewer"]').waitFor({ timeout: 60000 });
  await page.waitForFunction(() => document.querySelectorAll('[data-hpd-smoke="fc-media-item"]').length === 2, null, { timeout: 30000 });
  assert.deepEqual(await page.locator('[data-hpd-smoke="fc-media-num-n"]').allInnerTexts(), ["#1", "#2"]);
  const first = await page.locator('[data-hpd-smoke="fc-media-item"] img').first().getAttribute("src");
  assert.equal(await page.locator('[data-hpd-smoke="fc-media-num-up"]').first().isDisabled(), true, "#1 can't go higher");
  await page.locator('[data-hpd-smoke="fc-media-num-down"]').first().click();
  await page.waitForFunction((src) => document.querySelectorAll('[data-hpd-smoke="fc-media-item"] img')[1]?.getAttribute("src") === src, first, { timeout: 5000 });
  assert.match(await page.locator('[data-hpd-smoke="fc-media-said"]').innerText(), /moved to #2/);
  const kept = await page.evaluate((j) => JSON.parse(localStorage.getItem(`hpd-photo-order-${j}-before`) || "[]"), JOB);
  assert.equal(kept.length, 2, "the order is kept on the phone");
  await page.locator('[data-hpd-smoke="fc-media-tab-pairs"]').click();
  assert.equal(await page.locator('[data-hpd-smoke="fc-media-pair"] img').first().getAttribute("src") === first, false, "Pair 1 uses the new #1");
  assert.deepEqual(errors, []);
  console.log("PASS photo numbers: 2 photos from the phone open 👁 See with #1 / #2; ▶ moves one; kept on the phone; Pairs follow");
} finally {
  await browser.close();
}
