// 📅 18 Dec (owner, ER00862): his door photo came in as a BEFORE photo stamped today on a No access package whose tries were in
// July; the email went out with today's date and BEFORE on it. Now the paperwork page asks: "The no access photo says <today>.
// Your affidavit says 07/28/2026. Put 07/28/2026 on it?" The package waits for the answer; the answer is kept.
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
  const page = await c.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/paperwork/?job=${JOB}&outcome=NO_ACCESS`, { waitUntil: "load", timeout: 180000 });
  await page.waitForFunction((j) => document.body.innerText.includes(j), JOB, { timeout: 60000 });
  const dataUrl = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=";
  const today = new Date();
  await page.evaluate(([job, url, at]) => new Promise((res) => { const q = indexedDB.open("hpd-field-photos-v1"); q.onsuccess = () => { const st = q.result.transaction("photos", "readwrite").objectStore("photos"); st.put({ id: "worker-door-1", jobId: job, kind: "before", mediaType: "image", evidenceLabel: "Before Work Evidence", address: "", location: "Entrance door", borough: "", name: job + " before.jpg", type: "image/jpeg", size: 200, dataUrl: url, capturedAt: at, stamped: true }); st.transaction.oncomplete = () => res(); }; }), [JOB, dataUrl, today.toISOString()]);
  await page.reload({ waitUntil: "load" });
  await page.waitForFunction((j) => document.body.innerText.includes(j), JOB, { timeout: 60000 });
  for (const [s, v] of [["paperwork-attempt-1", "2026-07-20"], ["paperwork-attempt-2", "2026-07-28"]]) { const b = page.locator(`[data-hpd-smoke="${s}"]`); await b.waitFor({ timeout: 20000 }); await b.fill(v); }
  const ask = page.locator('[data-hpd-smoke="paperwork-photo-date"]');
  await ask.waitFor({ timeout: 20000 });
  const mmdd = `${String(today.getMonth() + 1).padStart(2, "0")}/${String(today.getDate()).padStart(2, "0")}/${today.getFullYear()}`;
  const text = await ask.innerText();
  assert.match(text, new RegExp(`The no access photo says ${mmdd.replace(/\//g, "\\/")}\\. Your affidavit says 07\\/28\\/2026\\.`), text);
  assert.match(text, /Put 07\/28\/2026 on the photo in the email/);
  assert.equal(await ask.getAttribute("data-choice"), "ask");
  // Generate before answering: it stops and points at the question.
  const gen = page.locator('[data-hpd-smoke="paperwork-generate-full-package"]');
  if (!(await gen.isVisible())) await page.locator('[data-hpd-smoke="paperwork-more-options"] summary').click();
  if (await gen.isEnabled()) {
    await gen.click();
    await page.waitForFunction(() => /First answer the photo date question/.test(document.body.innerText), null, { timeout: 30000 });
  }
  await page.locator('[data-hpd-smoke="paperwork-photo-date-match"]').click();
  assert.equal(await ask.getAttribute("data-choice"), "match");
  assert.match(await page.locator('[data-hpd-smoke="paperwork-photo-date-picked"]').innerText(), /will say 07\/28\/2026 and NO ACCESS/);
  // Kept for this job (after a reload it is still answered).
  await page.reload({ waitUntil: "load" });
  for (const [s, v] of [["paperwork-attempt-1", "2026-07-20"], ["paperwork-attempt-2", "2026-07-28"]]) { const b = page.locator(`[data-hpd-smoke="${s}"]`); await b.waitFor({ timeout: 20000 }); await b.fill(v); }
  await ask.waitFor({ timeout: 20000 });
  assert.equal(await ask.getAttribute("data-choice"), "match", "remembered");
  // ⚡ 18 Dec (owner: "it doesn't need to show me all these extra steps"): No access package = the job, then Send, then the pages;
  // no photo choice, no checklist, no "Not done".
  const gen2 = page.locator('[data-hpd-smoke="paperwork-generate-full-package"]');
  if (!(await gen2.isVisible())) await page.locator('[data-hpd-smoke="paperwork-more-options"] summary').click();
  await gen2.click();
  await page.locator('[data-hpd-smoke="paperwork-package-review"]').waitFor({ timeout: 90000 });
  assert.match(await page.locator('[data-hpd-smoke="paperwork-package-page"]').getAttribute("class"), /is-quick-close/);
  assert.equal(await page.locator('[data-hpd-smoke="paperwork-checklist"]').count(), 0, "no checklist");
  assert.equal(await page.locator('[data-hpd-smoke="paperwork-package-contents"]').count(), 0, "no before/after choice");
  assert.equal(await page.locator('[data-hpd-smoke="paperwork-not-done"]').count(), 0, "no Not done");
  const sendY = (await page.locator('[data-hpd-smoke="paperwork-approve-save"]').boundingBox()).y;
  const pagesY = (await page.locator('[data-hpd-smoke="paperwork-package-pages"]').boundingBox()).y;
  assert.ok(sendY < pagesY, `Send (${sendY}) above the pages (${pagesY})`);
  assert.equal(await page.locator(".package-charge-card").first().isVisible().catch(() => false), false, "the form steps aside");
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/quick-close.png` });
  assert.deepEqual(errors, []);
  console.log("PASS photo date ask: worker's BEFORE door photo on a No access package → asks to put the 2nd try day (07/28/2026); the package waits for the answer; kept; the review = job, Send, pages (no checklist, no photo choice)");
} finally {
  await browser.close();
}
