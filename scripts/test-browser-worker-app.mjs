// 📲 The worker's own Home Screen app (owner, 13 Dec: "the worker gets his own app icon ... your app never opens on top of
// his"): /worker/ links its own manifest (My jobs, /worker/ only), and opening /worker/ with no link shows the job list
// this phone keeps. His job page: the work and the spot come right after Navigate.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  const page = await c.newPage();
  await page.goto(`${baseUrl}/worker/#w=EQ15239.1a2.ABCDEFGHIJKLMNOPQRSTUV.4B~EQ15489.1a2.ABCDEFGHIJKLMNOPQRSTUV`, { waitUntil: "load" });
  await page.locator('[data-hpd-smoke="worker-list"]').waitFor({ timeout: 30000 });
  const href = await page.locator('link[rel="manifest"]').getAttribute("href");
  assert.equal(href, "/worker.webmanifest", "worker page has its own app");
  const m = await (await page.request.get(`${baseUrl}/worker.webmanifest`)).json();
  assert.equal(m.start_url, "/worker/");
  assert.equal(m.scope, "/worker/");
  assert.equal(await page.locator('meta[name="apple-mobile-web-app-title"]').getAttribute("content"), "My jobs");

  // The Home Screen icon opens /worker/ with no link: his list comes back.
  await page.goto(`${baseUrl}/worker/`, { waitUntil: "load" });
  await page.locator('[data-hpd-smoke="worker-list"]').waitFor({ timeout: 30000 });
  assert.equal(await page.locator('[data-hpd-smoke="worker-list-job"]').count(), 2, "both jobs on the icon's list");
  // 🔔 13 Dec plan item 4: his list offers to ring his phone for new jobs; the New job alert (?new=) says to open the message.
  await page.locator('[data-hpd-smoke="worker-alerts-on"]').waitFor({ timeout: 30000 });
  await page.goto(`${baseUrl}/worker/?new=EQ99999`, { waitUntil: "load" });
  await page.locator('[data-hpd-smoke="worker-new-job"]').waitFor({ timeout: 30000 });
  assert.match(await page.locator('[data-hpd-smoke="worker-new-job"]').innerText(), /EQ99999.*open his message/i);
  assert.equal(await page.locator('[data-hpd-smoke="worker-list-job"]').count(), 2, "his list stays under it");

  // His job: Navigate, then the work.
  await page.locator('[data-hpd-smoke="worker-list-job"][data-job="EQ15489"]').click();
  await page.locator('[data-hpd-smoke="worker-nav"]').waitFor({ timeout: 30000 });
  await page.locator('[data-hpd-smoke="worker-work"]').waitFor({ timeout: 30000 });
  const order = await page.evaluate(() => { const n = document.querySelector('[data-hpd-smoke="worker-nav"]'), w = document.querySelector('[data-hpd-smoke="worker-work"]'), clock = document.querySelector('[data-hpd-smoke="worker-clock"]'); return { navFirst: !!(n && w && (n.compareDocumentPosition(w) & 4)), workBeforeClock: !clock || !!(w && (w.compareDocumentPosition(clock) & 4)) }; });
  assert.ok(order.navFirst, "the work comes after Navigate");
  assert.ok(order.workBeforeClock, "the work comes before the buttons");
  // The alert for a job this phone already has opens that job.
  await page.goto(`${baseUrl}/worker/?new=EQ15489`, { waitUntil: "load" });
  await page.locator('[data-hpd-smoke="worker-id"]').waitFor({ timeout: 30000 });
  assert.equal((await page.locator('[data-hpd-smoke="worker-id"]').innerText()).trim(), "EQ15489", "the New job alert opens the job");
  console.log("PASS worker app: own icon (My jobs, /worker/ only), icon opens his 2-job list, job page = Navigate, the work, then the buttons; 🔔 new-job alerts button and the alert opens the job");
} finally {
  await browser.close();
}
