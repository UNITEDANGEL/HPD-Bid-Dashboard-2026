// 📥 "After photos in" card on the Home screen (1 Dec): jobs whose worker's After photos came in (last 2 days), not sent to HPD yet.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  const page = await c.newPage();
  const ago = (h) => new Date(Date.now() - h * 3600000).toISOString();
  await page.route("**/data/COA_Fetcher_2026.json*", (r) => r.fulfill({ json: [] }));
  await page.route("**/data/sent_paperwork.json*", (r) => r.fulfill({ json: { jobs: { ZZ00033: { sentAt: "2026-11-30", count: 6 } } } }));
  await page.route("**/data/hpd_job_status.json*", (r) => r.fulfill({ json: { jobs: {} } }));
  await page.route("**/overrides*", (r) => r.fulfill({ json: { overrides: {
    ZZ00031: { WorkerAfterAt: ago(3.5), FieldOutcome: "WORK_COMPLETED" },
    ZZ00032: { WorkerAfterAt: ago(0.2), FieldOutcome: "PARTIAL_WORK" },
    ZZ00033: { WorkerAfterAt: ago(1) },            // already sent to HPD
    ZZ00034: { WorkerAfterAt: ago(80) },           // older than 2 days
    ZZ00035: { WorkerAfterAt: ago(2), PaperworkSentAt: ago(1) }, // sent from the app
  } } }));
  await page.goto(`${baseUrl}/`, { waitUntil: "networkidle" });
  const card = page.locator('[data-hpd-smoke="home-after-in"]');
  await card.waitFor({ timeout: 10000 });
  const rows = await card.locator('[data-hpd-smoke="home-after-in-row"]').allInnerTexts();
  assert.equal(rows.length, 2, rows.join(" | "));
  assert.match(rows[0], /ZZ00031: photos in 3h ago/);
  assert.match(rows[0], /Send to HPD/);
  assert.match(rows[1], /ZZ00032: photos in just now/);
  assert.match(await card.innerText(), /2 jobs with the worker.s After photos, not sent to HPD/);
  const href = await card.locator('[data-hpd-smoke="home-after-in-row"]').first().getAttribute("href");
  assert.ok(href && /ZZ00031/.test(href), `opens the paperwork: ${href}`);
  const box = await card.boundingBox();
  assert.ok(box && box.width <= 390, "card fits the iPhone width");
  console.log("PASS Home: After photos in card");
} finally {
  await browser.close();
}
