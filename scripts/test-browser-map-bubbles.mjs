// 🫧 22 Dec (owner picked style 5 + group bubbles): zoomed out, close jobs are bubbles with a count; tap one: the map zooms in and
// its jobs show as big-number pins (or smaller bubbles); zoomed in close the pin has the kind-of-work picture.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";
const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const browser = await chromium.launch();
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await routePrivate(c);
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => (r.request().method() === "POST" ? r.fulfill({ json: { ok: true } }) : r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } })));
  const page = await c.newPage();
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?view=all&map=1`, { waitUntil: "load", timeout: 180000 });
  await page.waitForFunction(() => document.querySelectorAll(".leaflet-marker-icon").length > 3, null, { timeout: 120000 });
  while (await page.locator('[data-hpd-smoke="fc-critical-snooze"]').count()) await page.locator('[data-hpd-smoke="fc-critical-snooze"]').first().click();
  await page.locator('[data-hpd-smoke="fc-borough-bar"] button[aria-label="Bronx"]').click();
  await page.locator(".fc-bubble-marker").first().waitFor({ timeout: 45000 }); // the jobs' statuses can load late on a busy computer
  await page.waitForTimeout(3000);
  const look = () => page.evaluate(() => {
    const b = [...document.querySelectorAll(".fc-bubble-marker")].map((m) => { const r = m.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, s: r.width, n: Number(m.textContent), label: m.getAttribute("aria-label") }; });
    const hidden = document.querySelectorAll(".is-bubbled").length;
    const nums = [...document.querySelectorAll(".fc-pin-num[data-days]")].filter((e) => e.getBoundingClientRect().width).map((e) => e.textContent);
    return { b, hidden, nums, trades: document.querySelectorAll(".fc-pin-head svg").length };
  });
  const out = await look();
  assert.ok(out.b.length > 0, `bubbles on the Bronx: ${JSON.stringify(out)}`);
  assert.equal(out.b.reduce((a, b) => a + b.n, 0), out.hidden, "the counts add up to the joined jobs");
  for (const [i, a] of out.b.entries()) for (const b of out.b.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= (a.s + b.s) / 2 - 1, "bubbles don't touch");
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/bubbles-out.png` });
  // Tap the biggest bubble a finger can reach until the jobs show.
  let now = out;
  for (let i = 0; i < 5 && now.b.length; i++) {
    const spot = await page.evaluate(() => { const l = [...document.querySelectorAll(".fc-bubble-marker")].map((m) => ({ m, n: Number(m.textContent), r: m.getBoundingClientRect() })).sort((a, b) => b.n - a.n); for (const { m, r } of l) { const x = r.x + r.width / 2, y = r.y + r.height / 2; if (m.contains(document.elementFromPoint(x, y))) return { x, y }; } return null; });
    assert.ok(spot || i > 0, "a bubble can be tapped");
    if (!spot) break;
    await page.touchscreen.tap(spot.x, spot.y);
    await page.waitForTimeout(1500);
    now = await look();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/bubbles-in${i + 1}.png` });
  }
  assert.ok(now.nums.length > 0, `after tapping, big-number pins: ${JSON.stringify(now)}`);
  assert.ok(now.nums.every((t) => /^(\d+(LATE|LEFT)|DUETODAY)$/.test(t)), `numbers: ${now.nums.join(" | ")}`);
  // Close up: the kind of work as a small picture on the pin.
  const rows = await (await fetch(`${baseUrl}/data/COA_Fetcher_2026.json`)).json();
  const list = Array.isArray(rows) ? rows : rows.jobs || [];
  const shown = await page.evaluate(() => [...document.querySelectorAll(".leaflet-marker-icon[title]")].filter((m) => m.querySelector(".fc-pin-num[data-days]")).map((m) => m.title.split(" ")[0]));
  const near = list.find((j) => shown.includes(j.OMO) && Number(j.Latitude) && /door|lock|window|paint|plaster/i.test(j.JobDescription || ""));
  assert.ok(near, "a job on the map with door / window / paint work");
  await page.evaluate((v) => localStorage.setItem("hpd-map-view-v1", JSON.stringify(v)), { lat: Number(near.Latitude), lng: Number(near.Longitude), zoom: 16 });
  await page.reload({ waitUntil: "load" });
  await page.locator(".fc-pin-head svg").first().waitFor({ timeout: 45000 });
  const tiles = await page.locator(".fc-pin-head").evaluateAll((els) => els.map((e) => ({ icon: Boolean(e.querySelector("svg")?.childElementCount), word: e.querySelector(".fc-pin-num i")?.textContent, clipped: [...e.querySelectorAll(".fc-pin-num, .fc-pin-num i")].some((t) => t.scrollWidth > e.clientWidth) })));
  assert.ok(tiles.every((t) => t.icon && t.word && !t.clipped), `every pin has an icon and a word that fits: ${JSON.stringify(tiles)}`);
  const trades = tiles.map((t) => t.word);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/bubbles-close.png` });
  assert.deepEqual(errors, []);
  await c.close();
  console.log(`PASS map bubbles: ${out.b.length} bubbles for ${out.hidden} jobs, tap zooms in to ${now.nums.length} number pins ; close up ${trades.length} with a work picture (${trades.join(" ")})`);
} finally { await browser.close(); }
