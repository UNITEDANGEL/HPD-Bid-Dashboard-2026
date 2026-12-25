// 🧭 16 Dec, the job card (owner: "what else we can do to job card" → "DO ALL 6"), on a job HPD asked about:
// 1. the next step tells the truth (the big button and the road), 2. the HPD box's outcomes are not repeated by "Just the
// affidavit?", 3. one summary line (where · how late · worker · HPD asking), 4. languages / costs / profit wait under More,
// 5. the photos sit on top when there are any, 6. a red "<who> asked … nothing sent yet" bar is first, ✉ Answer goes to it.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";
import { loadLib } from "./daily-report.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const { followUpReport, hpdClosedReason } = await loadLib("job-followup");
const get = async (f) => (await fetch(`${baseUrl}/data/${f}`)).json();
const [jobs, hpd, sent, asked] = await Promise.all([get("COA_Fetcher_2026.json"), get("hpd_job_status.json"), get("sent_paperwork.json"), get("hpd_requests.json")]);
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
const hpdFor = Object.fromEntries(jobs.map((j) => [j.OMO, { closedReason: hpdClosedReason(hpd.jobs[j.OMO], asked.jobs[j.OMO]) }]));
const report = followUpReport(jobs, hpdFor, sent.jobs, today, asked.jobs);
const omo = report.hpdAsked[0]?.omo;
assert.ok(omo, "a job HPD asked about");

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await routePrivate(c);
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }));
  await c.addInitScript(() => { try { localStorage.setItem("hpd-card-lean", "1"); } catch { /* */ } });
  const page = await c.newPage();
  page.setDefaultTimeout(60000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?view=all&map=1&job=${omo}`, { waitUntil: "load", timeout: 180000 });
  const card = page.locator("#fc-job-card");
  await card.waitFor({ state: "visible", timeout: 120000 });
  await page.waitForTimeout(2500);

  // 6. Red bar right under the next step, before HPD's description and the HPD box (21 Dec, owner: "your next step ...
  // needs to go after the building image, before the work description").
  const bar = page.locator('[data-hpd-smoke="jc-hpd-bar"]');
  await bar.waitFor({ timeout: 15000 });
  assert.match(await bar.innerText(), /asked \d+\/\d+.*nothing sent yet/s);
  const order = await page.evaluate(() => { const r = (q) => document.querySelector(q)?.getBoundingClientRect().top ?? 1e9; return { bar: r('[data-hpd-smoke="jc-hpd-bar"]'), flow: r('[data-hpd-smoke="jc-flow"]'), prio: r('[data-hpd-smoke="fc-prio-card"]'), desc: r(".jc-description") }; });
  assert.ok(order.flow < order.bar && order.bar < order.desc && order.bar < order.prio, `the red bar is right under the next step: ${JSON.stringify(order)}`);
  await page.locator('[data-hpd-smoke="jc-hpd-bar-answer"]').click();
  await page.waitForTimeout(1200);
  const prioTop = await page.locator('[data-hpd-smoke="fc-prio-card"]').evaluate((e) => e.getBoundingClientRect().top);
  assert.ok(prioTop > 0 && prioTop < 844, "✉ Answer scrolls to the What happened? box");

  // 3. Summary line.
  const sum = await page.locator('[data-hpd-smoke="jc-sum-line"]').innerText();
  assert.match(sum, /📍 .+ · ⏱ (\d+ days? (late|left)|due today)/);
  assert.match(sum, /🔥 HPD asking/);

  // 1. The next step: one big button, no "your turn: Let's go" for a job whose papers are the point… at least a real step.
  assert.equal(await page.locator('[data-hpd-smoke="jc-flow-next"]').count(), 1, "one next-step button");

  // 2. No second outcome list when the HPD box offers them.
  assert.ok(await page.locator('[data-hpd-smoke="fc-prio-outcomes"]').count() >= 1, "the HPD box has the outcomes");
  assert.equal(await page.locator('[data-hpd-smoke="jc-affidavit-only"]').isVisible().catch(() => false), false, "Just the affidavit? is not repeated");

  // 4. More: languages, costs, profit hidden, then shown.
  const hidden = () => page.evaluate(() => ["jc-hello", "jc-costs", "jc-made"].map((k) => { const e = document.querySelector(`[data-hpd-smoke="${k}"]`); return e ? getComputedStyle(e).display === "none" : null; }));
  assert.ok((await hidden()).every((h) => h !== false), `folded at first: ${JSON.stringify(await hidden())}`);
  await page.locator('[data-hpd-smoke="jc-more-toggle"]').click();
  assert.ok((await hidden()).every((h) => h !== true), `More shows them: ${JSON.stringify(await hidden())}`);
  assert.equal(await page.locator('[data-hpd-smoke="jc-more-toggle"]').innerText(), "Less ▴");

  // 5. Photo strip: only when there are photos (none on a clean test phone).
  const strip = await page.locator('[data-hpd-smoke="jc-photo-strip"]').count();
  if (strip) assert.match(await page.locator('[data-hpd-smoke="jc-photo-strip"]').innerText(), /Before[\s\S]*After/);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/job-card-six.png` });
  assert.deepEqual(errors, []);
  console.log(`PASS job card (${omo}): red "asked, nothing sent" bar first and ✉ Answer goes to the box, summary line (${sum}), one next step, no repeated outcomes, languages / costs / profit under More`);
} finally {
  await browser.close();
}
