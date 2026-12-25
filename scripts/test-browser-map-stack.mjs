// 🧹 18 Dec (owner: "I don't like this whole clutter on the map ... all the 72 hours, all the red overlapping each
// other"): zoomed out, big pins sitting on top of each other are not stacked: one keeps its tile, the rest are dots (25 Dec: no "+N"),
// no two shown pins cover each other, no two shown tags overlap; zoom in and they split again.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";
const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await routePrivate(c);
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => (r.request().method() === "POST" ? r.fulfill({ json: { ok: true } }) : r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } })));
  const page = await c.newPage();
  await page.goto(`${baseUrl}/map/?view=all&map=1`, { waitUntil: "load", timeout: 180000 });
  await page.waitForFunction(() => document.querySelectorAll(".leaflet-marker-icon").length > 3, null, { timeout: 120000 });
  while (await page.locator('[data-hpd-smoke="fc-critical-snooze"]').count()) await page.locator('[data-hpd-smoke="fc-critical-snooze"]').first().click();
  await page.waitForTimeout(3000);
  const check = () => page.evaluate(() => {
    const vis = (el) => { const s = getComputedStyle(el); return s.display !== "none" && s.visibility !== "hidden" && Number(s.opacity) > 0.05 && el.getBoundingClientRect().width > 0; };
    const pins = [...document.querySelectorAll(".leaflet-marker-icon.fc-label-marker:not(.is-stacked)")].filter(vis).map((m) => (m.querySelector(".fc-pin") || m).getBoundingClientRect());
    const tags = [...document.querySelectorAll(".leaflet-marker-icon .fc-glow-tag")].filter((t) => vis(t) && vis(t.closest(".leaflet-marker-icon"))).map((t) => t.getBoundingClientRect());
    const half = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > a.width * 0.25 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > a.height * 0.25;
    const over = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    let pinPairs = 0, tagPairs = 0;
    for (let i = 0; i < pins.length; i++) for (let j = i + 1; j < pins.length; j++) if (half(pins[i], pins[j]) || half(pins[j], pins[i])) pinPairs++;
    for (let i = 0; i < tags.length; i++) for (let j = i + 1; j < tags.length; j++) if (over(tags[i], tags[j])) tagPairs++;
    // 25 Dec: no tag is cut by another job's pin.
    const cut = [...document.querySelectorAll(".leaflet-marker-icon:not(.is-glow-stop) .fc-glow-tag")].filter((t) => vis(t) && vis(t.closest(".leaflet-marker-icon"))).filter((t) => [...document.querySelectorAll(".leaflet-marker-icon.fc-label-marker:not(.is-stacked)")].some((m) => vis(m) && m !== t.closest(".leaflet-marker-icon") && over(t.getBoundingClientRect(), (m.querySelector(".fc-pin") || m).getBoundingClientRect()))).length;
    return { cut, pins: pins.length, pinPairs, tagPairs, stacked: document.querySelectorAll(".is-stacked").length, counts: document.querySelectorAll('[data-hpd-smoke="fc-stack-count"]').length };
  });
  const good = (out, where) => {
    assert.equal(out.pinPairs, 0, `${where}: no two shown pins on top of each other: ${JSON.stringify(out)}`);
    assert.equal(out.tagPairs, 0, `${where}: no overlapping tags: ${JSON.stringify(out)}`);
    assert.equal(out.cut, 0, `${where}: no tag under another pin: ${JSON.stringify(out)}`);
    assert.equal(out.counts, 0, `${where}: no group numbers`);
  };
  good(await check(), "map");
  // 25 Dec: the crowded one: 24 / 72-hour notices lit all over the city.
  await page.getByText("Notices", { exact: true }).last().click();
  await page.waitForFunction(() => document.querySelectorAll(".leaflet-marker-icon.is-glow").length > 3, null, { timeout: 45000 });
  await page.waitForTimeout(2500);
  const out = await check();
  good(out, "notices");
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/map-stack.png` });
  await c.close();
  console.log(`PASS map stack: ${out.pins} pins shown, ${out.stacked} as dots, no counts, no pins or tags on top of each other`);
} finally { await browser.close(); }
