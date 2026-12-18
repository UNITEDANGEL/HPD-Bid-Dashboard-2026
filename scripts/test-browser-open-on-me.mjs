// 📍 18 Dec (owner: "the app needs to auto zoom to my location every time I open it ... on the job where I am and pointing
// me to the next closest job"): GPS in Brooklyn → the map frames you and the closest open job; ➡ Next closest opens it.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";
const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const me = { latitude: 40.6375, longitude: -73.9676 };
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block", geolocation: me, permissions: ["geolocation"] });
  await routePrivate(c);
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => (r.request().method() === "POST" ? r.fulfill({ json: { ok: true } }) : r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } })));
  // An old saved view far away (the Bronx): opening must still come to you.
  await c.addInitScript(() => { if (!sessionStorage.getItem("zz")) { sessionStorage.setItem("zz", "1"); localStorage.setItem("hpd-map-view-v1", JSON.stringify({ lat: 40.86, lng: -73.88, zoom: 13 })); } });
  const page = await c.newPage();
  await page.goto(`${baseUrl}/map/?view=all&map=1`, { waitUntil: "load", timeout: 180000 });
  await page.waitForFunction(() => document.querySelectorAll(".leaflet-marker-icon, .fc-pin").length > 3, null, { timeout: 120000 });
  while (await page.locator('[data-hpd-smoke="fc-critical-snooze"]').count()) await page.locator('[data-hpd-smoke="fc-critical-snooze"]').click();
  const chip = page.locator('[data-hpd-smoke="fc-next-closest"]');
  await chip.waitFor({ timeout: 30000 });
  const text = (await chip.innerText()).replace(/\s+/g, " ").trim();
  assert.match(text, /Next closest: [A-Z]{2}\d{5} · [\d.]+ (mi|ft)/);
  await page.waitForTimeout(1500);
  const meBox = await page.locator(".fc-you-are-here-dot").first().boundingBox().catch(() => null);
  assert.ok(meBox, "your dot is on the map");
  if (meBox) assert.ok(meBox.y > 0 && meBox.y < 844 && meBox.x > 0 && meBox.x < 390, `you are on screen (${JSON.stringify(meBox)})`);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/open-on-me.png` });
  const id = /([A-Z]{2}\d{5})/.exec(text)[1];
  await chip.click();
  await page.locator("#fc-job-card").waitFor({ timeout: 15000 });
  assert.match(await page.locator("#fc-job-card").innerText(), new RegExp(id));
  await c.close();
  console.log(`PASS open on me: saved Bronx view ignored, the map frames you (Brooklyn) and ➡ ${text.replace(/\s*✕$/, "")}; one tap opens it`);
} finally { await browser.close(); }
