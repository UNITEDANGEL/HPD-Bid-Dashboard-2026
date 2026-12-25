// ⏸ 18 Dec (owner, ER11031: "we have to come back to this job ... we measured the small piece of glass, we need to go bring
// it and install it ... put the job on hold, have it in the notes"): a started job → ⏸ Can't finish today → why (🪟 Bring
// the glass), a note, the day to come back → saved: the card says On hold · come back <day> with the reason; the visit
// history has it; ▶ We're back clears it. The "on the way" tenant text is gone (owner: "take out the on my way").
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
  await c.addInitScript((j) => { if (sessionStorage.getItem("zz")) return; sessionStorage.setItem("zz", "1"); const o = {}; o[j] = { VisitStartedAt: new Date().toISOString(), FieldArrivedAt: new Date().toISOString(), WorkflowStatus: "VISIT_STARTED" }; localStorage.setItem("hpd-job-workflow-overrides-v2", JSON.stringify(o)); }, JOB);
  const page = await c.newPage();
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?view=all&map=1`, { waitUntil: "load", timeout: 180000 });
  await page.waitForFunction(() => document.querySelectorAll(".leaflet-marker-icon").length > 3, null, { timeout: 120000 });
  while (await page.locator('[data-hpd-smoke="fc-critical-snooze"]').count()) await page.locator('[data-hpd-smoke="fc-critical-snooze"]').click();
  await page.locator('[data-hpd-smoke="fc-jobs-open"]').click();
  await page.locator('[data-hpd-smoke="fc-jobs-search"]').fill(JOB);
  await page.locator(`[data-hpd-smoke="fc-jobs-row"][data-omo="${JOB}"] button`).first().click();
  await page.locator("#fc-job-card").waitFor({ timeout: 20000 });
  assert.equal(await page.getByText("🚚 On the way", { exact: false }).count(), 0, "no on-the-way tenant text");
  await page.locator('[data-hpd-smoke="jc-hold-open"]').click();
  const form = page.locator('[data-hpd-smoke="jc-hold-form"]');
  await form.waitFor({ timeout: 5000 });
  assert.equal(await form.locator('[data-hpd-smoke="jc-hold-save"]').isDisabled(), true, "needs a reason");
  await form.locator('[data-hpd-smoke="jc-hold-why"]', { hasText: "Bring the glass" }).click();
  await form.locator('[data-hpd-smoke="jc-hold-note"]').fill("glass 14 x 22 in, kitchen window");
  const back = await form.locator('[data-hpd-smoke="jc-hold-date"]').inputValue();
  assert.match(back, /^\d{4}-\d{2}-\d{2}$/);
  assert.notEqual(new Date(`${back}T12:00:00Z`).getUTCDay(), 0, "not a Sunday");
  await form.locator('[data-hpd-smoke="jc-hold-save"]').click();
  const on = page.locator('[data-hpd-smoke="jc-hold-on"]');
  await on.waitFor({ timeout: 5000 });
  assert.match(await on.innerText(), /On hold · come back[\s\S]*Bring the glass \(measured\) · glass 14 x 22 in, kitchen window/);
  const o = await page.evaluate((j) => JSON.parse(localStorage.getItem("hpd-job-workflow-overrides-v2") || "{}")[j], JOB);
  assert.equal(o.ComeBackOn, back);
  assert.ok((o.FieldVisitHistory || []).some((h) => /On hold: 🪟 Bring the glass/.test(h.note)), "in the visit history");
  if (process.env.SHOTS) await on.screenshot({ path: `${process.env.SHOTS}/on-hold.png` });
  await on.locator('[data-hpd-smoke="jc-hold-clear"]').click();
  await page.locator('[data-hpd-smoke="jc-hold-open"]').waitFor({ timeout: 5000 });
  assert.deepEqual(errors, []);
  await c.close();
  console.log(`PASS on hold: started job → ⏸ Bring the glass + note + come back ${back} → card says On hold with the reason, in the history; ▶ We're back clears it; no on-the-way tenant text`);
} finally { await browser.close(); }
