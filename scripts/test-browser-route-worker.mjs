// 👷 18 Dec (owner: "send the jobs to the worker, much quicker"): Today's route has one button that sends all of the
// route's open jobs to the worker as ONE link (each job with its own upload pass). The share sheet is faked here.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block", permissions: ["geolocation"], geolocation: { latitude: 40.7282, longitude: -73.7949 } });
  await routePrivate(c);
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }));
  let tickets = 0;
  await c.route(/\/api\/drive\/worker-ticket$/, (r) => { tickets++; return r.fulfill({ json: { pass: `1a${tickets}.ABCDEFGHIJKLMNOPQRSTUV` } }); });
  await c.route(/router\.project-osrm\.org/, (r) => r.fulfill({ status: 503, body: "" }));
  await c.addInitScript(() => { window.__shared = []; navigator.share = async (d) => { window.__shared.push(d); }; });
  const page = await c.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?view=all&map=1&fieldFlowTest=1`, { waitUntil: "load", timeout: 180000 });
  await page.waitForFunction(() => document.querySelectorAll(".leaflet-marker-icon, .fc-pin").length > 3, null, { timeout: 120000 });
  while (await page.locator('[data-hpd-smoke="fc-critical-snooze"]').count()) await page.locator('[data-hpd-smoke="fc-critical-snooze"]').click();
  await page.locator('[data-hpd-smoke="fc-more-open"]').click();
  await page.locator('[data-hpd-smoke="fc-route-open"]').click();
  const send = page.locator('[data-hpd-smoke="fc-route-worker"]');
  await send.waitFor({ timeout: 60000 });
  const n = Number((await send.innerText()).match(/Send these (\d+) job/)?.[1] || 0);
  assert.ok(n >= 1, await send.innerText());
  await send.click();
  await page.waitForFunction(() => window.__shared.length === 1, null, { timeout: 30000 });
  const shared = await page.evaluate(() => window.__shared[0]);
  assert.match(shared.text, new RegExp(`^Your HPD jobs \\(${n}\\): `));
  const link = shared.text.match(/https?:\/\/\S+\/worker\/#w=\S+/)?.[0] || "";
  assert.ok(link, shared.text);
  assert.equal(decodeURIComponent(link.split("#w=")[1]).split("~").length, n, "one link with every route job");
  assert.equal(tickets, n, "a pass for each job");
  await page.locator('[data-hpd-smoke="fc-route-worker-msg"]').waitFor({ timeout: 5000 });
  assert.match(await page.locator('[data-hpd-smoke="fc-route-worker-msg"]').innerText(), new RegExp(`Sent: one link with ${n} jobs?`));
  assert.deepEqual(errors, []);
  console.log(`PASS route → worker: one tap sends the route's ${n} jobs as one link with a pass each`);
} finally {
  await browser.close();
}
