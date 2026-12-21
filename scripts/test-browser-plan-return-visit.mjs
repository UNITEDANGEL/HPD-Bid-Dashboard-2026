// 🛣 Idea (auto upgrade 21 Dec), at iPhone size: a job with a 📅 return visit still waiting for his after photos is added
// as a stop by "Plan 5 jobs near me" (even far from the phone, whatever its job date) and says why
// ("📅 Return visit: 1 place waiting · 4 days"); the other stops don't say return visit. Status server faked.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block", permissions: ["geolocation"], geolocation: { latitude: 40.7282, longitude: -73.7949 } });
  await routePrivate(c);
  const all = await (await fetch(`${baseUrl}/data/COA_Fetcher_2026.json`)).json();
  // A far Bronx job, so only the return visit can put it on a Queens route.
  const placed = all.filter((j) => Number(j.Latitude) > 40.8 && Number(j.Longitude) && /^E[A-Z]\d+$/.test(String(j.OMO || "")) && !String(j.WorkflowStatus || j.Status || "").trim());
  const JOB = placed[0].OMO;
  const sent = new Date(Date.now() - 4 * 86400000 - 3600000).toISOString();
  await c.route("**/data/sent_paperwork.json*", (r) => r.fulfill({ json: { jobs: {} } }));
  await c.route("**/data/hpd_job_status.json*", (r) => r.fulfill({ json: { jobs: {} } }));
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }));
  await c.addInitScript(([job, at]) => { try { localStorage.setItem("hpd-job-workflow-overrides-v2", JSON.stringify({ [job]: { ReturnVisitAt: at, ReturnVisitPlaces: "Public hall" } })); } catch { /* */ } }, [JOB, sent]);
  const page = await c.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?view=all&map=1&fieldFlowTest=1`, { waitUntil: "load", timeout: 180000 });
  await page.waitForFunction(() => document.querySelectorAll(".leaflet-marker-icon, .fc-pin").length > 3, null, { timeout: 120000 });
  await page.waitForTimeout(3000);
  while (await page.locator('[data-hpd-smoke="fc-critical-snooze"]').count()) await page.locator('[data-hpd-smoke="fc-critical-snooze"]').click();
  await page.locator(".fc-reveal-controls").dispatchEvent("click");
  await page.getByRole("button", { name: "Plan my day" }).click();
  await page.getByRole("button", { name: "Plan 5 jobs near me" }).click();
  const stops = page.locator(".plan-my-day__results article");
  await stops.first().waitFor({ timeout: 20000 });
  const texts = await stops.allInnerTexts();
  const reasons = (await stops.locator("em").allInnerTexts()).map((t) => t.replace(/^Why AI selected it:\s*/, "").trim());
  const at = texts.findIndex((t) => t.includes(JOB));
  assert.ok(at >= 0, `return visit job ${JOB} is a stop: ${JSON.stringify(reasons)}`);
  assert.equal(reasons[at], "📅 Return visit: 1 place waiting · 4 days");
  assert.equal(reasons.filter((r) => r.startsWith("📅 Return visit")).length, 1, `only that job says return visit: ${JSON.stringify(reasons)}`);
  assert.deepEqual(errors, []);
  console.log(`PASS plan return visit: ${JOB} stop ${at + 1}, ${JSON.stringify(reasons)}`);
} finally {
  await browser.close();
}
