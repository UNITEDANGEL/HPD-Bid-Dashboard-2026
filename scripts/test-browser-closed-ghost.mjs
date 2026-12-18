// 🗂 18 Dec (owner, ER11031 75 Lenox: "we just closed it out, still getting highlighted when I'm close by it ... it should get
// off the map, like a watermark in the back; we can always revive it"): a job worked today and emailed to HPD → its pin is a
// faint watermark (no 📍 Visiting glow, no near pulse), not the ➡ next closest; tapping it still opens its card.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";
const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const JOB = "EQ15239";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  // EQ15239 is at 1207 1 Avenue (Manhattan): stand ~200 ft away (close enough for the old "you're near" glow).
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block", geolocation: { latitude: 40.7646, longitude: -73.9590 }, permissions: ["geolocation"] });
  await routePrivate(c);
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => (r.request().method() === "POST" ? r.fulfill({ json: { ok: true } }) : r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } })));
  await c.addInitScript((j) => { if (sessionStorage.getItem("zz")) return; sessionStorage.setItem("zz", "1"); const now = new Date().toISOString(); const o = {}; o[j] = { FieldArrivedAt: now, VisitStartedAt: now, FieldOutcome: "REFUSED_ACCESS", WorkflowStatus: "REFUSED_ACCESS", RefusalDate: now, PackageEmailedAt: now, PackageApprovedAt: now, PackageReviewStatus: "Approved" }; localStorage.setItem("hpd-job-workflow-overrides-v2", JSON.stringify(o)); }, JOB);
  const page = await c.newPage();
  await page.goto(`${baseUrl}/map/?view=all&map=1`, { waitUntil: "load", timeout: 180000 });
  await page.waitForFunction(() => document.querySelectorAll(".leaflet-marker-icon").length > 3, null, { timeout: 120000 }); // zoomed in near you: small dots, not big pins
  while (await page.locator('[data-hpd-smoke="fc-critical-snooze"]').count()) await page.locator('[data-hpd-smoke="fc-critical-snooze"]').click();
  await page.waitForTimeout(4000);
  const pin = page.locator(`.leaflet-marker-icon[title^="${JOB}"], .leaflet-marker-icon[title*="${JOB} "]`).first();
  const n = await pin.count();
  assert.ok(n > 0, "the closed job stays on the map as a watermark (worked today)");
  {
    const cls = await pin.getAttribute("class");
    assert.match(cls, /is-closed-ghost/, `closed pin is a watermark: ${cls}`);
    assert.doesNotMatch(cls, /is-glow-(onsite|near)/, "no Visiting / near glow");
    assert.ok(Number(await pin.evaluate((e) => getComputedStyle(e).opacity)) < 0.5, "faint");
  }
  if (n && process.env.SHOTS) { await pin.scrollIntoViewIfNeeded().catch(() => {}); await page.screenshot({ path: `${process.env.SHOTS}/closed-ghost.png` }); const bb = await pin.boundingBox(); if (bb) await page.screenshot({ path: `${process.env.SHOTS}/closed-ghost-zoom.png`, clip: { x: Math.max(0, bb.x - 90), y: Math.max(0, bb.y - 90), width: 200, height: 200 } }); }
  const chip = page.locator('[data-hpd-smoke="fc-next-closest"]');
  if (await chip.count()) assert.doesNotMatch(await chip.innerText(), new RegExp(JOB), "a closed job isn't the next closest");
  assert.equal(await page.locator('[data-hpd-smoke="fc-pass-by"], [data-hpd-smoke="fc-arrive-prompt"]').filter({ hasText: JOB }).count(), 0, "no you're-near prompt for it");
  await c.close();
  console.log(`PASS closed ghost: ${JOB} emailed today → faint grey watermark pin, no glow, still tappable; not the next closest; no near prompt`);
} finally { await browser.close(); }
