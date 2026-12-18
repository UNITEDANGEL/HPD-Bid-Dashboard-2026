// 🔁 18 Dec (owner, EQ30786: "we're at this location for the second attempt; it should tell me to start the second attempt,
// not ask me to pick a date ... start the log from there again"): 1st no access saved 8 days ago → the big button says
// 🔁 Start the 2nd try; a tap logs Arrived and asks Did you get in? (Got in / Still no access: save today / Refused);
// Still no access saves today as the 2nd try → then the Close out button (both tries done). MOVIE=dir records it.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const JOB = "EQ15239";
const slow = process.env.MOVIE ? 1200 : 0;
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block", ...(process.env.MOVIE ? { recordVideo: { dir: process.env.MOVIE, size: { width: 390, height: 844 } } } : {}) });
  await routePrivate(c);
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => (r.request().method() === "POST" ? r.fulfill({ json: { ok: true } }) : r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } })));
  const first = new Date(Date.now() - 8 * 86400000).toISOString();
  await c.addInitScript(([j, f]) => {
    if (sessionStorage.getItem("zz-seeded")) return; sessionStorage.setItem("zz-seeded", "1");
    const o = JSON.parse(localStorage.getItem("hpd-job-workflow-overrides-v2") || "{}");
    o[j] = { FieldOutcome: "NO_ACCESS_1_WAITING_72H", WorkflowStatus: "NO_ACCESS_1_WAITING_72H", NoAccessFirstAttemptAt: f, StatusOverride: "No Access 1st - Waiting 72h" };
    localStorage.setItem("hpd-job-workflow-overrides-v2", JSON.stringify(o));
  }, [JOB, first]);
  const page = await c.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const pause = (ms = slow) => (ms ? page.waitForTimeout(ms) : Promise.resolve());
  await page.goto(`${baseUrl}/map/?view=all&map=1`, { waitUntil: "load", timeout: 180000 });
  await page.waitForFunction(() => document.querySelectorAll(".leaflet-marker-icon, .fc-pin").length > 3, null, { timeout: 120000 });
  while (await page.locator('[data-hpd-smoke="fc-critical-snooze"]').count()) await page.locator('[data-hpd-smoke="fc-critical-snooze"]').click();
  await page.locator('[data-hpd-smoke="fc-jobs-open"]').click();
  await page.locator('[data-hpd-smoke="fc-jobs-search"]').fill(JOB); await pause();
  await page.locator(`[data-hpd-smoke="fc-jobs-row"][data-omo="${JOB}"] button`).first().click();
  await page.locator("#fc-job-card").waitFor({ timeout: 20000 }); await pause(2500);
  const next = page.locator('[data-hpd-smoke="jc-flow-next"]');
  await page.waitForFunction(() => document.querySelector('[data-hpd-smoke="jc-flow"]')?.getAttribute("data-step") === "second", null, { timeout: 15000 });
  assert.match(await next.innerText(), /Start the 2nd try/);
  assert.equal(await page.locator('[data-hpd-smoke="jc-close-only"]').count(), 0, "no Close out after the 1st try alone");
  await pause(); await next.click(); await pause();
  const now = page.locator('[data-hpd-smoke="jc-second-now"]');
  await now.waitFor({ timeout: 5000 });
  assert.match(await now.innerText(), /did you get in\?[\s\S]*Got in[\s\S]*Still no access: save today[\s\S]*Refused access/);
  await page.waitForFunction(() => /📍\s*Arrived/.test(document.querySelector('[data-hpd-smoke="jc-flow"]')?.textContent || ""), null, { timeout: 15000 });
  await pause(2000);
  await page.locator('[data-hpd-smoke="jc-second-now-no"]').click();
  await page.waitForFunction((j) => Boolean((JSON.parse(localStorage.getItem("hpd-job-workflow-overrides-v2") || "{}")[j] || {}).NoAccessSecondAttemptAt), JOB, { timeout: 10000 });
  const close = page.locator('[data-hpd-smoke="jc-close-only"]');
  await close.waitFor({ timeout: 10000 });
  assert.match(await close.innerText(), /No access is saved[\s\S]*Close out/);
  await close.scrollIntoViewIfNeeded(); await pause(4000);
  assert.deepEqual(errors, []);
  await c.close();
  console.log("PASS 2nd try now: 1st no access 8 days ago → 🔁 Start the 2nd try → Arrived logged, Did you get in? (Got in / Still no access / Refused) → Still no access saves today → 📄 Close out on top");
} finally {
  await browser.close();
}
