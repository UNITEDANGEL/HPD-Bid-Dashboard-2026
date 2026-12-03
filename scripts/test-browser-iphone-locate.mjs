// 📍 "could not get my location on iphone" (owner, 3 Dec). An iPhone indoors times out on the precise (GPS) fix: the map
// now asks for the normal (Wi-Fi / cell) location and puts you on the map anyway; 📍 Locate does the same. When the
// iPhone blocks location, the line says where in Settings to switch it on (Chrome › While Using the App).
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/120.0 Mobile/15E148 Safari/604.1";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
async function open(mode) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block", userAgent: UA });
  await routePrivate(context);
  await context.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }));
  await context.addInitScript((m) => {
    window.__asks = [];
    const pos = { coords: { latitude: 40.7128, longitude: -74.006, accuracy: 70, speed: 0 }, timestamp: Date.now() };
    const answer = (ok, err, o) => {
      window.__asks.push(o && o.enableHighAccuracy ? "precise" : "normal");
      setTimeout(() => {
        if (m === "denied") err && err({ code: 1, message: "denied" });
        else if (o && o.enableHighAccuracy) err && err({ code: 3, message: "timeout" }); // GPS indoors: times out
        else ok(pos);
      }, 60);
    };
    Object.defineProperty(navigator, "geolocation", { configurable: true, value: { getCurrentPosition: answer, watchPosition: (a, b, o) => { answer(a, b, o); return 7; }, clearWatch: () => {} } });
  }, mode);
  const page = await context.newPage();
  page.setDefaultTimeout(60000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?view=all&map=1`, { waitUntil: "load", timeout: 180000 });
  await page.locator('[data-hpd-smoke="fc-more-open"]').waitFor({ timeout: 60000 });
  for (const ok of await page.locator('[data-hpd-smoke="fc-hpd-ping-ok"]').all()) await ok.click().catch(() => {});
  return { context, page, errors };
}
try {
  // 1. GPS times out: you're on the map from the normal location, no error line.
  let { context, page, errors } = await open("timeout");
  await page.locator(".fc-you-marker").first().waitFor({ state: "attached", timeout: 20000 });
  const asks = await page.evaluate(() => window.__asks);
  assert.equal(asks[0], "precise", "precise asked first");
  assert.ok(asks.includes("normal"), `then the normal location: ${asks}`);
  assert.equal(await page.locator('[data-hpd-smoke="fc-locate-help"]').count(), 0, "no 'couldn't get your location'");
  assert.deepEqual(errors, []);
  await context.close();
  // 2. Blocked: Locate says where in the iPhone's Settings, and the line stays up long enough to follow it.
  ({ context, page, errors } = await open("denied"));
  const help = page.locator('[data-hpd-smoke="fc-locate-help"]');
  await help.waitFor({ timeout: 20000 });
  assert.match(await help.innerText(), /Settings › Privacy & Security › Location Services.*Chrome › While Using the App.*Precise Location/);
  await page.waitForTimeout(7000);
  assert.equal(await help.count(), 1, "still there after 7 s");
  await page.locator('[aria-label="Locate me"]').click();
  await page.waitForTimeout(500);
  assert.match(await help.innerText(), /Location Services/);
  assert.deepEqual(errors, []);
  await context.close();
  console.log("PASS iPhone location: GPS timeout -> normal location puts you on the map; blocked -> says Settings › Privacy & Security › Location Services › Chrome › While Using the App");
} finally {
  await browser.close();
}
