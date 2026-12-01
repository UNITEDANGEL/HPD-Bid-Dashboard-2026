// 🔕 Fewer pop-ups (owner, 1 Dec: "I only need to see the notification if the bid is not sent. You don't need to send me
// notification for everything"): Claude's "Working on it" notes no longer pop up over the map; only "finished" or
// "needs your answer" do (scripts/test-browser-claude-progress.mjs). Also: the app never reloads itself while open.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const now = new Date().toISOString();
const overrides = {
  "CHANGE-REQUEST-20261201180000": { at: "2026-12-01T18:00:00.000Z", text: "fewer pop-ups" },
  "CHANGE-REPLY-20261201180000": { status: "Working on it", updates: [{ at: now, text: "Building the slim alert bar now." }], steps: [{ text: "Build", done: false }] },
};
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await routePrivate(c);
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.request().method() === "POST" ? r.fulfill({ json: { ok: true } }) : r.fulfill({ json: { ok: true, overrides, accepted: [] } }));
  await c.addInitScript(() => { try { localStorage.setItem("hpd-claude-heard", "2026-12-01T00:00:00.000Z"); } catch { /* */ } window.__loads = (window.__loads || 0) + 1; });
  const page = await c.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let loads = 0;
  page.on("load", () => { loads++; });
  await page.goto(`${baseUrl}/map/?view=all&map=1`, { waitUntil: "load", timeout: 180000 });
  await page.waitForFunction(() => document.querySelectorAll(".leaflet-marker-icon, .fc-pin").length > 3, null, { timeout: 120000 });
  await page.waitForTimeout(8000);
  assert.equal(await page.locator('[data-hpd-smoke="fc-hpd-ping"][data-kind="claude"]').count(), 0, "a Working on it note stays quiet");
  assert.equal(loads, 1, "the app did not reload itself while open");
  assert.deepEqual(errors, []);
  await c.close();
  console.log("PASS quiet Claude notes: \"Working on it\" doesn't pop up over the map; the app stays open (no reload)");
} finally {
  await browser.close();
}
