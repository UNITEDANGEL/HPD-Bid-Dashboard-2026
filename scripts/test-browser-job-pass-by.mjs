// 🚗 Passing a job (owner, 3 Dec: "when I'm passing by the job ... don't ask me to start the job, ask me to start the visit
// and if I click start the visit, automatically open the navigation"). At iPhone size on real data: the phone drives
// toward a to-do job (not on today's route): ~0.4 mi away, then ~0.15 mi -> "🚗 You're passing <job> · Start the visit?";
// 🧭 Start the visit is a Waze link to the job, saves "On the way" and opens the job. Standing still never asks. Once a day.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const data = await (await fetch(`${baseUrl}/data/COA_Fetcher_2026.json`)).json();
  const rows = Array.isArray(data) ? data : data.jobs || [];
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block", geolocation: { latitude: 40.6, longitude: -74.3, accuracy: 20 }, permissions: ["geolocation"] });
  await routePrivate(c);
  const posts = [];
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => { if (r.request().method() === "POST") { posts.push(r.request().postData() || ""); return r.fulfill({ json: { ok: true } }); } return r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }); });
  const page = await c.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?view=all&map=1`, { waitUntil: "load", timeout: 180000 });
  await page.waitForFunction(() => document.querySelectorAll(".leaflet-marker-icon, .fc-pin").length > 3, null, { timeout: 120000 });
  await page.locator('[data-hpd-smoke="fc-jobs-open"]').click();
  const ids = await page.locator('[data-hpd-smoke="fc-jobs-row"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-omo")));
  await page.locator('[data-hpd-smoke="fc-jobs-close"]').click();
  // A to-do job with a location whose neighbours are at least half a mile away (so the nearest one is this job).
  // Not one HPD closed or already sent: the app doesn't ask to visit those.
  const [hpd, asked, sent] = await Promise.all(["hpd_job_status", "hpd_requests", "sent_paperwork"].map(async (f) => (await (await fetch(`${baseUrl}/data/${f}.json`)).json()).jobs));
  const over = (id) => hpd[id]?.closedReason || asked[id]?.closedAt || sent[id];
  const located = rows.filter((j) => Number(j.Latitude) && Number(j.Longitude));
  const mi = (a, b) => Math.hypot((Number(a.Latitude) - Number(b.Latitude)) * 69, (Number(a.Longitude) - Number(b.Longitude)) * 52.5);
  const job = ids.map((id) => rows.find((j) => j.OMO === id)).find((j) => j && !over(j.OMO) && Number(j.Latitude) && located.every((o) => o.OMO === j.OMO || mi(o, j) > 0.6));
  assert.ok(job, "a to-do job on its own");
  const at = (miles) => ({ latitude: Number(job.Latitude) + miles / 69, longitude: Number(job.Longitude), accuracy: 20 });
  // Standing still a quarter mile away: no question.
  // (The map is closed while the phone "moves" there: with it open, that jump is a drive past the job, the question comes
  // once a day, and the reload would lose it.)
  await page.goto("about:blank");
  await c.setGeolocation(at(0.2));
  await page.goto(`${baseUrl}/map/?view=all&map=1`, { waitUntil: "load", timeout: 180000 });
  await page.waitForFunction(() => document.querySelectorAll(".leaflet-marker-icon, .fc-pin").length > 3, null, { timeout: 120000 });
  await page.waitForTimeout(5000);
  assert.equal(await page.locator('[data-hpd-smoke="fc-pass-by"]').count(), 0, "standing still: not asked");
  // Driving: 0.4 mi, then 0.15 mi.
  await c.setGeolocation(at(0.6));
  await page.waitForFunction((id) => ![...document.querySelectorAll(".fc-label-marker.is-glow-near")].some((m) => (m.getAttribute("title") || "").startsWith(id)), job.OMO, { timeout: 20000 });
  await c.setGeolocation(at(0.15));
  const card = page.locator('[data-hpd-smoke="fc-pass-by"]');
  await card.waitFor({ timeout: 30000 });
  const said = await card.innerText();
  assert.match(said, /passing [A-Z]{2}\d{5}[\s\S]*Start the visit/);
  const passed = said.match(/passing ([A-Z]{2}\d{5})/)[1];
  const go = card.locator('[data-hpd-smoke="fc-pass-go"]');
  assert.match(await go.getAttribute("href"), /waze\.com/);
  await page.evaluate(() => document.querySelector('[data-hpd-smoke="fc-pass-go"]').addEventListener("click", (e) => e.preventDefault()));
  await go.click();
  await page.locator("#fc-job-card").waitFor({ timeout: 20000 });
  assert.match(await page.locator("#fc-job-card").innerText(), new RegExp(passed));
  const saved = await page.evaluate((id) => JSON.parse(localStorage.getItem("hpd-job-workflow-overrides-v2") || "{}")[id] || {}, passed);
  assert.ok(saved.TravelStartedAt, "On the way saved");
  assert.equal(await card.count(), 0);
  assert.deepEqual(errors, []);
  console.log(`PASS passing by: standing still not asked; driving past ${passed} -> 'Start the visit?' -> Waze link, On the way saved, job opened`);
} finally {
  await browser.close();
}
