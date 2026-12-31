// Pins stay with their building (owner, 31 Dec: "when I click Monday I see the jobs but they are too spread, some show out of place when I
// zoom"): after your own zoom or drag a card is on its building, or right beside it with a line to the dot on the building; a drag never moves
// a card from its building; zoomed in close every card is home.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000", SHOTS = process.env.SHOTS || "";
const fetched = JSON.parse(readFileSync("public/data/upcoming_bids.json", "utf8"));
const day = (n) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() + n * 86400000));
const plan = [[1, 2], [4, 11], [5, 1]]; // days from now, how many bids
const seen = new Set(), pool = fetched.bids.filter((b) => Number.isFinite(b.lat) && !seen.has(b.omo) && seen.add(b.omo));
const bids = plan.flatMap(([n, count]) => pool.splice(0, count).map((b) => ({ ...b, bidDue: day(n), bidDueTime: n ? "11:00 AM" : "11:59 PM" })));
assert.equal(bids.length, 14, "enough real invitations");
const at = new Date(Date.now() - 180000).toISOString();
const rec = (b) => ({ omo: b.omo, address: b.address, borough: b.borough, description: b.description, bidDue: b.bidDue, bidDueTime: b.bidDueTime, price: 400, sentPrice: 400, sentAt: at, updatedAt: at, savedAt: at, confirmedAt: at, status: "confirmed", attempts: 1 });
const sentOne = bids.find((b) => b.bidDue === day(4)); // one of the third day's is sent already
const overrides = { [`BID-${sentOne.omo}`]: rec(sentOne) };
const of = (n) => bids.filter((b) => b.bidDue === day(n)), left = (n) => of(n).filter((b) => b !== sentOne).length;
const all = bids.length - 1, long = (n) => new Date(`${day(n)}T12:00:00`).toLocaleDateString("en-US", { weekday: "long" });
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const run = async (width, height) => {
  const tag = `${width}x${height}`;
  const c = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: width < 700, hasTouch: true, serviceWorkers: "block" });
  await routePrivate(c);
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides, accepted: [] } }));
  await c.route(/\/data\/upcoming_bids\.json/, (r) => r.fulfill({ json: { ...fetched, bids } }));
  await c.route(/geosearch\.planninglabs\.nyc|data\.cityofnewyork\.us/, (r) => r.fulfill({ status: 503, body: "" }));
  await c.route("**/api/drive/**", (r) => r.fulfill({ json: { connected: true, canEmail: true, status: "waiting" } }));
  const page = await c.newPage(); page.setDefaultTimeout(30000);
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  const q = (k) => page.locator(`[data-hpd-smoke="${k}"]`).first();
  const shot = async (n) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/home-${n}-${tag}.png` }); };
  const pins = () => page.locator(".fc-bid-pin").count();
  const pick = async (box, key, n) => { await page.locator(`${box} [data-day="${key}"]`).click(); await page.waitForFunction((k) => document.querySelectorAll(".fc-bid-pin").length === k, n); await page.waitForTimeout(1100); };
  const cut = (box) => page.evaluate((b) => [...document.querySelectorAll(`${b} [data-day]`)].filter((e) => { const r = e.getBoundingClientRect(); return e.scrollWidth > e.clientWidth + 1 || r.left < 0 || r.right > innerWidth; }).map((e) => e.innerText), box);
  await page.goto(`${baseUrl}/map/?bids=1`, { waitUntil: "load", timeout: 120000 });
  await page.waitForFunction((n) => document.querySelectorAll(".fc-bid-pin").length === n, bids.length);
  await q("fc-bids-welcome").waitFor(); await page.waitForTimeout(600);
  // Three days and All: the card and every button on it inside the screen, nothing past the card's edge.
  const past = await page.evaluate(() => { const c = document.querySelector(".fc-day").getBoundingClientRect(); return [...document.querySelectorAll(".fc-day button, .fc-day li b")].filter((e) => e.getBoundingClientRect().right > c.right - 4 || c.right > innerWidth).map((e) => e.textContent); });
  if (!process.env.SHOW) assert.deepEqual(past, [], `${tag}: past the edge of the card`);
  await pick(".fc-day", day(4), of(4).length); await q("fc-bids-welcome-later").click(); await page.waitForTimeout(1300);
  const look = async () => { let was = ""; for (let i = 0; i < 25; i++) { const s = await read(), now = JSON.stringify(s); if (now === was) return s; was = now; await page.waitForTimeout(350); } return read(); }; // standing still
  const read = () => page.evaluate(() => {
    const box = document.querySelector(".leaflet-container").getBoundingClientRect(), dots = {};
    for (const g of document.querySelectorAll(".fc-bc-lines g")) { const r = g.querySelector("circle").getBoundingClientRect(); dots[g.dataset.omo] = [r.left + r.width / 2, r.top + r.height / 2]; }
    const pins = [...document.querySelectorAll(".fc-bid-pin")].map((e) => { const r = e.getBoundingClientRect(), m = getComputedStyle(e), id = e.title.split(" ")[0]; const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const at = [cx - (parseFloat(m.marginLeft) + r.width / 2), cy - (parseFloat(m.marginTop) + r.height / 2)]; // the building
      return { id, l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height, dx: cx - at[0], dy: cy - at[1], at, dot: dots[id] || null, seen: at[0] > box.left && at[0] < box.right && at[1] > box.top && at[1] < box.bottom }; });
    let touching = 0; pins.forEach((a, i) => pins.slice(i + 1).forEach((b) => { if (a.l < b.r - 2 && b.l < a.r - 2 && a.t < b.b - 2 && b.t < a.b - 2) touching++; }));
    return { pins, touching };
  });
  const cdp = await c.newCDPSession(page);
  const mid = [width / 2, height * 0.42];
  const pinch = async (from, to, at = mid) => { // two real fingers
    const pts = (d) => [{ x: at[0] - d, y: at[1], id: 0 }, { x: at[0] + d, y: at[1], id: 1 }];
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: pts(from) });
    for (let k = 1; k <= 16; k++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: pts(from + ((to - from) * k) / 16) }); await page.waitForTimeout(16); }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await page.waitForTimeout(1100);
  };
  const drag = async (dx, dy) => { await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: mid[0], y: mid[1] }] });
    for (let k = 1; k <= 12; k++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: mid[0] + (dx * k) / 12, y: mid[1] + (dy * k) / 12 }] }); await page.waitForTimeout(16); }
    await page.waitForTimeout(150); await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await page.waitForTimeout(1100); };
  const far = (s) => Math.round(Math.max(...s.pins.map((p) => Math.hypot(p.dx, p.dy))));
  const sum = (s) => Math.round(s.pins.reduce((n, p) => n + Math.hypot(p.dx, p.dy), 0) / s.pins.length);
  const note = [];
  const check = (s, name) => {
    note.push(`${name} far ${far(s)} avg ${sum(s)} lines ${s.pins.filter((p) => p.dot).length}`);
    if (process.env.SHOW) return;
    assert.equal(s.touching, 0, `${tag} ${name}: pins touch`);
    for (const p of s.pins) {
      const on = Math.abs(p.dx) < p.w / 2 - 5 && Math.abs(p.dy) < p.h / 2 - 5;
      if (!on && !p.dot) assert.ok(Math.abs(p.dx) < p.w / 2 && Math.abs(p.dy) < p.h / 2, `${tag} ${name}: ${p.id} is off its building with no line: ${JSON.stringify(p)}`);
      if (p.dot) assert.ok(Math.hypot(p.dot[0] - p.at[0], p.dot[1] - p.at[1]) < 3, `${tag} ${name}: the dot of ${p.id} is not on its building: ${p.dot} ${p.at}`);
    }
  };
  // Days tapped fast, one glide cut off by the next: still the fitted map, nothing under the bar.
  for (const k of [day(1), "all", day(5), "all", day(4)]) { await page.locator(`.fc-bidall [data-day="${k}"]`).click(); await page.waitForTimeout(170); }
  await page.waitForTimeout(1500);
  const quickly = await look(), barTop = await page.evaluate(() => document.querySelector(".fc-bidall").getBoundingClientRect().top);
  check(quickly, "days tapped fast"); assert.deepEqual(quickly.pins.filter((p) => p.b > barTop + 1).map((p) => p.id), [], `${tag}: pins under the bar`);
  const fit = await look(); check(fit, "fit"); await shot("zoom-0");
  await drag(40, 30); const d1 = await look(); check(d1, "drag");
  await drag(-60, 40); const d2 = await look(); check(d2, "drag again");
  if (!process.env.SHOW) for (const p of d1.pins) { const b = d2.pins.find((x) => x.id === p.id); assert.ok(Math.hypot(p.dx - b.dx, p.dy - b.dy) < 3, `${tag}: ${p.id} slid when the map was dragged`); }
  // Zoom where they crowd, like you do.
  const crowd = (s) => { const near = (p) => s.pins.filter((q) => Math.hypot(q.at[0] - p.at[0], q.at[1] - p.at[1]) < 70).length; const b = [...s.pins].filter((p) => p.at[1] > 90 && p.at[1] < height * 0.6 && p.at[0] > 60 && p.at[0] < width - 100).sort((a, c) => near(c) - near(a))[0]; return b ? [b.at[0], b.at[1]] : mid; };
  await pinch(20, 45, crowd(d2)); const z1 = await look(); check(z1, "zoom in"); await shot("zoom-1");
  await pinch(20, 50, crowd(z1)); const z2 = await look(); check(z2, "zoom in more"); await shot("zoom-2");
  if (!process.env.SHOW) assert.ok(sum(z2) <= sum(fit) + 1, "closer in, closer to home");
  await pinch(130, 30); await pinch(110, 60); const z3 = await look(); check(z3, "zoom out"); await shot("zoom-3");
  console.log(tag, note.join(" | "));
  assert.deepEqual(errors, []); await c.close(); return tag;
};
const sizes = process.env.SIZE ? [process.env.SIZE.split("x").map(Number)] : [[390, 844], [406, 477], [320, 568]];
const ok = [];
try { for (const [w, h] of sizes) ok.push(await run(w, h)); } finally { await browser.close(); }
console.log(`PASS pins at home: ${ok.join(", ")}: on the building or a line to it, after zoom and drag`);
