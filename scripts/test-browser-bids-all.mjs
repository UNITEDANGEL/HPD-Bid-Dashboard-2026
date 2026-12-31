// Every bid on one screen (owner's pick A, 31 Dec: "I want to see all bids no clutter"): the panel under the map with what's left
// to send first and the sent ones small, one small picture each on the map, nothing touching, nothing cut, nothing to scroll.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const SHOTS = process.env.SHOTS || "";
const fetched = JSON.parse(readFileSync("public/data/upcoming_bids.json", "utf8"));
const ny = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(d);
const tomorrow = ny(new Date(Date.now() + 86400000));
const seen = new Set();
const bids = fetched.bids.filter((b) => Number.isFinite(b.lat) && !seen.has(b.omo) && seen.add(b.omo)).slice(0, 21).map((b) => ({ ...b, bidDue: tomorrow, bidDueTime: b.bidDueTime || "11:00 AM" }));
assert.ok(bids.length >= 12, "enough real invitations");
const at = new Date(Date.now() - 3 * 60000).toISOString();
const rec = (b, i, status) => ({ omo: b.omo, address: b.address, borough: b.borough, description: b.description, bidDue: b.bidDue, bidDueTime: b.bidDueTime, price: 385 + i * 37, sentPrice: 385 + i * 37, sentAt: at, updatedAt: at, confirmedAt: status === "confirmed" ? at : undefined, status });
const done = [...bids.slice(0, 7).map((b, i) => rec(b, i, "confirmed")), rec(bids[7], 7, "sent")];
const none = bids[8]; // you said no bid on this one: it never counts as money
const overrides = { ...Object.fromEntries(done.map((r) => [`BID-${r.omo}`, r])), [`NOBID-${none.omo}`]: { omo: none.omo, bidDue: none.bidDue, reason: "Too far", at } };
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const run = async (width, height) => {
  const tag = `${width}x${height}`;
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: width < 700, hasTouch: true, serviceWorkers: "block" });
  await routePrivate(context);
  await context.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides, accepted: [] } }));
  await context.route(/\/data\/upcoming_bids\.json/, (r) => r.fulfill({ json: { ...fetched, bids } }));
  await context.route(/geosearch\.planninglabs\.nyc|data\.cityofnewyork\.us/, (r) => r.fulfill({ status: 503, body: "" }));
  await context.route("**/api/drive/**", (r) => r.fulfill({ json: { connected: true, canEmail: true, status: "waiting" } }));
  const page = await context.newPage();
  page.setDefaultTimeout(40000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const q = (k) => page.locator(`[data-hpd-smoke="${k}"]`).first();
  await page.goto(`${baseUrl}/map/?bids=1`, { waitUntil: "load", timeout: 120000 });
  await q("fc-bidall").waitFor();
  await page.waitForFunction(() => document.querySelectorAll(".fc-bidall-chip").length === 9 && [...document.querySelectorAll(".fc-bidall-tile b")].some((e) => /\$/.test(e.textContent)));
  const later = q("fc-bids-welcome-later");
  if (await later.isVisible().catch(() => false)) await later.click();
  await page.waitForTimeout(1500);
  const look = () => page.evaluate(() => {
    const R = (e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); };
    const all = document.querySelector(".fc-bidall"), panel = document.querySelector(".fc-bids-list"), bad = [];
    const items = [...all.querySelectorAll("button"), document.querySelector(".fc-bids-handle")];
    for (const e of items) for (const x of [e, ...e.querySelectorAll(":scope > span")]) if (x.scrollWidth > x.clientWidth + 1) bad.push(`cut: ${e.textContent}`);
    const boxes = items.map(R);
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) { const [a, b] = [boxes[i], boxes[j]]; if (a[0] < b[2] - 1 && b[0] < a[2] - 1 && a[1] < b[3] - 1 && b[1] < a[3] - 1) bad.push(`touch: ${items[i].textContent} / ${items[j].textContent}`); }
    if (all.scrollHeight > all.clientHeight + 1) bad.push(`it scrolls: ${all.scrollHeight} in ${all.clientHeight}`);
    const p = R(panel), top = document.querySelector('[data-hpd-smoke="fc-bids-banner"]').getBoundingClientRect().bottom, dock = document.querySelector(".fc-dock").getBoundingClientRect().top;
    if (p[0] < 0 || p[2] > innerWidth || p[3] > dock + 1) bad.push(`the panel is off its place: ${p}, dock ${dock}`);
    const pins = [...document.querySelectorAll(".fc-bid-pin")].map((e) => ({ id: e.title.split(" ")[0], r: R(e), dot: e.classList.contains("is-dot") }));
    for (const a of pins) { if (!a.dot) bad.push(`${a.id} is not a small picture`); if (a.r[0] < 0 || a.r[2] > innerWidth || a.r[1] < top - 1 || a.r[3] > p[1] + 1) bad.push(`${a.id} is out of sight: ${a.r}`); }
    for (let i = 0; i < pins.length; i++) for (let j = i + 1; j < pins.length; j++) { const [a, b] = [pins[i].r, pins[j].r]; if (Math.hypot((a[0] + a[2] - b[0] - b[2]) / 2, (a[1] + a[3] - b[1] - b[3]) / 2) < (a[2] - a[0]) + 1) bad.push(`pins touch: ${pins[i].id} / ${pins[j].id}`); }
    return { bad, pins: pins.length, size: pins[0].r[2] - pins[0].r[0], panel: p, tiles: [...all.querySelectorAll(".fc-bidall-tile, .fc-bidall-chip")].map((e) => e.dataset.omo), look: all.className, map: Math.round(p[1] - top) };
  });
  const seenNow = await look();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/all-${tag}.png` });
  if (process.env.SHOW) console.log(tag, JSON.stringify(seenNow));
  assert.deepEqual(seenNow.bad, [], tag);
  assert.equal(await page.locator(".fc-bid-group").count(), 0, "no boxes of bids");
  assert.deepEqual([seenNow.pins, new Set(seenNow.tiles).size], [bids.length, bids.length], "every bid, on the map and in the panel");
  assert.match(await q("fc-bidall-left").innerText(), new RegExp(`^${bids.length - 9} to send$`));
  assert.match(await q("fc-bidall-gone").innerText(), /^✓ 7 sent · ✈ 1 sending · ✕ 1 no bid$/);
  assert.match(await page.locator(".fc-bidall-head.is-gone span").innerText(), /^\$4,116$/, "the money of the ones sent");
  const added = (sel) => page.locator(sel).evaluateAll((els) => els.reduce((t, e) => t + (Number((/\$([\d,]+)/.exec(e.textContent)?.[1] || "0").replace(/,/g, "")) || 0), 0));
  assert.equal(await added(".fc-bidall-chip b"), await added(".fc-bidall-head.is-gone span"), "the sent total is what the sent bids add up to");
  assert.equal(await added(".fc-bidall-tile b"), await added(".fc-bidall-head:not(.is-gone) span"), "the to-send total is what those tiles add up to");
  assert.deepEqual(seenNow.tiles.slice(-9).sort(), [...done.map((r) => r.omo), none.omo].sort(), "the sent ones come last");
  // Tap a tile: that job's pop-up, its building in sight above it; close: the panel is back.
  const omo = seenNow.tiles[2];
  await page.locator(`.fc-bidall-tile[data-omo="${omo}"]`).click();
  await q("fc-pop").waitFor();
  assert.equal(await q("fc-pop").getAttribute("data-omo"), omo);
  assert.equal(await page.locator(".fc-bidall").count(), 0, "the panel steps aside");
  await page.waitForTimeout(1800);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/all-pop-${tag}.png` });
  // HPD's page comes in a moment later, the pop-up grows and the map moves once more. (A short screen: the pop-up takes it all.)
  await page.locator('[data-hpd-smoke="fc-pop-paper"] img').first().waitFor({ timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(900);
  await page.waitForFunction((o) => document.querySelector(`.fc-bid-pin[title^="${o} "]`).getBoundingClientRect().bottom <= document.querySelector('[data-hpd-smoke="fc-pop"]').getBoundingClientRect().top + 2, omo, { timeout: 5000 }).catch(() => {});
  const spot = await page.evaluate((o) => { const e = document.querySelector(`.fc-bid-pin[title^="${o} "]`), r = e.getBoundingClientRect(), b = document.querySelector('[data-hpd-smoke="fc-pop"]').getBoundingClientRect(); return { picked: e.classList.contains("is-picked"), above: b.top < 110 || (r.bottom <= b.top + 2 && r.bottom > 0) }; }, omo);
  assert.deepEqual(spot, { picked: true, above: true }, `${tag}: its building shows above the pop-up`);
  await q("fc-pop-close").click();
  await q("fc-bidall").waitFor();
  // The list, and back.
  await q("fc-bids-collapse").click();
  await page.locator('.fc-bids-list[data-size="half"]').waitFor();
  assert.equal(await page.locator(".fc-bidall").count(), 0);
  await q("fc-bids-peek").click();
  await q("fc-bidall").waitFor();
  // Fold it away: the whole map, prices on the pins, still no boxes and nothing touching; it stays folded; All bids brings it back.
  await q("fc-bidall-fold").click();
  await q("fc-bidall-show").waitFor();
  await page.waitForTimeout(1500);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/all-folded-${tag}.png` });
  assert.equal(await page.locator(".fc-bidall, .fc-bid-group").count(), 0);
  assert.equal(await page.locator(".fc-bid-pin").count(), bids.length);
  await page.goto(`${baseUrl}/map/?bids=1`, { waitUntil: "load" });
  await q("fc-bidall-show").waitFor();
  await q("fc-bidall-show").click();
  await q("fc-bidall").waitFor();
  assert.deepEqual(errors, []);
  await context.close();
  return `${tag}: map ${seenNow.map} px, ${seenNow.size} px pictures, ${seenNow.look.split("is-")[1]} tiles`;
};
try {
  const sizes = [[390, 844], [406, 477], [375, 667], [320, 568], [430, 932], [1280, 800]];
  const got = [];
  for (let i = 0; i < sizes.length; i += 3) got.push(...(await Promise.all(sizes.slice(i, i + 3).map((s) => run(...s)))));
  console.log(`PASS all bids on one screen: ${bids.length} bids, none cut or touching, no scrolling. ${got.join("; ")}`);
} finally {
  await browser.close();
}
