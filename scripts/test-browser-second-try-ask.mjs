// 2nd try on the job card (owner, 3 Dec, EQ30674: "This is the second try. It should've been a button over there asked me
// to do the second try ... he just assumed there was no access ... but we got access today"): on a job whose 1st no-access
// try was never saved in the app, after Start visit the card offers "🔁 This is the 2nd try"; picking the 1st try's day
// saves it, and the card asks 🚪 Did you get in? with Got in: start the job and (72 h passed) Still no access. Got in
// clears the no access so the job goes on to the before photos. Got in is there even before the 72 hours. iPhone size,
// status server faked.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const JOB = "EQ15239";
const NY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" });
const PAST = NY.format(new Date(Date.now() - 6 * 86400000));
const YESTERDAY = NY.format(new Date(Date.now() - 1 * 86400000));
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await routePrivate(c);
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => (r.request().method() === "POST" ? r.fulfill({ json: { ok: true } }) : r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } })));
  const page = await c.newPage();
  page.on("filechooser", () => {}); // Got in opens the camera for the before photos
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const saved = () => page.evaluate((j) => JSON.parse(localStorage.getItem("hpd-job-workflow-overrides-v2") || "{}")[j] || {}, JOB);
  const openCard = async () => {
    await page.goto(`${baseUrl}/map/?view=all&map=1`, { waitUntil: "load", timeout: 180000 });
    await page.waitForFunction(() => document.querySelectorAll(".leaflet-marker-icon, .fc-pin").length > 3, null, { timeout: 120000 });
    while (await page.locator('[data-hpd-smoke="fc-critical-snooze"]').count()) await page.locator('[data-hpd-smoke="fc-critical-snooze"]').click();
    await page.locator('[data-hpd-smoke="fc-jobs-open"]').click();
    await page.locator('[data-hpd-smoke="fc-jobs-search"]').fill(JOB);
    await page.locator(`[data-hpd-smoke="fc-jobs-row"][data-omo="${JOB}"] button`).first().click();
    await page.locator("#fc-job-card").waitFor({ timeout: 20000 });
  };
  await openCard();
  await page.locator('[data-hpd-smoke="jc-step-arrived"]').click();
  await page.locator('[data-hpd-smoke="jc-step-visit"]').click();
  // At the door the card asks the one question (plan): Yes, I'm in = before photos; or No access / Refused / Done by others.
  assert.match(await page.locator('[data-hpd-smoke="jc-did-you-get-in"]').innerText(), /Did you get in\?/);
  assert.match(await page.locator('[data-hpd-smoke="jc-step-start-work"]').innerText(), /Yes, I.m in/);
  // Never told the app about a 1st try: the card asks, it doesn't assume.
  const ask = page.locator('[data-hpd-smoke="jc-earlier-try"]');
  await ask.waitFor({ timeout: 10000 });
  assert.match(await ask.innerText(), /This is the 2nd try/);
  assert.equal(await page.locator('[data-hpd-smoke="jc-step-second-try"]').count(), 0, "no 2nd-try step before saying so");
  await ask.click();
  await page.locator('[data-hpd-smoke="jc-earlier-try-date"] input').fill(PAST);
  const step = page.locator('[data-hpd-smoke="jc-step-second-try"]');
  await step.waitFor({ timeout: 5000 });
  assert.match(await step.innerText(), /Did you get in\?/);
  await step.locator('[data-hpd-smoke="jc-step-second-got-in"]').waitFor({ timeout: 5000 });
  assert.equal(await step.locator('[data-hpd-smoke="jc-step-second-no-access"]').count(), 1, "Still no access offered (72 h passed)");
  let s = await saved();
  assert.equal(s.FieldOutcome, "NO_ACCESS_1_WAITING_72H");
  assert.equal(NY.format(new Date(s.NoAccessFirstAttemptAt)), PAST, "1st try on the picked day");
  assert.ok(!s.NoAccessSecondAttemptAt, "2nd try not saved yet");
  // We got in today: the job goes on to the work, not to no access.
  await step.locator('[data-hpd-smoke="jc-step-second-got-in"]').click();
  await page.waitForFunction((j) => (JSON.parse(localStorage.getItem("hpd-job-workflow-overrides-v2") || "{}")[j] || {}).FieldOutcome === "", JOB, { timeout: 10000 });
  assert.equal(await page.locator('[data-hpd-smoke="jc-step-second-try"]').count(), 0, "2nd-try step gone once in");
  assert.equal(await page.locator('[data-hpd-smoke="jc-step-start-work"]').count(), 1, "before photos are next");
  // 1st try only yesterday (72 h not passed): Got in is still offered, Still no access waits.
  await page.evaluate(([j, day]) => {
    const all = JSON.parse(localStorage.getItem("hpd-job-workflow-overrides-v2") || "{}");
    const iso = `${day}T16:00:00.000Z`;
    all[j] = { ...all[j], FieldOutcome: "NO_ACCESS_1_WAITING_72H", NoAccessFirstAttemptAt: iso, noAccessFirstAttemptAt: iso, NoAccessSecondAttemptAt: "" };
    localStorage.setItem("hpd-job-workflow-overrides-v2", JSON.stringify(all));
  }, [JOB, YESTERDAY]);
  await page.goto(`${baseUrl}/map/?view=all&map=1&job=${JOB}`, { waitUntil: "load", timeout: 180000 });
  await page.locator("#fc-job-card").waitFor({ timeout: 120000 });
  while (await page.locator('[data-hpd-smoke="fc-critical-snooze"]').count()) await page.locator('[data-hpd-smoke="fc-critical-snooze"]').click();
  await step.waitFor({ timeout: 20000 });
  assert.equal(await step.locator('[data-hpd-smoke="jc-step-second-got-in"]').count(), 1, "Got in before the 72 h");
  assert.equal(await step.locator('[data-hpd-smoke="jc-step-second-no-access"]').count(), 0, "Still no access waits for the 72 h");
  s = await saved();
  assert.equal(s.FieldOutcome, "NO_ACCESS_1_WAITING_72H");
  assert.deepEqual(errors, []);
  console.log("PASS 2nd try: a job with no saved 1st try offers 🔁 This is the 2nd try after Start visit; the picked day is saved as the 1st no-access try; the card asks Did you get in? with Got in: start the job and Still no access; Got in clears the no access and the before photos are next; before the 72 hours Got in is still offered and Still no access waits");
  await c.close();
} finally {
  await browser.close();
}
