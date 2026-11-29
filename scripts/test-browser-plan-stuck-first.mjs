// 🗺 Stuck jobs first in Plan my day (plan, 28 Nov), at iPhone size: an awarded job whose Before photos reached the job
// 5 days ago with no After is the first stop of "Plan 5 jobs near me" (even far from the phone), and says why
// ("⏳ Stuck 5 days: get the After photos"); a job with its After photos is not marked stuck. Status server faked.
// 📷 Ask for After from Plan my day (29 Nov): only the stuck stop has the "Ask worker for the After photo" button, and
// it shares a note with the job number and no tenant name or phone.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block", permissions: ["geolocation"], geolocation: { latitude: 40.7282, longitude: -73.7949 } });
  await routePrivate(c);
  const all = await (await fetch(`${baseUrl}/data/COA_Fetcher_2026.json`)).json();
  // A Bronx / far job for the stuck one, so only the stuck boost can put it first.
  const placed = all.filter((j) => Number(j.Latitude) > 40.8 && Number(j.Longitude) && /^E[A-Z]\d+$/.test(String(j.OMO || "")) && !String(j.WorkflowStatus || j.Status || "").trim());
  const [stuck, done] = placed.slice(0, 2).map((j) => j.OMO);
  const fiveDaysAgo = new Date(Date.now() - 5 * 86400000 - 3600000).toISOString();
  const overrides = { [stuck]: { OMO: stuck, BeforePhotoCount: 3, BeforePhotoAt: fiveDaysAgo }, [done]: { OMO: done, BeforePhotoCount: 2, AfterPhotoCount: 2, BeforePhotoAt: fiveDaysAgo } };
  await c.route("**/data/sent_paperwork.json*", (r) => r.fulfill({ json: { jobs: {} } }));
  await c.route("**/data/hpd_job_status.json*", (r) => r.fulfill({ json: { jobs: {} } }));
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides, accepted: [] } }));
  await c.addInitScript(() => { window.__shared = []; navigator.share = async (d) => { window.__shared.push(d); }; });
  const page = await c.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?view=all&map=1&fieldFlowTest=1`, { waitUntil: "load", timeout: 180000 });
  await page.waitForFunction(() => document.querySelectorAll(".leaflet-marker-icon, .fc-pin").length > 3, null, { timeout: 120000 });
  while (await page.locator('[data-hpd-smoke="fc-critical-snooze"]').count()) await page.locator('[data-hpd-smoke="fc-critical-snooze"]').click();
  await page.locator(".fc-reveal-controls").dispatchEvent("click");
  await page.getByRole("button", { name: "Plan my day" }).click();
  await page.getByRole("button", { name: "Plan 5 jobs near me" }).click();
  const stops = page.locator(".plan-my-day__results article");
  await stops.first().waitFor({ timeout: 20000 });
  const reasons = (await stops.locator("em").allInnerTexts()).map((t) => t.replace(/^Why AI selected it:\s*/, "").trim());
  const first = await stops.first().innerText();
  assert.ok(first.includes(stuck), `stuck job ${stuck} is the first stop: ${first.slice(0, 200)}`);
  assert.equal(reasons[0], "⏳ Stuck 5 days: get the After photos");
  assert.equal(reasons.filter((r) => r.startsWith("⏳ Stuck")).length, 1, `only the stuck job is marked stuck: ${JSON.stringify(reasons)}`);
  const ask = page.locator('[data-hpd-smoke="plan-stuck-ask-after"]');
  assert.equal(await ask.count(), 1, "one Ask for After button, on the stuck stop");
  assert.equal(await ask.getAttribute("data-omo"), stuck);
  assert.ok((await stops.first().locator('[data-hpd-smoke="plan-stuck-ask-after"]').count()) === 1, "button is on the first (stuck) stop");
  await ask.click();
  await page.locator('[data-hpd-smoke="plan-stuck-ask-after-note"]').waitFor({ timeout: 5000 });
  assert.match(await page.locator('[data-hpd-smoke="plan-stuck-ask-after-note"]').innerText(), /Asked for .* After photos ✓/);
  const shared = await page.evaluate(() => window.__shared);
  assert.equal(shared.length, 1);
  assert.ok(shared[0].text.startsWith(`Job ${stuck}`), shared[0].text);
  assert.match(shared[0].text, /no After photos yet/);
  assert.doesNotMatch(shared[0].text, /\(\d{3}\)|\d{3}-\d{3}-\d{4}/, "no phone numbers in the note");
  assert.deepEqual(errors, []);
  console.log(`PASS plan stuck first: ${stuck} first, ${JSON.stringify(reasons)}`);
} finally {
  await browser.close();
}
