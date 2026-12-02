// 📨 2 Dec (owner: "as Gafur is asking for the documents, it should get highlighted on the map same time as you get the
// message ... reroute us there so we can answer her looking at the job"): a NEW email from vendor tracking on a job
// alerts with the job number and opens that job's card (when no card is open). Seen once = not again.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const JOB = "EQ15239";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  const at = new Date().toISOString();
  await routePrivate(c, { conversations: (d) => ({ ...d, threads: [...(d.threads || []), { id: "test-vt-new-ask", subject: `Documents needed - OMO#${JOB}`, omos: [JOB], kind: "request", people: ["Test Gafur"], count: 1, lastAt: at, waiting: true,
    messages: [{ at, from: "Test Gafur <test@hpd.nyc.gov>", hpd: true, mine: false, subject: "Documents needed", text: "Please send the documents.", files: [] }] }] }) });
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }));
  // This phone has seen the older asks already (an empty list = not the first time), so the test one is new.
  await c.addInitScript(() => { if (!sessionStorage.getItem("vt-test-once")) { sessionStorage.setItem("vt-test-once", "1"); localStorage.setItem("hpd-seen-vt-asks", "[]"); } });
  const page = await c.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?view=all`, { waitUntil: "load", timeout: 180000 });
  await page.waitForFunction((job) => [...document.querySelectorAll('[data-hpd-smoke="fc-hpd-ping"]')].some((p) => p.textContent.includes(`Gafur asks · ${job}`)), JOB, { timeout: 90000 });
  await page.waitForFunction((job) => (document.querySelector("#fc-job-card")?.textContent || "").includes(job), JOB, { timeout: 30000 });
  const seen = await page.evaluate(() => JSON.parse(localStorage.getItem("hpd-seen-vt-asks") || "[]"));
  assert.ok(seen.some((k) => k.startsWith(`${JOB}|`)), "remembered as seen");
  // Open again: already seen, so no alert and no card opened by itself.
  await page.goto(`${baseUrl}/map/?view=all`, { waitUntil: "load", timeout: 180000 });
  await page.waitForTimeout(12000);
  assert.equal(await page.evaluate((job) => [...document.querySelectorAll('[data-hpd-smoke="fc-hpd-ping"]')].some((p) => p.textContent.includes(`Gafur asks · ${job}`)), JOB), false, "not again once seen");
  assert.deepEqual(errors, []);
  console.log(`PASS new vendor-tracking ask: Gafur's new email on ${JOB} alerts ("Gafur asks · ${JOB}") and opens its job card; not again once seen`);
  await c.close();
} finally {
  await browser.close();
}
