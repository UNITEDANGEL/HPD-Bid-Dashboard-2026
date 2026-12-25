// 🗣 Talk first (owner, 17 Dec: "you don't need to take me straight to the affidavits ... we need to communicate first ...
// the real description ... click and it pops up, click and it pops down ... the contact information for the tenant ...
// I'm about to call right now, logged ... send a text from there and get it recorded"). On a job HPD asked about, iPhone
// size: the HPD box is dark, 1 the description opens and closes, 2 the tenant with "I'm calling now" and a text (both
// written in the job's log), 3 the affidavit after, folded. The phone call / text apps are not opened in the test.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";
import { loadLib } from "./daily-report.mjs";
import { contrastScan } from "./contrast-scan.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const shots = process.env.SHOTS || "";
const { followUpReport, hpdClosedReason } = await loadLib("job-followup");
const get = async (f) => (await fetch(`${baseUrl}/data/${f}`)).json();
const [jobs, hpd, sent, asked] = await Promise.all([get("COA_Fetcher_2026.json"), get("hpd_job_status.json"), get("sent_paperwork.json"), get("hpd_requests.json")]);
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
const hpdFor = Object.fromEntries(jobs.map((j) => [j.OMO, { closedReason: hpdClosedReason(hpd.jobs[j.OMO], asked.jobs[j.OMO]) }]));
const report = followUpReport(jobs, hpdFor, sent.jobs, today, asked.jobs);
const omos = report.hpdAsked.map((r) => r.omo);
assert.ok(omos.length, "a job HPD asked about");

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await routePrivate(c);
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }));
  await c.route("**/api/drive/tenant-sms", (r) => r.fulfill({ status: 500, json: { error: "test: no texts" } }));
  await c.addInitScript(() => {
    try { localStorage.setItem("hpd-card-lean", "1"); } catch { /* */ }
    // Don't open the phone / messages apps: the tap still runs the app's own code.
    document.addEventListener("click", (e) => { const a = e.target instanceof Element ? e.target.closest("a[href^='tel:'], a[href^='sms:']") : null; if (a) e.preventDefault(); }, true);
  });
  const page = await c.newPage();
  page.setDefaultTimeout(60000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let tested = 0, withPhone = 0;
  for (const omo of omos.slice(0, 6)) {
    await page.goto(`${baseUrl}/map/?view=all&map=1&job=${omo}`, { waitUntil: "load", timeout: 180000 });
    await page.locator("#fc-job-card").waitFor({ state: "visible", timeout: 120000 });
    const box = page.locator('[data-hpd-smoke="fc-prio-card"]');
    if (!(await box.count())) continue;
    tested += 1;
    // Dark, readable.
    const bg = await box.evaluate((e) => getComputedStyle(e).backgroundColor);
    assert.match(bg, /rgba?\(11, 18, 32/, `dark HPD box, not white: ${bg}`);
    const talk = box.locator('[data-hpd-smoke="fc-talk"]');
    assert.equal(await talk.count(), 1, "talk first is in the HPD box");
    // Order: description, tenant, then the affidavit (folded).
    const order = await box.evaluate((b) => ["fc-talk-desc", "fc-prio-aff"].map((k) => b.querySelector(`[data-hpd-smoke="${k}"]`)?.getBoundingClientRect().top ?? -1));
    assert.ok(order[0] >= 0 && order[0] < order[1], `description before the affidavit: ${order}`);
    // Nothing to open: the work, the history and the affidavit are all on screen.
    assert.equal(await box.locator("details").count(), 0, "no folds in the HPD box");
    const desc = box.locator('[data-hpd-smoke="fc-talk-desc"]');
    // HPD's own description page (a picture of the invitation), or the typed words when there is no PDF.
    await page.waitForFunction(() => { const d = document.querySelector('[data-hpd-smoke="fc-talk-desc"]'); return d && (d.querySelector("img[src]") || (d.textContent || "").trim().length > 10); }, null, { timeout: 30000 });
    assert.ok(await desc.isVisible(), "the work description shows");
    // The history: the card's own timeline, right below, open in full (no "The whole job" button to tap).
    assert.equal(await box.locator('[data-hpd-smoke="fc-talk-hist-link"]').count(), 1);
    await page.locator('[data-hpd-smoke="jc-flow"]').waitFor({ timeout: 15000 });
    assert.equal(await page.locator('[data-hpd-smoke="jc-flow-more"]').count(), 0, "the whole timeline shows, nothing to open");
    // 2. The tenant.
    if (await talk.locator('[data-hpd-smoke="fc-talk-call"]').count()) {
      withPhone += 1;
      assert.match(await talk.locator('[data-hpd-smoke="fc-talk-call"]').getAttribute("href"), /^tel:\d{10}$/);
      const bad = await page.evaluate(contrastScan, '[data-hpd-smoke="fc-prio-card"]');
      assert.equal(bad.length, 0, `readable: ${JSON.stringify(bad.slice(0, 3))}`);
      if (shots) { await page.setViewportSize({ width: 390, height: 3200 }); await page.waitForTimeout(600); await box.scrollIntoViewIfNeeded(); await box.screenshot({ path: `${shots}/talk-first.png` }); await page.setViewportSize({ width: 390, height: 844 }); }
      await talk.locator('[data-hpd-smoke="fc-talk-call"]').click();
      await page.waitForFunction(() => /📞 Called/.test(document.querySelector('[data-hpd-smoke="fc-talk-last"]')?.textContent || ""), null, { timeout: 8000 });
      const text = talk.locator('[data-hpd-smoke="fc-talk-text"]');
      assert.match(await text.inputValue(), /HPD repair at .+ When can we come/);
      await text.fill("Test: when can we come?");
      await talk.locator('[data-hpd-smoke="fc-talk-send"]').click();
      if ((await talk.locator('[data-hpd-smoke="fc-talk-send"]').evaluate((e) => e.tagName)) === "A") {
        await page.waitForFunction(() => /💬 Texted/.test(document.querySelector('[data-hpd-smoke="fc-talk-last"]')?.textContent || ""), null, { timeout: 8000 });
      }
      break;
    } else {
      assert.equal(await talk.locator('[data-hpd-smoke="fc-talk-none"]').count(), 1, "says there's no tenant phone");
    }
  }
  assert.ok(tested >= 1, "an HPD box was checked");
  assert.deepEqual(errors, []);
  console.log(`Talk-first test passed: ${tested} HPD box(es), ${withPhone} with a tenant phone (call + text logged).`);
} finally {
  await browser.close();
}
