// 🏢 Auto upgrade 22 Dec ("Both jobs in one stop on his phone"), at iPhone size: two open jobs in the same building sit
// together in one box on the worker's list, count as one stop on the route, and a finished job stays out of the box.
import assert from "node:assert/strict";
import { chromium } from "playwright";
const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const PASS = "1a2.ABCDEFGHIJKLMNOPQRSTUV";
const row = (OMO, BuildingAddress, Latitude, Longitude) => ({ OMO, BuildingAddress, Latitude, Longitude, JobDescription: "REPAIR THE CEILING AT THE BATHROOM.", WorkCompletionDate: "2027-01-10" });
const rows = [
  row("EQ15311", "1207 1 AVENUE, NEW YORK, 10065", 40.7640, -73.9590),
  row("EQ15312", "50 MAPLE STREET, BROOKLYN, 11225", 40.6610, -73.9610),
  row("EQ15313", "1207 1 AVE, NEW YORK, 10065", 40.7640, -73.9590),
  row("EQ15314", "1209 1 AVENUE, NEW YORK, 10065", 40.7641, -73.9590), // next door: another stop
];
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block", permissions: ["geolocation"], geolocation: { latitude: 40.70, longitude: -73.96 } });
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides: {} } }));
  await c.route(/\/api\/drive\//, (r) => r.fulfill({ json: { messages: [], files: [] } }));
  await c.route(/\/data\/COA_Fetcher_2026\.json/, (r) => r.fulfill({ json: rows }));
  const page = await c.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const open = async () => {
    await page.goto(`${baseUrl}/worker/#w=${rows.map((r) => `${r.OMO}.${PASS}`).join("~")}`, { waitUntil: "load" });
    await page.reload({ waitUntil: "load" });
    await page.waitForFunction(() => /MAPLE/.test(document.querySelector('[data-hpd-smoke="worker-list"]')?.textContent || ""), null, { timeout: 30000 });
  };
  const jobs = (scope) => scope.locator('[data-hpd-smoke="worker-list-job"]').evaluateAll((els) => els.map((e) => e.dataset.job));
  await open();
  const box = page.locator('[data-hpd-smoke="worker-same-building"]');
  assert.equal(await box.count(), 1, "one box");
  assert.deepEqual(await jobs(box), ["EQ15311", "EQ15313"], "both jobs of the building, not the one next door");
  assert.deepEqual((await jobs(page)).sort(), rows.map((r) => r.OMO), "every job is still on the list, once");
  const note = box.locator('[data-hpd-smoke="worker-same-building-note"]');
  assert.equal((await note.innerText()).trim(), "🏢 Same building: 2 jobs, one stop");
  assert.match(await box.innerText(), /Do them all before you leave\./);
  assert.ok(await note.evaluate((el) => parseFloat(getComputedStyle(el).fontSize)) >= 18, "large text");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "fits the phone");
  // In order: the pair has one stop number, and the route goes to the building once (3 stops for 4 jobs).
  await page.locator('[data-hpd-smoke="worker-day-order"]').click();
  await page.locator('[data-hpd-smoke="worker-day-route"]').waitFor({ timeout: 15000 });
  const nums = await box.locator('[data-hpd-smoke="worker-day-dist"]').evaluateAll((els) => els.map((e) => parseInt(e.textContent, 10)));
  assert.equal(nums.length, 2); assert.equal(nums[0], nums[1], "same stop number");
  const route = page.locator('[data-hpd-smoke="worker-day-route"]');
  assert.match(await route.innerText(), /\(3 stops\)/);
  const u = new URL(await route.getAttribute("href"));
  const places = [...(u.searchParams.get("waypoints") || "").split("|"), u.searchParams.get("destination")];
  assert.equal(places.length, 3); assert.equal(places.filter((p) => /^1207 /.test(p)).length, 1, "the building once");
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, fullPage: true });
  // Español.
  await page.locator('[data-hpd-smoke="worker-lang"]').click();
  await page.waitForFunction(() => /Mismo edificio: 2 trabajos, una parada/.test(document.querySelector('[data-hpd-smoke="worker-same-building-note"]')?.textContent || ""), null, { timeout: 5000 });
  await page.locator('[data-hpd-smoke="worker-lang"]').click();
  // A tap still opens the job.
  await box.locator('[data-job="EQ15313"]').click();
  await page.locator('[data-hpd-smoke="worker-job"]').waitFor({ timeout: 30000 });
  assert.equal(await page.locator('[data-hpd-smoke="worker-id"]').innerText(), "EQ15313");
  // One of the two finished: no box any more.
  await open();
  await page.evaluate(() => { const k = "hpd-worker-EQ15313"; localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k) || "{}"), finished: true })); });
  await open();
  assert.match(await page.locator('[data-hpd-smoke="worker-list-job"][data-job="EQ15313"]').innerText(), /✅/, "finished one is marked");
  assert.equal(await box.count(), 0, "a finished job is not part of the stop");
  assert.deepEqual(errors, []);
  console.log("PASS worker same building: 2 jobs in one box, one stop on the route");
} finally {
  await browser.close();
}
