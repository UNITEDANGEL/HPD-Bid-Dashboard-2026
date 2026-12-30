// 📍 25 Dec (owner: "I don't like you clutter together the pins into numbers"): zoomed out, every job has its own pin or dot, no
// group counts; every big pin has the kind-of-work icon and a word that fits.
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
  // The jobs' statuses load a few seconds after the first pins.
  await page.waitForFunction(() => document.querySelectorAll(".fc-pin-num[data-days]").length > 1, null, { timeout: 45000 });
  await page.waitForTimeout(3000);
  const look = () => page.evaluate(() => {
    const all = [...document.querySelectorAll(".leaflet-marker-icon.fc-label-marker, .leaflet-marker-icon.fc-dot-marker")];
    const gone = all.filter((m) => { const e = m.querySelector(".fc-pin, .fc-job-dot") || m; const r = e.getBoundingClientRect(); return !r.width || getComputedStyle(m).display === "none" || Number(getComputedStyle(m).opacity) < 0.3; }).map((m) => m.title);
    return { all: all.length, gone, counts: document.querySelectorAll(".fc-bubble, .fc-stack-count").length, nums: [...document.querySelectorAll(".fc-label-marker:not(.is-stacked) .fc-pin-num[data-days]")].map((e) => e.textContent) };
  });
  const out = await look();
  assert.ok(out.all > 10, `the Bronx jobs are on the map: ${out.all}`);
  assert.deepEqual([out.gone, out.counts], [[], 0], "every job shows its own pin or dot, no group numbers");
  assert.ok(out.nums.length > 0 && out.nums.every((t) => /^(\d+(LATE|LEFT)|DUETODAY)$/.test(t)), `days: ${out.nums.join(" | ")}`);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/pins-out.png` });
  // Notices on: the lit pins that would cover each other turn into dots, none disappears.
  await page.getByText("Notices", { exact: true }).last().click();
  await page.waitForFunction(() => document.querySelectorAll(".leaflet-marker-icon.is-glow").length > 3, null, { timeout: 45000 });
  await page.waitForTimeout(2500);
  const lit = await look();
  assert.deepEqual([lit.gone, lit.counts], [[], 0], "notices on: every job shows, no group numbers");
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/pins-notices.png` });
  // 29 Dec (design 2): notices are plain numbers; ✕ = every job again, with its picture pins.
  await page.locator('[data-hpd-smoke="fc-notice-chooser-close"]').click();
  await page.waitForFunction(() => !document.querySelector(".fc-pin.is-num"), null, { timeout: 15000 });
  // Close up: the kind of work as a small picture on the pin.
  const rows = await (await fetch(`${baseUrl}/data/COA_Fetcher_2026.json`)).json();
  const list = Array.isArray(rows) ? rows : rows.jobs || [];
  const shown = await page.evaluate(() => [...document.querySelectorAll(".leaflet-marker-icon[title]")].filter((m) => m.querySelector(".fc-pin-num")).map((m) => m.title.split(" ")[0]));
  const near = list.find((j) => shown.includes(j.OMO) && Number(j.Latitude) && /door|lock|window|paint|plaster/i.test(j.JobDescription || ""));
  assert.ok(near, "a job on the map with door / window / paint work");
  await page.evaluate((v) => localStorage.setItem("hpd-map-view-v1", JSON.stringify(v)), { lat: Number(near.Latitude), lng: Number(near.Longitude), zoom: 16 });
  await page.reload({ waitUntil: "load" });
  await page.locator(".fc-pin-head svg").first().waitFor({ timeout: 45000 });
  const tiles = await page.locator(".fc-pin-head").evaluateAll((els) => els.map((e) => ({ icon: Boolean(e.querySelector("svg")?.childElementCount), word: e.querySelector(".fc-pin-num i")?.textContent, clipped: [...e.querySelectorAll(".fc-pin-num, .fc-pin-num i")].some((t) => t.scrollWidth > e.clientWidth) })));
  assert.ok(tiles.every((t) => t.icon && t.word && !t.clipped), `every pin has an icon and a word that fits: ${JSON.stringify(tiles)}`);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/pins-close.png` });
  assert.deepEqual(errors, []);
  await c.close();
  console.log(`PASS map every job: ${out.all} jobs each with its own mark (${out.nums.length} big pins), ${lit.all} with notices on, no group numbers; close up ${tiles.length} pins with icon and word`);
} finally { await browser.close(); }
