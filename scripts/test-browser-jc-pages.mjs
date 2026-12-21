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
  // 🔝 18 Dec (owner: "bring the description up"): job # and dates → HPD's text and its pages → the building picture → the
  // next step → the tenant.
  const tops = await page.evaluate(() => Object.fromEntries(["jc-dates-line", "jc-hero-pic", "jc-flow", "jc-description", "jc-contact", "jc-pages", "jc-read-all-box"].map((k) => [k, document.querySelector(`[data-hpd-smoke="${k}"]`)?.getBoundingClientRect().top ?? null])));
  const omoTop = await page.evaluate(() => document.querySelector("#fc-job-card .jc-omo")?.getBoundingClientRect().top ?? null);
  const order = [omoTop, tops["jc-dates-line"], tops["jc-hero-pic"], tops["jc-flow"], tops["jc-pages"], tops["jc-read-all-box"], tops["jc-contact"]]; // 21 Dec: your next step right after the picture // 20 Dec: picture after the dates, HPD's pages, then their text
  assert.ok(order.every((t) => t !== null), JSON.stringify({ omoTop, ...tops }));
  assert.ok(order.every((t, i) => !i || t > order[i - 1]), `job # → dates → picture → next step → HPD's pages → HPD's text → tenant: ${JSON.stringify({ omoTop, ...tops })}`);
  // 21 Dec (owner: "I would like to see the work description page link ... I can click it, it pops up"): clear buttons.
  await page.waitForFunction(() => document.querySelectorAll('[data-hpd-smoke="jc-pages"] button.jc-desc-page:not([disabled])').length >= 2, null, { timeout: 60000 });
  assert.match(await pages.locator('[data-page="3"]').innerText(), /Work description page \(page 3\)/);
  assert.equal(await pages.locator("img").count(), 0, "a button, not a small picture");
  await pages.locator('[data-page="3"]').scrollIntoViewIfNeeded();
  await pages.locator('[data-page="3"]').click();
  const big = page.locator('[data-hpd-smoke="worker-page-big"]');
  await big.waitFor({ timeout: 5000 });
  // 🪟 A pop-up window on the screen, not the whole screen: the card shows around it; ✕ Close inside the screen.
  const box = await big.boundingBox();
  const vp = page.viewportSize();
  assert.ok(box.x > 4 && box.y > 4 && box.x + box.width < vp.width - 4 && box.y + box.height < vp.height - 4 && box.height <= vp.height * 0.8, `a window, not full screen (${JSON.stringify(box)})`);
  const close = await page.locator('[data-hpd-smoke="worker-page-close"]').boundingBox();
  assert.ok(close.y >= box.y && close.y + close.height <= box.y + 70 && close.x + close.width <= vp.width && close.height >= 40, `Close button big and on screen (${JSON.stringify(close)})`);
  // On top of everything (the card's own buttons are under it), with a Close button.
  const onTop = await page.evaluate(() => { const r = document.querySelector('[data-hpd-smoke="worker-page-close"]').getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('[data-hpd-smoke="worker-page-big"]') !== null; });
  assert.ok(onTop, "the Close button is on top, not covered");
  const img = page.locator('[data-hpd-smoke="worker-page-img"]');
  const w1 = (await img.boundingBox()).width;
  await img.click(); // tap = zoom in, stays open
  await page.waitForFunction(() => document.querySelector('[data-hpd-smoke="worker-page-img"]')?.getAttribute("data-zoom") === "2.5");
  assert.ok((await img.boundingBox()).width > w1 * 2, "zoomed in");
  assert.equal(await big.count(), 1, "tapping the page doesn't close it");
  await img.click(); // tap again = back to full width
  await page.waitForFunction(() => document.querySelector('[data-hpd-smoke="worker-page-img"]')?.getAttribute("data-zoom") === "1");
  await page.locator('[data-hpd-smoke="worker-page-zoom-in"]').click();
  await page.waitForFunction(() => document.querySelector('[data-hpd-smoke="worker-page-img"]')?.getAttribute("data-zoom") === "1.5");
  await page.locator('[data-hpd-smoke="worker-page-close"]').click();
  await big.waitFor({ state: "detached", timeout: 5000 });
  assert.equal(await page.evaluate(() => document.documentElement.style.overflow), "", "the page scrolls again");
  // Page 2 too.
  await pages.locator('[data-page="2"]').click();
  await big.waitFor({ timeout: 5000 });
  await page.mouse.click(8, vp.height / 2); // tap outside the window = close
  await big.waitFor({ state: "detached", timeout: 5000 });
  await pages.locator('[data-page="3"]').click(); // page 4 only for a long description (18 Dec)
  await big.waitFor({ timeout: 5000 });
  await page.keyboard.press("Escape");
  await big.waitFor({ state: "detached", timeout: 5000 });
  // The tenant from the end of HPD's description (not HPD's own 212-863 staff lines).
  const tel = await page.evaluate(() => [...document.querySelectorAll('a[href^="tel:"]')].map((a) => a.getAttribute("href").replace(/\D/g, "")).filter((d) => !/^1?212863/.test(d)).length);
  assert.ok(tel >= 1, "tenant phone from the description");
  assert.deepEqual(errors, []);
  console.log("PASS job card pages: building → dates → HPD's pages 2-4 small; tap = whole screen, tap = closed; tenant phone from the end of the description");
} finally {
  await browser.close();
}
