// 📍 Idea (auto upgrade 22 Dec), at iPhone size: a 📅 return visit within a mile of another of today's stops is put
// right after the closest stop by "Plan 5 jobs near me" (not at the top of the route), and says so
// ("· next to the stop before"). First plan without it to find a job near a stop, then plan again with the return visit.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const ORIGIN = { latitude: 40.7282, longitude: -73.7949 };
const miles = (a, b) => {
  const r = (d) => (d * Math.PI) / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 2 * 3958.7613 * Math.asin(Math.sqrt(h));
};
const all = await (await fetch(`${baseUrl}/data/COA_Fetcher_2026.json`)).json();
const where = new Map(all.filter((j) => Number(j.Latitude) && Number(j.Longitude)).map((j) => [String(j.OMO), { lat: Number(j.Latitude), lng: Number(j.Longitude) }]));

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
async function plan(returnVisit) {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block", permissions: ["geolocation"], geolocation: ORIGIN });
  await routePrivate(c);
  await c.route("**/data/sent_paperwork.json*", (r) => r.fulfill({ json: { jobs: {} } }));
  await c.route("**/data/hpd_job_status.json*", (r) => r.fulfill({ json: { jobs: {} } }));
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }));
  if (returnVisit) {
    const sent = new Date(Date.now() - 2 * 86400000 - 3600000).toISOString();
    await c.addInitScript(([job, at]) => { try { localStorage.setItem("hpd-job-workflow-overrides-v2", JSON.stringify({ [job]: { ReturnVisitAt: at, ReturnVisitPlaces: "Public hall" } })); } catch { /* */ } }, [returnVisit, sent]);
  }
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
  const ids = texts.map((t) => [...where.keys()].find((id) => t.includes(id)) || "");
  await c.close();
  assert.deepEqual(errors, []);
  return { ids, reasons };
}

try {
  const first = await plan(null);
  // An open job, not on the route, within a mile of one of the first 3 stops.
  const near = first.ids.slice(0, 3).filter(Boolean);
  const pick = all.find((j) => /^E[A-Z]\d+$/.test(String(j.OMO || "")) && !String(j.WorkflowStatus || j.Status || "").trim()
    && where.has(String(j.OMO)) && !first.ids.includes(String(j.OMO))
    && near.some((id) => miles(where.get(id), where.get(String(j.OMO))) <= 0.8));
  assert.ok(pick, `a job near the first stops ${JSON.stringify(first.ids)}`);
  const JOB = String(pick.OMO);
  const second = await plan(JOB);
  const at = second.ids.indexOf(JOB);
  assert.ok(at > 0, `return visit ${JOB} is a stop after another one: ${JSON.stringify(second)}`);
  const others = second.ids.filter((id, i) => i !== at && id && !second.reasons[i].startsWith("📅"));
  const closest = others.reduce((b, id) => (miles(where.get(id), where.get(JOB)) < miles(where.get(b), where.get(JOB)) ? id : b));
  assert.ok(miles(where.get(closest), where.get(JOB)) <= 1, "a stop within a mile");
  assert.equal(second.ids[at - 1], closest, `right after its closest stop: ${JSON.stringify(second)}`);
  assert.match(second.reasons[at], /^📅 Return visit: 1 place waiting · 2 days · next to the stop before \((same block|\d\.\d mi)\)$/);
  console.log(`PASS plan return visit near: ${JOB} stop ${at + 1} after ${closest}, ${JSON.stringify(second.reasons)}`);
} finally {
  await browser.close();
}
