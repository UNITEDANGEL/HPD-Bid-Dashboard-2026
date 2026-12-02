// Browser test of 🛒 One store list for the whole day at iPhone size: Today's route shows "What to buy today"
// with What to buy for every open stop added up (one box of trash bags for the day), and 📋 copies it.
// The live status server and the road-routing service are answered here.
// Needs the app running. BASE_URL defaults to http://localhost:3000.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
const route = ["EQ18710", "EQ15239", "EQ24465"];

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(baseUrl).origin });
  await routePrivate(context);
  await context.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }));
  await context.route(/router\.project-osrm\.org/, (r) => r.fulfill({ json: { code: "NoRoute" } }));
  await context.addInitScript(({ route, today }) => {
    if (sessionStorage.getItem("seeded")) return;
    localStorage.setItem("hpd-today-route-v1", JSON.stringify({ settings: { date: today, start: "08:00", end: "17:00", minutes: 45, borough: "ALL" }, ids: route, origin: { point: { lat: 40.6966, lng: -73.8273 }, label: "office" } }));
    sessionStorage.setItem("seeded", "1");
  }, { route, today });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`${baseUrl}/map/?view=all&map=1`, { waitUntil: "load", timeout: 180000 });
  await page.waitForFunction(() => document.querySelectorAll(".leaflet-marker-icon, .fc-pin").length > 50, null, { timeout: 120000 });
  await page.locator('[data-hpd-smoke="fc-more-open"]').click(); await page.locator('[data-hpd-smoke="fc-route-open"]').click();
  const card = page.locator('[data-hpd-smoke="fc-route-buy"]');
  await card.waitFor({ timeout: 30000 });
  const summary = (await card.locator("summary").innerText()).replace(/\s+/g, " ");
  console.log("Card:", summary);
  assert.match(summary, /^🛒 What to buy today · [1-3] jobs?$/);
  await card.locator("summary").click();
  const items = await card.locator("li").allInnerTexts();
  console.log("Items:", items);
  assert.ok(items.length >= 2, "something to buy plus trash bags");
  assert.equal(items.filter((t) => /trash bags/.test(t)).length, 1, "one box of trash bags for the whole day");
  assert.match(items[items.length - 1], /^1 box contractor trash bags/);
  const box = await card.locator('[data-hpd-smoke="fc-route-buy-copy"]').boundingBox();
  assert.ok(box && box.height >= 44, "copy button is big enough to tap");
  await card.locator('[data-hpd-smoke="fc-route-buy-copy"]').click();
  await page.getByText("Store list copied: paste it in a text.").waitFor({ timeout: 5000 });
  const copied = (await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, "\n");
  console.log("Copied:", JSON.stringify(copied));
  assert.ok(copied.startsWith(`Store list ${today}\n- `), "the copied list has the day and the items");
  assert.ok(!/\bAPT\b|tenant/i.test(copied), "no tenant details in the copied list");
  // Clear the route: no stops, no store list.
  await page.locator('[data-hpd-smoke="fc-route-clear"]').click();
  await page.waitForTimeout(300);
  assert.equal(await card.count(), 0, "no store list without stops");
  assert.deepEqual(errors, []);
  console.log("Route store list test passed.");
} finally {
  await browser.close();
}
