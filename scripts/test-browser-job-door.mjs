// 17 Dec (owner: "if I got access and we started the work, that should be in a different spot"): at the door the job card
// has two separate spots, Got in and Couldn't get in (iPhone size).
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
  await c.addInitScript(([j, t]) => { if (!localStorage.getItem("started-seeded")) { localStorage.setItem("hpd-field-command-workflow", JSON.stringify({ [j]: { arrived: t, visit: t } })); localStorage.setItem("started-seeded", "1"); } }, [JOB, now]);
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
  // At the door: two separate spots. ▶ Got in (before photos) on its own; the no-work reasons only under 🔒 Couldn't get in.
  const door = page.locator('[data-hpd-smoke="jc-door"]');
  await door.waitFor({ timeout: 20000 });
  assert.equal(await page.locator('[data-hpd-smoke="jc-door-in"] [data-hpd-smoke="jc-step-start-work"]').count(), 1, "Got in has its own spot");
  assert.equal(await page.locator('[data-hpd-smoke="jc-door-no-box"]').count(), 0, "no No access buttons before asked");
  await page.locator('[data-hpd-smoke="jc-door-no"]').click();
  const nobox = page.locator('[data-hpd-smoke="jc-door-no-box"]');
  await nobox.waitFor({ timeout: 5000 });
  const text = await nobox.innerText();
  for (const w of ["Refused access", "No access", "by others"]) assert.match(text, new RegExp(w, "i"), `${w} under Couldn't get in`);
  // Back puts it away again.
  await page.locator('[data-hpd-smoke="jc-door-no-back"]').click();
  await nobox.waitFor({ state: "detached", timeout: 5000 });
  await page.locator('[data-hpd-smoke="jc-door-no"]').click();
  await page.locator('[data-hpd-smoke="jc-door-no_access_1_waiting_72h"]').click();
  await page.locator('[data-hpd-smoke="jc-step-save-outcome"]').click();
  await page.waitForFunction((j) => (JSON.parse(localStorage.getItem("hpd-job-workflow-overrides-v2") || "{}")[j] || {}).FieldOutcome === "NO_ACCESS_1_WAITING_72H", JOB, { timeout: 10000 });
  await door.waitFor({ state: "detached", timeout: 10000 });
  assert.deepEqual(errors, []);
  console.log("PASS at the door: ▶ Got in in its own spot; 🔒 Couldn't get in opens No access / Refused / Done by others (Back hides them); No access saved");
} finally { await browser.close(); }
