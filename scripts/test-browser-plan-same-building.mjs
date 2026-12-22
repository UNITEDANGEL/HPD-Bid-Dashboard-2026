// 🏢 Idea (auto upgrade 22 Dec), at iPhone size: a 📅 return visit in the same building as another of today's stops
// shows as ONE stop in Plan my day: right under that stop, with the same stop number and "🏢 Same building as …".
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const ORIGIN = { latitude: 40.7282, longitude: -73.7949 };
const all = await (await fetch(`${baseUrl}/data/COA_Fetcher_2026.json`)).json();
const open = (j) => /^E[A-Z]\d+$/.test(String(j.OMO || "")) && !String(j.WorkflowStatus || j.Status || "").trim() && Number(j.Latitude) && Number(j.Longitude);
const spots = new Map();
for (const j of all.filter(open)) { const k = `${Number(j.Latitude).toFixed(6)},${Number(j.Longitude).toFixed(6)}`; spots.set(k, [...(spots.get(k) || []), String(j.OMO)]); }
const pair = [...spots.values()].find((ids) => ids.length >= 2);
assert.ok(pair, "two open jobs in the same building");
const [HOST, VISIT] = pair;

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block", permissions: ["geolocation"], geolocation: ORIGIN });
  await routePrivate(c);
  await c.route("**/data/sent_paperwork.json*", (r) => r.fulfill({ json: { jobs: {} } }));
  await c.route("**/data/hpd_job_status.json*", (r) => r.fulfill({ json: { jobs: {} } }));
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }));
  const sent = new Date(Date.now() - 2 * 86400000 - 3600000).toISOString();
  await c.addInitScript(([job, at]) => { try { localStorage.setItem("hpd-job-workflow-overrides-v2", JSON.stringify({ [job]: { ReturnVisitAt: at, ReturnVisitPlaces: "Public hall" } })); } catch { /* */ } }, [VISIT, sent]);
  const page = await c.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?view=all&map=1&fieldFlowTest=1`, { waitUntil: "load", timeout: 180000 });
  await page.waitForFunction(() => document.querySelectorAll(".leaflet-marker-icon, .fc-pin").length > 3, null, { timeout: 120000 });
  await page.waitForTimeout(3000);
  while (await page.locator('[data-hpd-smoke="fc-critical-snooze"]').count()) await page.locator('[data-hpd-smoke="fc-critical-snooze"]').click();
  await page.locator(".fc-reveal-controls").dispatchEvent("click");
  await page.getByRole("button", { name: "Plan my day" }).click();
  await page.locator(".plan-my-day__composer textarea").fill(`Plan 5 jobs near me, include ${HOST}`);
  await page.locator(".plan-my-day__composer button[type=submit]").click();
  const stops = page.locator(".plan-my-day__results article");
  await stops.first().waitFor({ timeout: 20000 });
  const texts = await stops.allInnerTexts();
  const at = texts.findIndex((t) => t.includes(VISIT));
  assert.ok(at > 0 && texts[at - 1].includes(HOST), `${VISIT} right under ${HOST}: ${JSON.stringify(texts.map((t) => t.slice(0, 40)))}`);
  const card = stops.nth(at);
  assert.equal(await card.getAttribute("data-hpd-smoke"), "plan-same-building");
  assert.equal((await card.locator('[data-hpd-smoke="plan-same-building-note"]').innerText()).trim(), `🏢 Same building as ${HOST}: one stop, park once`);
  const nums = await stops.locator(".plan-my-day__select b").allInnerTexts();
  assert.equal(nums[at], nums[at - 1], `same stop number: ${JSON.stringify(nums)}`);
  assert.equal(new Set(nums).size, nums.length - 1, `only that pair shares a number: ${JSON.stringify(nums)}`);
  assert.match(await card.locator("em").innerText(), new RegExp(`same building as ${HOST}: one stop$`));
  // Large, readable note on the dark card.
  const note = await card.locator('[data-hpd-smoke="plan-same-building-note"]').evaluate((el) => ({ size: parseFloat(getComputedStyle(el).fontSize), color: getComputedStyle(el).color }));
  assert.ok(note.size >= 16, `note size ${note.size}`);
  if (process.env.SHOT) await card.screenshot({ path: process.env.SHOT });
  assert.deepEqual(errors, []);
  console.log(`PASS plan same building: ${VISIT} joined under ${HOST} as stop ${nums[at]} (${JSON.stringify(nums)})`);
  await c.close();
} finally {
  await browser.close();
}
