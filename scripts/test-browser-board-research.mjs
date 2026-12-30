// 🧾 The notice card says what the job is, then 🔎 Research (owner, 17 Dec: "tell me exactly where the job is, when it
// was awarded, when it starts, how many days we have to finish it, how many days overdue, when they asked ... then push
// the button, research all the contact we can find for the work order in the email"). iPhone size; the email search is
// faked here (nothing is read or sent).
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";
import { contrastScan } from "./contrast-scan.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const shots = process.env.SHOTS || "";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await c.addInitScript(() => localStorage.setItem("hpd-board-lean", "1")); // the owner's view: Research folded
  const SEED = "EQ15239";
  const at = new Date(Date.now() - 2 * 86400000).toISOString();
  await routePrivate(c, { conversations: (d) => ({ ...d, threads: [{ id: "test-research-24", subject: `24 HR POOR PERFORMANCE NOTICE - OMO#${SEED}`, omos: [SEED], kind: "past due", people: ["Test Tracker"], count: 1, lastAt: at, waiting: true,
    messages: [{ at, from: "Test Tracker <test.tracker@hpd.nyc.gov>", hpd: true, mine: false, subject: `24 HR POOR PERFORMANCE NOTICE - OMO#${SEED}`, text: `Please be advised OMO# ${SEED} is past due.`, files: [] }] }] }) });
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }));
  await c.route("**/api/drive/hpd-reply", (r) => r.fulfill({ status: 500, json: { error: "test: no sending" } }));
  const searched = [];
  await c.route("**/api/drive/hpd-research", (r) => {
    const b = JSON.parse(r.request().postData() || "{}");
    searched.push(b.omo);
    const d = (n) => new Date(Date.now() - n * 86400000).toISOString();
    return r.fulfill({ json: { omo: b.omo, emails: [
      { id: "m1", threadId: "test-research-24", at: d(2), from: "Test Tracker <test.tracker@hpd.nyc.gov>", to: "us@example.com", subject: `24 HR POOR PERFORMANCE NOTICE - OMO#${b.omo}`, preview: "Please be advised the work order is past due.", sent: false },
      { id: "m2", threadId: "t2", at: d(9), from: "Us <us@example.com>", to: "Test Tracker <test.tracker@hpd.nyc.gov>", subject: `${b.omo} AFF INVOICE`, preview: "Attached the affidavit and invoice.", sent: true },
      { id: "m3", threadId: "t3", at: d(30), from: "HPD Awards <awards@hpd.nyc.gov>", to: "us@example.com", subject: `Confirmation of Award ${b.omo}`, preview: "You have been awarded the work order.", sent: false },
    ] } });
  });
  const page = await c.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?view=all&map=1`, { waitUntil: "load", timeout: 180000 });
  await page.waitForFunction(() => document.querySelectorAll(".leaflet-marker-icon, .fc-pin").length > 3, null, { timeout: 120000 });
  while (await page.locator('[data-hpd-smoke="fc-critical-snooze"]').count()) await page.locator('[data-hpd-smoke="fc-critical-snooze"]').click();
  if (!(await page.locator('[data-hpd-smoke="fc-board"]').count())) await page.locator('[data-hpd-smoke="fc-notices-open"]').click();
  await page.locator('[data-hpd-smoke="fc-board"]').waitFor({ timeout: 5000 }).catch(() => {});
  if (!(await page.locator('[data-hpd-smoke="fc-board"]').count())) { { const l = page.locator('[data-hpd-smoke="fc-nside-list"]'); if (await l.count()) { await l.click(); await page.locator('[data-hpd-smoke="fc-notice-change"]').click(); } } await page.locator('[data-hpd-smoke="fc-notice-board-open"]').click(); };
  const board = page.locator('[data-hpd-smoke="fc-board"]');
  await board.waitFor();
  if (await board.locator('[data-hpd-smoke="fc-board-map"]').count() && (await board.getAttribute("data-with-map"))) await board.locator('[data-hpd-smoke="fc-board-map"]').click();
  const row = board.locator(`[data-hpd-smoke="fc-board-row"][data-omo="${SEED}"]`).first();
  await row.waitFor({ timeout: 20000 });
  await row.scrollIntoViewIfNeeded();

  // 1. What it is, before anything else: where, awarded, start, finish by (+ days to do it), late / left, when HPD asked.
  const id = row.locator('[data-hpd-smoke="fc-board-id"]');
  const facts = await id.innerText();
  for (const label of ["Where", "Awarded", "Start", "Finish by", "HPD asked"]) assert.match(facts, new RegExp(label), `facts show ${label}: ${facts}`);
  assert.match(facts, /\d{4}/, `real dates: ${facts}`);
  assert.match(await row.locator('[data-hpd-smoke="fc-board-id-late"]').innerText(), /days? (past the finish date|left)|due today|-/);
  assert.match(await row.locator('[data-hpd-smoke="fc-board-id-asked"]').innerText(), /2 days ago.*Test Tracker.*24-hour/s);
  // Nothing else on the card yet: no buttons, no folds, until Research.
  assert.equal(await row.locator('[data-hpd-smoke="fc-board-research-box"]').count(), 0, "steps stay folded until Research");
  assert.equal(searched.length, 0, "no email search until the tap");
  const btn = row.locator('[data-hpd-smoke="fc-board-research"]');
  assert.match(await btn.innerText(), new RegExp(`Research ${SEED}`));
  assert.ok((await btn.boundingBox()).height >= 56, "a big button");
  if (shots) await row.screenshot({ path: `${shots}/board-card.png` });

  // 2. 🔎 Research: every email about the job, then what to do next.
  await btn.click();
  const res = row.locator('[data-hpd-smoke="fc-research"]');
  await res.locator('[data-hpd-smoke="fc-research-sum"]').waitFor({ timeout: 10000 });
  assert.deepEqual(searched, [SEED]);
  assert.match(await res.locator('[data-hpd-smoke="fc-research-sum"]').innerText(), /3 emails · 2 from HPD · 1 you sent/);
  assert.equal(await res.locator('[data-hpd-smoke="fc-research-email"]').count(), 3);
  assert.match(await res.locator('[data-hpd-smoke="fc-research-email"]').nth(1).innerText(), /You → Test Tracker[\s\S]*AFF INVOICE/);
  assert.ok(await row.locator('[data-hpd-smoke="fc-board-do"], [data-hpd-smoke="fc-board-steps"]').count(), "next steps under the findings");
  const bad = await page.evaluate(contrastScan, `[data-hpd-smoke="fc-board-row"][data-omo="${SEED}"]`);
  assert.equal(bad.length, 0, `readable: ${JSON.stringify(bad.slice(0, 3))}`);
  if (shots) { await res.scrollIntoViewIfNeeded(); await row.screenshot({ path: `${shots}/board-research.png` }); }

  // 3. A found email opens in the app.
  await res.locator('[data-hpd-smoke="fc-research-email"]').first().click();
  await page.waitForTimeout(800);
  assert.deepEqual(errors, []);
  console.log("Board research test passed: the job's facts first, then 🔎 Research lists every email about it.");
} finally {
  await browser.close();
}
