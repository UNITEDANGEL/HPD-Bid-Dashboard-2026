// 🐆 Luxury-car look (owner, 1 Dec: "I want this app to look like the Jaguar"): black, brushed silver and racing green
// over the glow theme. The page's colors are the new ones, the job card's top line no longer moves, no page errors.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await routePrivate(c);
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }));
  const page = await c.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?view=all&map=1`, { waitUntil: "load", timeout: 180000 });
  await page.waitForFunction(() => document.querySelectorAll(".leaflet-marker-icon, .fc-pin").length > 3, null, { timeout: 120000 });
  const vars = await page.evaluate(() => { const s = getComputedStyle(document.documentElement); return { green: s.getPropertyValue("--lux-green").trim(), a: s.getPropertyValue("--glow-a").trim() }; });
  assert.equal(vars.green, "#0f7a52", "racing green is set");
  assert.equal(vars.a, "#0f7a52", "the glow accent is racing green, not purple");
  // A job card: black glass, a still silver line on top.
  await page.evaluate(() => { const d = document.createElement("div"); d.className = "fc-job-sheet"; d.id = "jag-probe"; document.querySelector(".fc-app").appendChild(d); });
  const sheet = await page.locator("#jag-probe").evaluate((n) => ({ bg: getComputedStyle(n).backgroundImage, anim: getComputedStyle(n, "::before").animationName }));
  assert.match(sheet.bg, /rgba\(21, 24, 27/, "job card is black glass");
  assert.equal(sheet.anim, "none", "top line doesn't move");
  assert.deepEqual(errors, []);
  await c.close();
  console.log("jaguar look ok");
} finally {
  await browser.close();
}
