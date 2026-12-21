// 🚗 21 Dec (owner: "your next step: I should be able to redo the On the way if I want"): after On the way, the next-step
// box shows "↻ On the way again" with Waze / Google Maps; each tap is logged as a new On the way.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 400, height: 860 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }));
  await c.route(/\/api\/drive\/worker-/, (r) => r.fulfill({ json: { messages: [], files: [] } }));
  await c.route(/(waze\.com|google\.com\/maps|maps\.google)/, (r) => r.fulfill({ body: "maps" }));
  const page = await c.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?view=all&map=1&job=TEST-0001`, { waitUntil: "load", timeout: 180000 });
  await page.locator("#fc-job-card").waitFor({ timeout: 120000 });
  assert.equal(await page.locator('[data-hpd-smoke="jc-go-again"]').count(), 0, "not before the first On the way");
  const go = page.locator('[data-hpd-smoke="jc-go-waze"]');
  await go.scrollIntoViewIfNeeded();
  await go.click();
  const again = page.locator('[data-hpd-smoke="jc-go-again"]');
  await again.waitFor({ timeout: 15000 });
  assert.match(await again.innerText(), /On the way again[\s\S]*Waze[\s\S]*Google Maps/);
  await page.locator('[data-hpd-smoke="jc-go-again-google"]').click();
  await page.waitForTimeout(800);
  const log = await page.evaluate(() => JSON.parse(localStorage.getItem("hpd-job-workflow-overrides-v2") || "{}")["TEST-0001"]?.FieldVisitHistory || []);
  const ways = log.filter((h) => /^On the way/.test(h.note || "")).map((h) => h.note);
  assert.deepEqual(ways.slice(-2), ["On the way (Waze)", "On the way (Google)"], JSON.stringify(ways));
  assert.ok(await again.isVisible(), "still there to redo again");
  assert.deepEqual(errors, []);
  console.log("PASS on the way again: after On the way the next-step box offers Waze / Google Maps again; each tap logged as a new On the way");
} finally { await browser.close(); }
