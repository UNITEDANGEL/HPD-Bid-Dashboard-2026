// Pick a day (owner, 31 Dec: "tell me Monday, these are the ones ... I click on Tuesday, Monday disappeared ... if I click all, all of
// them come in that black box ... just do the bids due tomorrow or Monday or Tuesday, let me pick like that"): day buttons in the black
// box and on the "your day" card; the pins, the list and the money are only that day's; Start stays on it; it is still picked after a reload.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000", SHOTS = process.env.SHOTS || "";
const fetched = JSON.parse(readFileSync("public/data/upcoming_bids.json", "utf8"));
const day = (n) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() + n * 86400000));
const plan = [[0, 2], [1, 5], [4, 4], [5, 3]]; // days from now, how many bids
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
  const shot = async (n) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/days-${n}-${tag}.png` }); };
  const pins = () => page.locator(".fc-bid-pin").count();
  const pick = async (box, key, n) => { await page.locator(`${box} [data-day="${key}"]`).click(); await page.waitForFunction((k) => document.querySelectorAll(".fc-bid-pin").length === k, n); await page.waitForTimeout(1100); };
  const cut = (box) => page.evaluate((b) => [...document.querySelectorAll(`${b} [data-day]`)].filter((e) => { const r = e.getBoundingClientRect(); return e.scrollWidth > e.clientWidth + 1 || r.left < 0 || r.right > innerWidth; }).map((e) => e.innerText), box);
  await page.goto(`${baseUrl}/map/?bids=1`, { waitUntil: "load", timeout: 120000 });
  await page.waitForFunction((n) => document.querySelectorAll(".fc-bid-pin").length === n, bids.length);
  // The card first: every day with its count, All the total.
  await q("fc-bids-welcome").waitFor(); await page.waitForTimeout(700);
  const names = await page.locator(".fc-day [data-day]").evaluateAll((e) => e.map((x) => x.getAttribute("aria-label")));
  assert.deepEqual(names, [`Today, ${left(0)} to send`, `Tomorrow, ${left(1)} to send`, `${long(4)}, ${left(4)} to send`, `${long(5)}, ${left(5)} to send`, `All, ${all} to send`]);
  assert.deepEqual(await cut(".fc-day"), [], `${tag}: day buttons on the card fit`);
  assert.match(await q("fc-bids-welcome-count").innerText(), new RegExp(`^All days: ${all} bids`));
  await shot("card-all");
  await pick(".fc-day", day(4), of(4).length);
  assert.match(await q("fc-bids-welcome-count").innerText(), new RegExp(`^${long(4)}: ${left(4)} bids`));
  assert.match(await q("fc-bids-sum-left").innerText(), new RegExp(`^${left(4)} to send`), "the money on top is that day's");
  assert.match(await q("fc-bids-welcome-start").innerText(), new RegExp(`Start ${long(4)}`));
  await shot("card-one");
  await q("fc-bids-welcome-later").click(); await page.waitForTimeout(600);
  // The black box: the same buttons; another day and the first one is gone, All brings every bid.
  assert.deepEqual(await cut(".fc-bidall"), [], `${tag}: day buttons in the box fit`);
  await shot("box-one");
  await pick(".fc-bidall", day(5), of(5).length); await shot("box-two");
  await pick(".fc-bidall", "all", bids.length);
  await q("fc-bidbar-grab").click(); await page.waitForTimeout(900);
  await page.locator('[data-hpd-smoke="fc-bidlines"]').waitFor(); await shot("list-all");
  await pick(".fc-bidall", day(1), of(1).length);
  assert.equal(await page.locator('[data-hpd-smoke="fc-bidall-tile"]').count(), left(1), "the list has only that day");
  await shot("list-one");
  // Still that day after a reload; Start opens one of its bids.
  await page.goto(`${baseUrl}/map/?bids=1`, { waitUntil: "load" });
  await page.waitForFunction((n) => document.querySelectorAll(".fc-bid-pin").length === n, of(1).length);
  await q("fc-bids-welcome-start").click(); await page.waitForTimeout(1500); await shot("start");
  const text = await page.evaluate(() => document.body.innerText);
  const open = bids.filter((b) => text.includes(b.omo));
  assert.ok(open.length && open.every((b) => b.bidDue === day(1)), `Start opened that day's bid: ${open.map((b) => `${b.omo} ${b.bidDue}`)}`);
  assert.deepEqual(errors, []);
  await c.close();
  return tag;
};
const sizes = process.env.SIZE ? [process.env.SIZE.split("x").map(Number)] : [[390, 844], [406, 477], [320, 568]];
const ok = [];
try { for (const [w, h] of sizes) ok.push(await run(w, h)); } finally { await browser.close(); }
console.log(`PASS pick a day: ${ok.join(", ")}: only that day's pins, list and money, All = every bid, kept after a reload, Start stays on the day`);
