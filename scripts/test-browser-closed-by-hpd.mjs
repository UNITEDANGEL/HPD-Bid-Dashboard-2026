// ✅ 21 Dec (owner: "ER01282 is dimmed out ... I want to see all jobs that have not been gone to ... some may already have
// updates so I need a button to manually close them"): a never-visited job is a normal pin (not faded), and its card has
// "Already closed at HPD? Take it off the map": first tap asks again, second tap archives it (off the map, not deleted).
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 400, height: 860 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await routePrivate(c);
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }));
  const page = await c.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?view=all&map=1`, { waitUntil: "load", timeout: 180000 });
  await page.waitForFunction(() => document.querySelectorAll(".leaflet-marker-icon").length > 3, null, { timeout: 90000 });
  // No faded "old" pins any more.
  assert.equal(await page.locator(".leaflet-marker-icon.is-old").count(), 0, "never-visited jobs are not faded");
  // A never-visited job's card: the quiet close button under Waze / Google Maps.
  await page.goto(`${baseUrl}/map/?omo=TEST-0001`, { waitUntil: "load", timeout: 180000 });
  const btn = page.locator('[data-hpd-smoke="jc-closed-by-hpd"]');
  await btn.waitFor({ timeout: 90000 });
  assert.match(await btn.innerText(), /Already closed at HPD\? Take it off the map/);
  const gb = await page.locator('[data-hpd-smoke="jc-go-apps"]').boundingBox(), bb = await btn.boundingBox();
  assert.ok(gb && bb && bb.y > gb.y, "under Waze / Google Maps");
  await btn.click();
  assert.match(await btn.innerText(), /Tap again/, "first tap only asks again");
  await btn.click();
  await page.waitForFunction(() => {
    const o = JSON.parse(localStorage.getItem("hpd-job-workflow-overrides-v2") || "{}");
    return Boolean(o["TEST-0001"]?.ArchivedFromMap);
  }, null, { timeout: 15000 });
  assert.deepEqual(errors, []);
  console.log("PASS closed by HPD: never-visited jobs not faded; card button takes a job off the map in two taps (archived)");
} finally {
  await browser.close();
}
