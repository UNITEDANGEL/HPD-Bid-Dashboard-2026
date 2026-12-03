// 📍 The You dot never covers the pins (owner, 3 Dec: "my location where it says you is overlapping the whatever's on the
// bottom ... nothing should be overlapping, and I need better pins"). Standing a short walk from a job in the busiest spot:
// the "You" word sits under the blue dot (a pin and its words sit above and right of its tip), and no pin's words are drawn
// on top of or under the You dot; a job you're at still glows. Pins have a shadow on the ground under the tip.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const data = await (await fetch(`${baseUrl}/data/COA_Fetcher_2026.json`)).json();
  const rows = (Array.isArray(data) ? data : data.jobs || []).filter((j) => Number(j.Latitude) && Number(j.Longitude));
  assert.ok(rows.length > 5, "jobs with a location");
  // The job with the most other jobs around it (the place pins pile up).
  const near = (a) => rows.filter((b) => Math.abs(b.Latitude - a.Latitude) < 0.004 && Math.abs(b.Longitude - a.Longitude) < 0.005).length;
  const spot = rows.map((j) => [j, near(j)]).sort((a, b) => b[1] - a[1])[0][0];
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block", geolocation: { latitude: Number(spot.Latitude) - 0.0006, longitude: Number(spot.Longitude), accuracy: 20 }, permissions: ["geolocation"] });
  await routePrivate(c);
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }));
  const page = await c.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?view=all&map=1`, { waitUntil: "load", timeout: 180000 });
  await page.locator(".fc-you-marker").first().waitFor({ state: "attached", timeout: 60000 });
  await page.waitForFunction(() => document.querySelectorAll(".fc-label-marker, .fc-dot-marker").length > 2, null, { timeout: 120000 });
  await page.waitForTimeout(1500);
  const r = await page.evaluate(() => {
    const box = (el) => { const b = el.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom }; };
    const hit = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
    const dot = box(document.querySelector(".fc-you-are-here-dot"));
    const label = box(document.querySelector(".fc-you-are-here-label"));
    const covered = [];
    for (const m of document.querySelectorAll(".fc-label-marker")) {
      if (/is-glow/.test(m.className)) continue; // a job you're at / a notice glows whatever room there is
      for (const part of m.querySelectorAll(".fc-pin-head, .fc-pin-chip, .fc-days-badge, .fc-fin-tag, .fc-needs-after, .fc-worker-new, .fc-access-tag")) {
        const p = box(part);
        if (hit(p, dot) || hit(p, label)) covered.push(`${m.getAttribute("title")?.split(" - ")[0]} ${part.className}`);
      }
    }
    const pin = document.querySelector(".fc-pin");
    return { dot, label, covered, shadow: pin ? getComputedStyle(pin, "::after").content : "none" };
  });
  assert.ok(r.label.t >= r.dot.b - 1, `"You" sits under the dot: label top ${r.label.t}, dot bottom ${r.dot.b}`);
  assert.deepEqual(r.covered, [], "no pin's words on top of or under the You dot");
  assert.notEqual(r.shadow, "none", "pins have a ground shadow");
  assert.deepEqual(errors, []);
  console.log(`PASS You dot: "You" under the dot, no pin words over it near ${spot.OMO}, pins have a ground shadow`);
} finally {
  await browser.close();
}
