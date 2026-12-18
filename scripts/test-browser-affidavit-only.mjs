// Just the affidavit (owner, 30 Oct: "when I arrive that's fine, I start the job, but sometimes I just want to fill up the
// affidavit: an option there for the outcome, what happened, refused access, no access ...") at iPhone size: before
// I have arrived the job card offers the outcomes; Refused access asks the date and who, Save, and the package is next
// (arrive / start visit skipped, no Go there). ✏️ Change outcome or date fixes a wrong pick. Status server faked.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const shots = process.env.SHOTS || "";
const JOB = "EQ15239";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await routePrivate(c);
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => (r.request().method() === "POST" ? r.fulfill({ json: { ok: true } }) : r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } })));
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
  // Not arrived: the shortcut is there with every outcome.
  const box = page.locator('[data-hpd-smoke="jc-affidavit-only"]');
  await box.waitFor({ timeout: 20000 });
  assert.equal(await page.locator('[data-hpd-smoke="jc-step-arrived"]').count(), 1, "I have arrived still there");
  const text = await box.innerText();
  for (const t of ["Refused access", "No access", "by others", "Work completed"]) assert.match(text, new RegExp(t, "i"), `${t} offered`);
  // Refused access: the date and who, right there.
  await page.locator('[data-hpd-smoke="jc-affidavit-refused_access"]').click();
  await box.locator('[data-hpd-smoke="jc-refused-questions"]').waitFor({ timeout: 5000 });
  assert.equal(await box.locator('[data-hpd-smoke="jc-outcome-date"]').count(), 1, "date asked");
  // Tap again: closed (changed my mind).
  await page.locator('[data-hpd-smoke="jc-affidavit-refused_access"]').click();
  assert.equal(await box.locator('[data-hpd-smoke="jc-refused-questions"]').count(), 0, "closed on a 2nd tap");
  await page.locator('[data-hpd-smoke="jc-affidavit-refused_access"]').click();
  await box.locator("button", { hasText: "Male, tall, dark hair" }).click();
  if (shots) await box.screenshot({ path: `${shots}/affidavit-only.png` });
  await box.locator('[data-hpd-smoke="jc-step-save-outcome"]').click();
  await page.waitForFunction((j) => (JSON.parse(localStorage.getItem("hpd-job-workflow-overrides-v2") || "{}")[j] || {}).FieldOutcome === "REFUSED_ACCESS", JOB, { timeout: 10000 });
  // Saved: the shortcut goes, arrive / visit read Skipped, the package is the next step.
  await box.waitFor({ state: "detached", timeout: 5000 });
  await page.locator('[data-hpd-smoke="jc-step-package"]').waitFor({ timeout: 5000 });
  // 📄 18 Dec (owner, ER10695): saved Refused = Close out on top; HPD's text, the tenant box and the pages step aside.
  {
    const closeOnly = page.locator('[data-hpd-smoke="jc-close-only"]');
    await closeOnly.waitFor({ timeout: 5000 });
    assert.match(await closeOnly.innerText(), /Refused access is saved[\s\S]*Close out: affidavit \+ invoice/);
    assert.match(await closeOnly.getAttribute("href"), /paperwork/);
    for (const k of ["jc-description", "jc-contact", "jc-pages"]) assert.equal(await page.locator(`[data-hpd-smoke="${k}"]`).first().isVisible().catch(() => false), false, `${k} steps aside`);
    assert.equal(await page.locator('[data-hpd-smoke="jc-step-arrived"]').count(), 0, "no I have arrived once Refused is saved");
    assert.equal(await page.locator('[data-hpd-smoke="jc-close-edit"]').count(), 1, "✏️ Edit beside Close out");
  }
  assert.equal(await page.locator('[data-hpd-smoke="jc-step-arrived"]').count(), 0, "arrive not asked");
  assert.equal(await page.locator('[data-hpd-smoke="jc-step-travel"]').count(), 0, "no Go there");
  assert.doesNotMatch(await page.locator('[data-hpd-smoke="jc-steps"]').innerText(), /Skipped: outcome saved/, "finished steps hidden (18 Dec: compact close-out)");
  // 🔒 3 Dec (owner: "it needs to be written closed"): a saved outcome = CLOSED on top of the steps.
  assert.match(await page.locator('[data-hpd-smoke="jc-closed"]').innerText(), /^🔒?\s*CLOSED[\s\S]*Refused access[\s\S]*paperwork is next/);
  assert.match(await page.locator('[data-hpd-smoke="jc-step-package"]').getAttribute("href"), /paperwork/);
  if (shots) await page.locator('[data-hpd-smoke="jc-steps"]').screenshot({ path: `${shots}/affidavit-only-saved.png` });
  // ✏️ Change outcome or date: opens with what was saved (date, who); Cancel keeps it; then Done by others on a past day.
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
  const nyDay = (n) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() - n * 86400000));
  const past = new Date(`${nyDay(4)}T12:00:00Z`).getUTCDay() === 0 ? nyDay(5) : nyDay(4); // not a Sunday: No access skips Sundays (owner, 17 Dec)
  await page.locator('[data-hpd-smoke="jc-close-edit"]').click();
  await box.waitFor({ timeout: 5000 });
  assert.match(await box.innerText(), /Change what happened[\s\S]*Saved: Refused access/);
  assert.equal(await box.locator('[data-hpd-smoke="jc-outcome-date"]').inputValue(), today, "saved date filled in");
  assert.equal(await box.locator('[data-hpd-smoke="jc-refused-who"]').inputValue(), "MALE, TALL, DARK HAIR", "who filled in");
  await page.locator('[data-hpd-smoke="jc-change-outcome-cancel"]').click();
  await box.waitFor({ state: "detached", timeout: 5000 });
  await page.locator('[data-hpd-smoke="jc-close-edit"]').click();
  await page.locator('[data-hpd-smoke="jc-affidavit-work_completed_by_others"]').click();
  await box.locator('[data-hpd-smoke="jc-outcome-date"]').fill(past);
  await box.locator('[data-hpd-smoke="jc-step-save-outcome"]').click();
  await page.waitForFunction((j) => (JSON.parse(localStorage.getItem("hpd-job-workflow-overrides-v2") || "{}")[j] || {}).FieldOutcome === "WORK_COMPLETED_BY_OTHERS", JOB, { timeout: 10000 });
  const changed = await page.evaluate((j) => JSON.parse(localStorage.getItem("hpd-job-workflow-overrides-v2") || "{}")[j], JOB);
  assert.equal(new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(changed.CompletedByOthersDate)), past, "changed to the past day");
  await box.waitFor({ state: "detached", timeout: 5000 });
  await page.locator('[data-hpd-smoke="jc-step-package"]').waitFor({ timeout: 5000 });
  // No access from the change: starts at the 1st try on the day picked.
  await page.locator('[data-hpd-smoke="jc-close-edit"]').click();
  await page.locator('[data-hpd-smoke="jc-affidavit-no_access_1_waiting_72h"]').click();
  assert.match(await box.innerText(), /starts again at the 1st try/);
  await box.locator('[data-hpd-smoke="jc-outcome-date"]').fill(past);
  await box.locator('[data-hpd-smoke="jc-step-save-outcome"]').click();
  await page.waitForFunction((j) => (JSON.parse(localStorage.getItem("hpd-job-workflow-overrides-v2") || "{}")[j] || {}).FieldOutcome === "NO_ACCESS_1_WAITING_72H", JOB, { timeout: 10000 });
  const na = await page.evaluate((j) => JSON.parse(localStorage.getItem("hpd-job-workflow-overrides-v2") || "{}")[j], JOB);
  assert.equal(new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(na.NoAccessFirstAttemptAt)), past, "1st try on the past day");
  assert.ok(!na.NoAccessSecondAttemptAt, "no 2nd try yet");
  await page.locator('[data-hpd-smoke="jc-closed"]').waitFor({ timeout: 10000 });
  assert.match(await page.locator('[data-hpd-smoke="jc-closed"]').innerText(), /1st visit CLOSED[\s\S]*No access[\s\S]*2nd try is next/);
  // 2nd visit still to do: Waze / Google directions are offered again (owner, 2 Dec).
  const trip = page.locator('[data-hpd-smoke="jc-step-travel"]');
  await trip.waitFor({ timeout: 5000 });
  assert.match(await trip.innerText(), /Go there for the 2nd try/);
  assert.equal(await trip.locator('[data-hpd-smoke="jc-step-waze"]').count(), 1, "Waze offered for the 2nd try");
  // The app's 1st try is today but the real 1st try was earlier (ER04924, 2 Dec: "it's saying it's locked"): pick the
  // real date on the 🔒 2nd try step and the 2nd try opens.
  await page.evaluate((j) => {
    const all = JSON.parse(localStorage.getItem("hpd-job-workflow-overrides-v2") || "{}");
    const now = new Date().toISOString();
    all[j] = { ...all[j], NoAccessFirstAttemptAt: now, noAccessFirstAttemptAt: now };
    localStorage.setItem("hpd-job-workflow-overrides-v2", JSON.stringify(all));
  }, JOB);
  await page.goto(`${baseUrl}/map/?view=all&map=1&job=${JOB}`, { waitUntil: "load", timeout: 180000 });
  await page.locator("#fc-job-card").waitFor({ timeout: 120000 });
  while (await page.locator('[data-hpd-smoke="fc-critical-snooze"]').count()) await page.locator('[data-hpd-smoke="fc-critical-snooze"]').click();
  const pick = page.locator('[data-hpd-smoke="jc-step-first-try-date"]');
  await pick.waitFor({ timeout: 20000 });
  assert.equal(await page.locator('[data-hpd-smoke="jc-step-second-no-access"]').count(), 0, "2nd try not open yet");
  await pick.locator("input").fill(past);
  await page.locator('[data-hpd-smoke="jc-step-second-no-access"]').waitFor({ timeout: 5000 });
  const moved = await page.evaluate((j) => JSON.parse(localStorage.getItem("hpd-job-workflow-overrides-v2") || "{}")[j], JOB);
  assert.equal(new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(moved.NoAccessFirstAttemptAt)), past, "1st try moved to the picked day");
  assert.equal(await pick.count(), 0, "date box gone once the 2nd try is open");
  assert.deepEqual(errors, []);
  console.log("PASS just the affidavit: before arriving the job card offers Refused access / No access / Done by others / Work completed; Refused access asks the date and who; saved, the package is next (arrive and visit skipped); Change outcome or date opens with the saved date and who, Cancel keeps it, changed to Done by others / No access (1st try) on a past day, then Waze / Google directions offered again for the 2nd try; a locked 2nd try opens once the real 1st-try date is picked");
  await c.close();
} finally {
  await browser.close();
}
