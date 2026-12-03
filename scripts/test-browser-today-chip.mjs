// 🏆 Today button (owner, 3 Dec: "I should be able to see that confirmation that I won for that day on the screen ...
// today's award, how many jobs we've done today, everything on a little button"). A job HPD awarded today: the button
// glows "🏆 Won 1", the list opens by itself once ("🎉 You won 1 job today · $500", the job, closed today, bids sent);
// ✕ closes it, a reload doesn't open it again, a tap does, and the job opens from the list. No award today: "📊 Today".
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const day = (n) => new Date(Date.now() + n * 86400000).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "2-digit", day: "2-digit", year: "2-digit" });
const job = (OMO, award, due) => ({ OMO, AwardDate: day(award), WorkCompletionDate: day(due), JobDescription: "PAINT THE BEDROOM", AwardAmount: "500", BuildingAddress: `${OMO.slice(-1)} Test Ave., 10472`, Latitude: 40.82, Longitude: -73.88 });
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
async function open(rows) {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await routePrivate(c);
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }));
  await c.route("**/data/COA_Fetcher_2026.json*", (r) => r.fulfill({ json: rows }));
  const page = await c.newPage();
  page.setDefaultTimeout(60000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  return { c, page, errors };
}
async function load(page) {
  await page.goto(`${baseUrl}/map/?view=all&map=1`, { waitUntil: "load", timeout: 180000 });
  await page.locator('[data-hpd-smoke="fc-today-chip"]').waitFor({ timeout: 90000 });
  for (const ok of await page.locator('[data-hpd-smoke="fc-hpd-ping-ok"]').all()) await ok.click().catch(() => {});
}
try {
  let { c, page, errors } = await open([job("ZZ00001", 0, 20), job("ZZ00002", -9, 5)]);
  await load(page);
  const chip = page.locator('[data-hpd-smoke="fc-today-chip"]');
  await page.waitForFunction(() => /Won 1/.test(document.querySelector('[data-hpd-smoke="fc-today-chip"]')?.textContent || ""), null, { timeout: 30000 });
  assert.match(await chip.getAttribute("class"), /is-won/, "glows on a day you won");
  const pop = page.locator('[data-hpd-smoke="fc-today-pop"]');
  await pop.waitFor({ timeout: 10000 });
  assert.match(await pop.locator('[data-hpd-smoke="fc-today-won"]').innerText(), /You won 1 job today · \$500/);
  const text = await pop.innerText();
  assert.match(text, /ZZ00001 · 1 Test Ave\./);
  assert.doesNotMatch(text, /ZZ00002/, "only today's award");
  assert.match(text, /Closed today:/);
  assert.match(text, /Bids sent today: \d+/);
  const box = await pop.boundingBox();
  assert.ok(box && box.x >= 0 && box.x + box.width <= 390, "fits the iPhone");
  await pop.locator('[data-hpd-smoke="fc-today-close"]').click();
  await pop.waitFor({ state: "detached", timeout: 5000 });
  // Shown once a day: a reload keeps it closed; a tap opens it; the job opens from the list.
  await load(page);
  await page.waitForTimeout(2500);
  assert.equal(await pop.count(), 0, "not again after a reload");
  await chip.click();
  await pop.waitFor({ timeout: 5000 });
  await pop.locator("li button").first().click();
  await page.locator("#fc-job-card").waitFor({ timeout: 20000 });
  assert.match(await page.locator("#fc-job-card").innerText(), /ZZ00001/);
  assert.deepEqual(errors, []);
  await c.close();
  // No award today: a plain Today button, nothing opens by itself.
  ({ c, page, errors } = await open([job("ZZ00002", -9, 5)]));
  await load(page);
  await page.waitForTimeout(2500);
  assert.match(await page.locator('[data-hpd-smoke="fc-today-chip"]').innerText(), /Today/);
  assert.equal(await page.locator('[data-hpd-smoke="fc-today-pop"]').count(), 0);
  await page.locator('[data-hpd-smoke="fc-today-chip"]').click();
  assert.match(await page.locator('[data-hpd-smoke="fc-today-pop"]').innerText(), /No new award today yet/);
  assert.deepEqual(errors, []);
  await c.close();
  console.log("PASS Today button: 🏆 Won 1 glows, '🎉 You won 1 job today · $500' opens once, ✕ closes, reload stays closed, tap reopens, the job opens; no award = 📊 Today");
} finally {
  await browser.close();
}
