// 📄 17 Dec (owner, ER11127): the job card goes building → dates → HPD's own pages 2-4 as small pictures; one tap opens a
// page over the whole screen (not cut inside the card), one more tap closes it. The tenant HPD wrote at the end of the
// description (after the affidavit note) shows as a phone to call.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 400, height: 860 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await routePrivate(c);
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }));
  const page = await c.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/field-command/?job=ER11127`, { waitUntil: "load", timeout: 180000 });
  const pages = page.locator('[data-hpd-smoke="jc-pages"]');
  await pages.waitFor({ timeout: 60000 });
  // Right under the dates.
  const order = await page.evaluate(() => {
    const d = document.querySelector('[data-hpd-smoke="jc-dates-line"]'), p = document.querySelector('[data-hpd-smoke="jc-pages"]');
    return d && p ? d.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING : 0;
  });
  assert.ok(order, "HPD's pages come after the dates");
  await page.waitForFunction(() => document.querySelectorAll('[data-hpd-smoke="jc-pages"] img').length === 3, null, { timeout: 60000 });
  const thumb = await pages.locator('[data-page="3"]').boundingBox();
  assert.ok(thumb.height <= 140, `small picture (${thumb.height}px)`);
  await pages.locator('[data-page="3"]').scrollIntoViewIfNeeded();
  await pages.locator('[data-page="3"]').click();
  const big = page.locator('[data-hpd-smoke="worker-page-big"]');
  await big.waitFor({ timeout: 5000 });
  const box = await big.boundingBox();
  assert.ok(box.y <= 1 && box.height >= 850, `page 3 covers the whole screen (${JSON.stringify(box)})`);
  await big.click();
  await big.waitFor({ state: "detached", timeout: 5000 });
  // The tenant from the end of HPD's description (not HPD's own 212-863 staff lines).
  const tel = await page.evaluate(() => [...document.querySelectorAll('a[href^="tel:"]')].map((a) => a.getAttribute("href").replace(/\D/g, "")).filter((d) => !/^1?212863/.test(d)).length);
  assert.ok(tel >= 1, "tenant phone from the description");
  assert.deepEqual(errors, []);
  console.log("PASS job card pages: building → dates → HPD's pages 2-4 small; tap = whole screen, tap = closed; tenant phone from the end of the description");
} finally {
  await browser.close();
}
