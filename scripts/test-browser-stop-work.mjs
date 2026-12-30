// 🛑 STOP WORK and notices read from PDFs (owner, 8 Dec: "take a look at the stop work notices ... it needs to be on the
// map, highlighted and blinking. Also, I receive new 72 hour 24 hour notices"): a job with HPD's STOP WORK NOTICE is on
// the map whatever the filter, blinking red with "🛑 STOP WORK", and its job card says it first. Lewis's 7 Dec email named
// its jobs only inside the scanned PDFs: scripts/fetch_hpd_conversations.py adds "EQ12345 - 24 HR" lines from them, and
// the board gives each job its own row with its own 24 or 72 hours.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const STOP = "TEST-0001"; // the fake test job (always on the map, never closed)
const H24 = "ER02330";
const H72 = "EQ15073";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  const at = new Date(Date.now() - 2 * 3600000).toISOString();
  const msg = (subject, text, files) => ({ at, from: "Test Tracker <test.tracker@hpd.nyc.gov>", hpd: true, mine: false, subject, text, files });
  await routePrivate(context, { conversations: (d) => ({ ...d, threads: [
    { id: "test-stop-work", subject: `STOP WORK NOTICES- OMO#${STOP}`, omos: [STOP], kind: "past due", people: ["Test Tracker"], count: 1, lastAt: at, waiting: true,
      messages: [msg(`STOP WORK NOTICES- OMO#${STOP}`, `Kindly see attached STOP WORK NOTICE for OMO#${STOP}.\n\nJobs in the attached notices:\n${STOP} - STOP WORK (STOP WORK NOTICE- OMO#${STOP}.pdf)`, [`STOP WORK NOTICE- OMO#${STOP}.pdf`])] },
    { id: "test-pdf-ppn", subject: "24 & 72 HR POOR PERFORMANCE NOTICES", omos: [H24, H72], kind: "past due", people: ["Test Tracker"], count: 1, lastAt: at, waiting: true,
      messages: [msg("24 & 72 HR POOR PERFORMANCE NOTICES", `Kindly see attached 24 & 72 HR POOR PERFORMANCE NOTICES.\n\nJobs in the attached notices:\n${H24} - 24 HR (UNITED ANGEL-24 HR POOR PERFORMANCE NOTICES.pdf)\n${H72} - 72 HR (UNITED ANGEL- 72 HR POOR PERFORMANCE NOTICES.pdf)`, ["UNITED ANGEL-24 HR POOR PERFORMANCE NOTICES.pdf", "UNITED ANGEL- 72 HR POOR PERFORMANCE NOTICES.pdf"])] },
    ...d.threads.filter((t) => !/stop work/i.test(t.subject)),
  ] }) });
  await context.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }));
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?view=all&map=1`, { waitUntil: "load", timeout: 180000 });

  // 1. On the map, blinking red with its tag.
  const stopPin = page.locator(".leaflet-marker-icon.is-glow-stop");
  await stopPin.first().waitFor({ timeout: 30000 });
  assert.ok(await stopPin.count() >= 1);
  assert.ok((await page.locator(".is-glow-stop .fc-glow-tag").allInnerTexts()).includes("🛑 STOP WORK"), "tag on the pin");
  // (The pins are redrawn now and then: read them once they've settled.)
  let anims = [];
  for (let i = 0; i < 20; i += 1) {
    anims = await stopPin.evaluateAll((els) => els.map((e) => `${e.className} => ${getComputedStyle(e.querySelector(".fc-pin") || e).animationName}`));
    if (anims.length && anims.every((a) => / => fc-stop-blink$/.test(a))) break;
    await page.waitForTimeout(500);
  }
  assert.ok(anims.length && anims.every((a) => / => fc-stop-blink$/.test(a)), `the pins blink: ${anims.join(" | ")}`);

  // 2. Still there with a notices filter on (Payment rejected shows only those jobs).
  await page.locator('[data-hpd-smoke="fc-notices-open"]').click();
  await page.locator('[data-hpd-smoke="fc-nside-list"], [data-hpd-smoke="fc-notice-change"], [data-hpd-smoke="fc-notice-pick-rejected"]').first().waitFor({ timeout: 15000 });
  if (await page.locator('[data-hpd-smoke="fc-nside-list"], [data-hpd-smoke="fc-notice-change"]').first().isVisible().catch(() => false)) { { const l = page.locator('[data-hpd-smoke="fc-nside-list"]'); if (await l.count()) await l.click(); } await page.locator('[data-hpd-smoke="fc-notice-change"]').click(); };
  await page.locator('[data-hpd-smoke="fc-notice-pick-rejected"]').click();
  await page.waitForTimeout(1500);
  assert.ok(await stopPin.count() >= 1, "a stop work job stays on the map with a filter on");
  // No red "Hide" pill on the list (8 Dec): a small arrow on its top line.
  assert.equal(await page.locator('[data-hpd-smoke="fc-notice-tray-toggle"]', { hasText: "Hide" }).count(), 0, "no Hide button");

  // 3. The board: one row per job read from the PDFs, each with its own hours.
  await page.locator('[data-hpd-smoke="fc-notice-board-open"]').first().click();
  const board = page.locator('[data-hpd-smoke="fc-board"]');
  await board.waitFor({ timeout: 15000 });
  // (A job can have older notices too: the new ones are the rows with the right hours.)
  await board.locator('[data-hpd-smoke="fc-board-sides"]').waitFor({ timeout: 15000 });
  const found = { 24: false, 72: false };
  for (const side of ["tosend", "waiting", "replied", "done"]) {
    await board.locator(`[data-hpd-smoke="fc-board-side-${side}"]`).click();
    await page.waitForTimeout(400);
    if (await board.locator(`[data-hpd-smoke="fc-board-row"][data-omo="${H24}"].is-24h`).count()) found[24] = true;
    if (await board.locator(`[data-hpd-smoke="fc-board-row"][data-omo="${H72}"].is-72h`).count()) found[72] = true;
  }
  assert.ok(found[24], "24-hour row from the 24 HR PDF");
  assert.ok(found[72], "72-hour row from the 72 HR PDF");
  await board.locator('[data-hpd-smoke="fc-board-close"]').click();

  // 4. Its job card says it first.
  await page.goto(`${baseUrl}/map/?view=all&map=1&job=${STOP}`, { waitUntil: "load", timeout: 180000 });
  const banner = page.locator('[data-hpd-smoke="jc-stop-banner"]');
  await banner.waitFor({ timeout: 30000 });
  assert.match(await banner.innerText(), /STOP WORK · HPD sent a stop work notice .+ Don't work on this job\./);
  // ✅ Resolved (owner, 8 Dec: "all notices need to have a close button"): two taps, then a green line with Undo, and the
  // pin stops blinking.
  const resolve = banner.locator('[data-hpd-smoke="jc-stop-resolve"]');
  await resolve.click();
  assert.match(await resolve.innerText(), /Tap again/);
  await resolve.click();
  const resolved = page.locator('[data-hpd-smoke="jc-stop-resolved"]');
  await resolved.waitFor({ timeout: 10000 });
  assert.match(await resolved.innerText(), /you marked it resolved/);
  await page.waitForFunction(() => !document.querySelector(".leaflet-marker-icon.is-glow-stop"), null, { timeout: 15000 });
  await resolved.locator('[data-hpd-smoke="jc-stop-undo"]').click();
  await banner.waitFor({ timeout: 10000 });
  // 5. Answered (owner, 8 Dec: "I already answered the stop work notice it's still blinking ... auto close"): after the notice
  // you emailed its AFF INVOICE and HPD isn't waiting on you: no blinking, and the card says it's answered in green.
  const c2 = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  const later = new Date(Date.now() - 1 * 3600000).toISOString();
  await routePrivate(c2, { conversations: (d) => ({ ...d, threads: [
    { id: "test-stop-answered", subject: `STOP WORK NOTICES- OMO#${STOP}`, omos: [STOP], kind: "past due", people: ["Test Tracker"], count: 2, lastAt: later, waiting: false,
      messages: [msg(`STOP WORK NOTICES- OMO#${STOP}`, `Kindly see attached STOP WORK NOTICE for OMO#${STOP}.`, [`STOP WORK NOTICE- OMO#${STOP}.pdf`]),
        { at: later, from: "Me <me@example.com>", hpd: false, mine: true, subject: `Re: STOP WORK NOTICES- OMO#${STOP}`, text: "Please see the attached affidavit and invoice.", files: [`${STOP} AFF INVOICE.pdf`] }] },
    ...d.threads.filter((t) => !/stop work/i.test(t.subject)),
  ] }) });
  await c2.route(/hpd-status-worker\.[^/]+\.workers\.dev/,(r) => r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }));
  const p2 = await c2.newPage();
  p2.on("pageerror", (e) => errors.push(e.message));
  await p2.goto(`${baseUrl}/map/?view=all&map=1&job=${STOP}`, { waitUntil: "load", timeout: 180000 });
  const answered = p2.locator('[data-hpd-smoke="jc-stop-answered"]');
  await answered.waitFor({ timeout: 30000 });
  assert.match(await answered.innerText(), /answered: paperwork sent/);
  assert.equal(await p2.locator('[data-hpd-smoke="jc-stop-banner"]').count(), 0, "no red banner once answered");
  assert.equal(await p2.locator(".leaflet-marker-icon.is-glow-stop").count(), 0, "an answered stop work job doesn't blink");
  await c2.close();
  assert.deepEqual(errors, []);
  console.log(`PASS stop work: ${STOP} blinks red "🛑 STOP WORK" on the map (also with a notices filter on), its card says it first; the PDF notice gave ${H24} 24 h and ${H72} 72 h rows; no Hide button; ✅ Resolved (two taps, Undo) stops it; answered one stops blinking`);
} finally {
  await browser.close();
}
