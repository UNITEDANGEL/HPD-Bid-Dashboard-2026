// 🚫 No bid while reading HPD's description (owner, 1 Dec: "I should be able to send the no bid on the work description
// page as I'm reading it, that will save time and I can go to the next bid"), at iPhone size. Two bids due the same day:
// A's page opens → 🚫 No bid → a reason → the NO BID fax: the first tap only asks, the second sends (HumbleFax faked) →
// B opens by itself. Nothing real is faxed.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";
import { openBidList } from "./bids-test-helpers.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const fetched = await (await fetch(`${baseUrl}/data/upcoming_bids.json`)).json();
const tomorrow = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() + 86400000));
const usable = fetched.bids.filter((b) => b.itbFile && Number.isFinite(b.lat) && !b.lead).slice(0, 2);
assert.equal(usable.length, 2, "two invitations with their pages");
const [A, B] = usable.map((b, i) => ({ ...b, bidDue: tomorrow, bidDueTime: `${9 + i}:00 AM` }));
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await routePrivate(context);
  await context.addInitScript(() => { try { if (!sessionStorage.getItem("walk-set")) { localStorage.setItem("hpd-bid-walk", "on"); sessionStorage.setItem("walk-set", "1"); } } catch { /* private mode */ } });
  await context.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => (r.request().method() === "POST" ? r.fulfill({ json: { ok: true } }) : r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } })));
  await context.route(/\/data\/upcoming_bids\.json/, (r) => r.fulfill({ json: { ...fetched, bids: [A, B] } }));
  await context.route(/geosearch\.planninglabs\.nyc|data\.cityofnewyork\.us/, (r) => r.fulfill({ status: 503, body: "" }));
  const faxes = [];
  await context.route(/\/api\/drive\/fax-bid/, (r) => { faxes.push(r.request().url()); return r.fulfill({ json: { ok: true, sent: true, id: "FAX1", to: "HPD", sentAt: new Date().toISOString() } }); });
  await context.route(/\/api\/drive\/fax-status/, (r) => r.fulfill({ json: { status: "sending" } }));
  const page = await context.newPage();
  page.setDefaultTimeout(60000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?bids=1`, { waitUntil: "load", timeout: 180000 });
  await page.waitForFunction(() => document.querySelectorAll(".fc-bid-pin").length > 0, null, { timeout: 60000 });
  const later = page.locator('[data-hpd-smoke="fc-bids-welcome-later"]');
  await later.waitFor({ timeout: 4000 }).then(() => later.click()).catch(() => {});
  await openBidList(page);
  await page.locator('[data-hpd-smoke="fc-bid-row"]', { hasText: A.omo }).waitFor({ state: "visible", timeout: 15000 });
  const full = page.locator('[data-hpd-smoke="fc-itb-full"]');
  const sheetOmo = async () => (await page.locator('[data-hpd-smoke="fc-bid-sheet"] header strong').innerText()).trim();

  await page.locator('[data-hpd-smoke="fc-bid-row"]', { hasText: A.omo }).click();
  await full.waitFor({ timeout: 30000 });
  assert.equal(await sheetOmo(), A.omo);
  // On HPD's page: 🚫 No bid next to Skip and Price it.
  const btn = full.locator('[data-hpd-smoke="fc-itb-nobid-btn"]');
  assert.match(await btn.innerText(), /No bid/);
  await btn.click();
  const box = full.locator('[data-hpd-smoke="fc-itb-nobid"]');
  await box.locator('[data-hpd-smoke="fc-nobid-reason"]', { hasText: "Too far" }).click();
  await box.locator('[data-hpd-smoke="fc-nobid-set"]').waitFor({ timeout: 15000 });
  const fax = box.locator('[data-hpd-smoke="fc-nobid-fax"]');
  await page.waitForFunction(() => { const b = document.querySelector('[data-hpd-smoke="fc-itb-nobid"] [data-hpd-smoke="fc-nobid-fax"]'); return b && !b.disabled; }, null, { timeout: 30000 });
  await fax.click();
  await page.waitForTimeout(500);
  assert.equal(faxes.length, 0, "the first tap only asks (two taps to send to HPD)");
  await fax.click();
  await page.waitForFunction(() => true);
  for (let i = 0; i < 40 && !faxes.length; i++) await page.waitForTimeout(250);
  assert.equal(faxes.length, 1, "the second tap sends the NO BID fax");
  // On to the next bid by itself.
  await page.locator('[data-hpd-smoke="fc-bid-arriving"]', { hasText: B.omo }).waitFor({ timeout: 15000 });
  await full.waitFor({ timeout: 30000 });
  assert.equal(await sheetOmo(), B.omo);
  assert.equal(await full.locator('[data-hpd-smoke="fc-itb-nobid"]').count(), 0, "B's page opens with the No-bid box closed");
  assert.deepEqual(errors, []);
  console.log(`PASS 🚫 no bid while reading: ${A.omo} marked "Too far" and its NO BID faxed from HPD's page (2 taps), then ${B.omo} opened by itself`);
} finally {
  await browser.close();
}
