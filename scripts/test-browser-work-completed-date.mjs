// Work completed on a past day (owner, 30 Nov, ER03886: "if I'm picking 9/14/26 that means that's when the job was
// started and it was finished ... let me pick the dates") at iPhone size: a job with an older "work started" saved for
// today is closed as Work completed on a past day from the job card; the start is saved as that day too, and the
// paperwork opens with that day as both Work Started and Work Completed. Status server faked.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const JOB = "EQ15239";
const nyDay = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(d);
const PAST = nyDay(new Date(Date.now() - 9 * 86400000));
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await routePrivate(c);
  // An older start saved for today (a "work started" tap), the way ER03886 had a start that wasn't the day picked.
  const stale = new Date().toISOString();
  const overrides = { [JOB]: { OMO: JOB, ActualWorkStartDate: stale, actualWorkStartDate: stale } };
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => (r.request().method() === "POST" ? r.fulfill({ json: { ok: true } }) : r.fulfill({ json: { ok: true, overrides, accepted: [] } })));
  const page = await c.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?view=all&map=1`, { waitUntil: "load", timeout: 180000 });
  await page.waitForFunction(() => document.querySelectorAll(".leaflet-marker-icon, .fc-pin").length > 3, null, { timeout: 120000 });
  while (await page.locator('[data-hpd-smoke="fc-critical-snooze"]').count()) await page.locator('[data-hpd-smoke="fc-critical-snooze"]').click();
  await page.locator('[data-hpd-smoke="fc-jobs-open"]').click();
  await page.locator('[data-hpd-smoke="fc-jobs-search"]').fill(JOB);
  await page.locator(`[data-hpd-smoke="fc-jobs-row"][data-omo="${JOB}"] button`).first().click();
  await page.locator("#fc-job-card").waitFor({ timeout: 20000 });
  const box = page.locator('[data-hpd-smoke="jc-affidavit-only"]');
  await box.waitFor({ timeout: 20000 });
  await page.locator('[data-hpd-smoke="jc-affidavit-work_completed"]').click();
  const date = box.locator('[data-hpd-smoke="jc-outcome-date"]');
  await date.waitFor({ timeout: 5000 });
  await date.fill(PAST);
  await box.locator('[data-hpd-smoke="jc-step-save-outcome"]').click();
  await page.waitForFunction((j) => (JSON.parse(localStorage.getItem("hpd-job-workflow-overrides-v2") || "{}")[j] || {}).FieldOutcome === "WORK_COMPLETED", JOB, { timeout: 10000 });
  const saved = await page.evaluate((j) => JSON.parse(localStorage.getItem("hpd-job-workflow-overrides-v2") || "{}")[j], JOB);
  assert.equal(nyDay(new Date(saved.ActualWorkCompletionDate)), PAST, "finish saved on the day picked");
  assert.equal(nyDay(new Date(saved.ActualWorkStartDate)), PAST, "start saved on the day picked too");
  // The paperwork: the day picked is both Work Started and Work Completed.
  await page.goto(`${baseUrl}/paperwork/?job=${JOB}&outcome=WORK_COMPLETED`, { waitUntil: "load", timeout: 180000 });
  const start = page.locator('[data-hpd-smoke="paperwork-work-start"]');
  await start.waitFor({ timeout: 60000 });
  await page.waitForFunction((d) => document.querySelector('[data-hpd-smoke="paperwork-work-complete"]')?.value === d, PAST, { timeout: 20000 });
  assert.equal(await start.inputValue(), PAST, "Work Started = the day picked");
  assert.equal(await page.locator('[data-hpd-smoke="paperwork-work-complete"]').inputValue(), PAST, "Work Completed = the day picked");
  assert.deepEqual(errors, []);
  console.log(`PASS work completed on a past day: ${PAST} saved as the start and the finish; the paperwork shows ${PAST} for both`);
  await c.close();
} finally {
  await browser.close();
}
