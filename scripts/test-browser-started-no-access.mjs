// 30 Nov (owner: "No access / Refused access even though we started the job, I need to be able to do those options"):
// a job already started (before photos taken / work started) still offers No access, Refused access and Done by others,
// and saving one works (iPhone size).
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const JOB = "EQ15239";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await routePrivate(c);
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => (r.request().method() === "POST" ? r.fulfill({ json: { ok: true } }) : r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } })));
  const now = new Date().toISOString();
  await c.addInitScript(([j, t]) => { if (!localStorage.getItem("started-seeded")) { localStorage.setItem("hpd-field-command-workflow", JSON.stringify({ [j]: { arrived: t, visit: t, work: t, status: "Work Started" } })); localStorage.setItem("started-seeded", "1"); } }, [JOB, now]);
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
  // 17 Dec (owner: the work part in its own spot): after the start the no-work choices wait behind ⚠️ Couldn't finish?
  const stop = page.locator('[data-hpd-smoke="jc-started-stop"]');
  await stop.waitFor({ timeout: 20000 });
  const box = page.locator('[data-hpd-smoke="jc-started-no-work"]');
  assert.equal(await box.count(), 0, "the work part shows no No access buttons until asked");
  await stop.click();
  await box.waitFor({ timeout: 5000 });
  assert.equal(await page.locator('[data-hpd-smoke="jc-affidavit-only"]').count(), 0, "started: the before-arriving shortcut is gone");
  const text = await box.innerText();
  for (const t of ["Refused access", "No access", "by others"]) assert.match(text, new RegExp(t, "i"), `${t} still offered after starting`);
  await page.locator('[data-hpd-smoke="jc-started-no_access_1_waiting_72h"]').click();
  await page.locator('[data-hpd-smoke="jc-step-save-outcome"]').click();
  await page.waitForFunction((j) => (JSON.parse(localStorage.getItem("hpd-job-workflow-overrides-v2") || "{}")[j] || {}).FieldOutcome === "NO_ACCESS_1_WAITING_72H", JOB, { timeout: 10000 });
  await box.waitFor({ state: "detached", timeout: 10000 });
  assert.deepEqual(errors, []);
  console.log("PASS started job: No access / Refused access / Done by others still offered after the work started; No access saved");
} finally { await browser.close(); }
