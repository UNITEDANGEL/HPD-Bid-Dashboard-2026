// One bid at a time (owner's pick 2, 31 Dec): the slim bar with the bid to do next, ‹ › through them (due today first), swipe up for
// every bid on one line each, swipe down and the map is back; the money on top; a card with the job and the price on every building,
// none touching, none hidden; "your day" borough by borough before you start. On six sizes of screen, with a real finger.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const SHOTS = process.env.SHOTS || "";
const fetched = JSON.parse(readFileSync("public/data/upcoming_bids.json", "utf8"));
const ny = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(d);
const today = ny(new Date()), tomorrow = ny(new Date(Date.now() + 86400000));
const seen = new Set();
const bids = fetched.bids.filter((b) => Number.isFinite(b.lat) && !seen.has(b.omo) && seen.add(b.omo)).slice(0, 21).map((b, i) => ({ ...b, bidDue: i === 10 || i === 13 ? today : tomorrow, bidDueTime: i === 10 || i === 13 ? "11:59 PM" : "11:00 AM" }));
assert.ok(bids.length >= 15, "enough real invitations");
const at = new Date(Date.now() - 3 * 60000).toISOString();
const rec = (b, i, status) => ({ omo: b.omo, address: b.address, borough: b.borough, description: b.description, bidDue: b.bidDue, bidDueTime: b.bidDueTime, price: 385 + i * 37, sentPrice: 385 + i * 37, sentAt: at, updatedAt: at, confirmedAt: status === "confirmed" ? at : undefined, status });
const done = [...bids.slice(0, 7).map((b, i) => rec(b, i, "confirmed")), rec(bids[7], 7, "sent")];
const none = bids[8]; // you said no bid on this one: it never counts as money
const overrides = { ...Object.fromEntries(done.map((r) => [`BID-${r.omo}`, r])), [`NOBID-${none.omo}`]: { omo: none.omo, bidDue: none.bidDue, reason: "Too far", at } };
const toSend = bids.length - 9, dueToday = [bids[10].omo, bids[13].omo].sort();
const dollars = (t) => Number((/\$([\d,]+)/.exec(t)?.[1] || "0").replace(/,/g, ""));
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const run = async (width, height) => {
  const tag = `${width}x${height}`;
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: width < 700, hasTouch: true, serviceWorkers: "block" });
  await routePrivate(context);
  await context.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides, accepted: [] } }));
  await context.route(/\/data\/upcoming_bids\.json/, (r) => r.fulfill({ json: { ...fetched, bids } }));
  await context.route(/geosearch\.planninglabs\.nyc|data\.cityofnewyork\.us/, (r) => r.fulfill({ status: 503, body: "" }));
  await context.route("**/api/drive/**", (r) => r.fulfill({ json: { connected: true, canEmail: true, status: "waiting" } }));
  await context.addInitScript(() => { window.__said = []; try { window.speechSynthesis.speak = (u) => { window.__said.push(u.text); u.onstart?.(); }; } catch { /* no voice here */ } });
  const page = await context.newPage();
  page.setDefaultTimeout(40000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const q = (k) => page.locator(`[data-hpd-smoke="${k}"]`).first();
  const shot = async (n) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/one-${n}-${tag}.png` }); };
  await page.goto(`${baseUrl}/map/?bids=1`, { waitUntil: "load", timeout: 120000 });
  await page.waitForFunction((n) => document.querySelectorAll(".fc-bid-pin.is-sent").length === 7 && document.querySelector('[data-hpd-smoke="fc-bids-sum-left"]')?.textContent.startsWith(`${n} to send $`), toSend);
  // Your day first: how many, how much, and the boroughs add up to it.
  await q("fc-bids-welcome").waitFor();
  await page.waitForTimeout(700);
  const day = { head: await q("fc-bids-welcome-count").innerText(), due: await q("fc-bids-welcome-due").innerText(), boros: await page.locator('[data-hpd-smoke="fc-day-boro"]').allInnerTexts() };
  assert.match(day.head, new RegExp(`^All days: ${toSend} bids · \\$[\\d,]+\\+?$`));
  assert.equal(day.due, `2 due today, ${toSend - 2} later`);
  assert.equal(day.boros.reduce((t, x) => t + Number(/(\d+) bids?/.exec(x)[1]), 0), toSend, "every bid is in one borough");
  assert.equal(day.boros.reduce((t, x) => t + dollars(x), 0), dollars(day.head), "the boroughs add up to the total");
  const sums = day.boros.map(dollars);
  assert.deepEqual(sums, [...sums].sort((a, b) => b - a), "the most money first");
  const card = await page.evaluate(() => { const e = document.querySelector(".fc-day"), r = e.getBoundingClientRect(), dock = document.querySelector(".fc-dock").getBoundingClientRect().top; return { inside: r.left >= 0 && r.right <= innerWidth && r.bottom <= dock, cut: [...e.querySelectorAll("h3, p, li, button")].filter((x) => x.scrollWidth > x.clientWidth + 1).map((x) => x.textContent) }; });
  assert.deepEqual(card, { inside: true, cut: [] }, `${tag}: your day fits`);
  await shot("day");
  await q("fc-day-say").click();
  await page.waitForFunction(() => window.__said.some((t) => /All days: /.test(t)));
  assert.match(await page.evaluate(() => window.__said.join(" ")), new RegExp(`All days: ${toSend} bids to send, (more than )?\\$[\\d,]+\\. 2 due today`));
  await q("fc-bids-welcome-later").click();
  await page.waitForTimeout(700);

  const look = () => page.evaluate(() => {
    const R = (e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map((n) => Math.round(n * 10) / 10); }, bad = [];
    const hit = (a, b) => a[0] < b[2] - 0.5 && b[0] < a[2] - 0.5 && a[1] < b[3] - 0.5 && b[1] < a[3] - 0.5;
    const box = document.querySelector(".fc-bidall"), panel = R(document.querySelector(".fc-bids-list")), top = R(document.querySelector('[data-hpd-smoke="fc-bids-banner"]'))[3], dock = R(document.querySelector(".fc-dock"))[1];
    if (panel[0] < 0 || panel[2] > innerWidth || panel[3] > dock + 1) bad.push(`the bar is off its place: ${panel}, dock ${dock}`);
    for (const e of [...box.querySelectorAll(".fc-bidbar-text b, .fc-bidbar-one, .fc-bl-head, .fc-bl-head button, .fc-bl-row, .fc-bl-row b"), ...document.querySelectorAll(".fc-bids-sums, .fc-bids-sums button")]) if (e.scrollWidth > e.clientWidth + (e.matches(".fc-bidbar-text b") ? 8 : 1)) bad.push(`cut: ${e.textContent}`); // 8: GitHub's letters are wider
    const rows = box.querySelector(".fc-bl-rows"); if (rows && innerHeight >= 560 && rows.scrollHeight > rows.clientHeight + 1) bad.push("the list scrolls"); /* a very short screen may scroll a little on a busy day */
    const pins = [...document.querySelectorAll(".fc-bid-pin")].map((e) => ({ id: e.title.split(" ")[0], r: R(e), on: e.classList.contains("is-on"), text: e.textContent }));
    const walls = [...document.querySelectorAll(".fc-map-controls button")].filter((e) => getComputedStyle(e).visibility !== "hidden").map(R).filter((r) => r[2] > r[0] && r[1] < panel[1]);
    pins.forEach((a, i) => {
      if (a.r[0] < 0 || a.r[2] > innerWidth || a.r[1] < top - 1 || a.r[3] > panel[1] + 1) bad.push(`${a.id} is out of sight: ${a.r}`);
      if (walls.some((w) => hit(a.r, w))) bad.push(`${a.id} is under a button`);
      for (const b of pins.slice(i + 1)) if (hit(a.r, b.r)) bad.push(`pins touch: ${a.id} / ${b.id}`);
    });
    return { bad, pins: pins.length, on: pins.filter((p) => p.on).map((p) => p.id), bar: document.querySelector(".fc-bidbar")?.dataset.omo || "", height: Math.round(panel[3] - panel[1]), rows: [...box.querySelectorAll(".fc-bl-row")].map((e) => e.dataset.omo), map: Math.round(panel[1] - top), named: pins.filter((p) => /[a-z]\$?/.test(p.text)).length, scale: ["is-tiny", "is-mini"].find((c) => document.querySelector(".leaflet-fc-bids-pane").classList.contains(c)) || "full" };
  });
  const settle = async () => { let last = ""; let same = 0; for (let i = 0; i < 30; i++) { await page.waitForTimeout(250); const now = await page.evaluate(() => JSON.stringify([...document.querySelectorAll(".fc-bid-pin, .fc-bids-list")].map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top)]; }))); same = now === last && !(await page.evaluate(() => document.querySelector(".leaflet-fc-bids-pane")?.classList.contains("is-live"))) ? same + 1 : 0; if (same >= 2) return; last = now; } assert.fail(`${tag}: the map never came to rest`); };
  await settle();
  const bar = await look();
  await shot("bar");
  if (process.env.SHOW) console.log(tag, JSON.stringify(bar));
  assert.deepEqual(bar.bad, [], tag);
  assert.equal(bar.pins, bids.length, "every bid on the map");
  assert.ok(bar.height <= 72 + 37, // 37 = the day buttons (31 Dec)
    `the bar is slim: ${bar.height} px`);
  assert.ok(dueToday.includes(bar.bar), "one due today comes first");
  assert.deepEqual(bar.on, [bar.bar], "the bid in the bar is the blue pin");
  assert.match(await q("fc-bidbar").innerText(), /Today · /);
  // ‹ ›: every bid still to send, the ones due today first, never a sent one; around to the first again.
  const line = [bar.bar];
  for (let i = 1; i < toSend; i++) { await q("fc-bidbar-next").click(); line.push(await q("fc-bidbar").getAttribute("data-omo")); }
  assert.equal(new Set(line).size, toSend, "each bid once");
  assert.deepEqual(line.slice(0, 2).sort(), dueToday, "due today first");
  assert.ok(!line.some((o) => done.some((r) => r.omo === o) || o === none.omo), "never a sent one");
  await q("fc-bidbar-next").click();
  assert.equal(await q("fc-bidbar").getAttribute("data-omo"), line[0]);
  await q("fc-bidbar-prev").click();
  await settle();
  const lastOne = await look();
  assert.deepEqual([lastOne.bar, lastOne.on, lastOne.bad], [line.at(-1), [line.at(-1)], []], "‹ goes back, the blue pin with it");
  // A finger: a small move does nothing; sideways = the next one; up = the list; down = the map again.
  const cdp = await context.newCDPSession(page);
  const finger = async (dx, dy, from = "fc-bidbar-open") => {
    const b = await q(from).boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2;
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (let i = 1; i <= 8; i++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + (dx * i) / 8, y: y + (dy * i) / 8 }] }); await page.waitForTimeout(16); }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await settle();
  };
  await finger(70, 0); assert.equal(await q("fc-bidbar").getAttribute("data-omo"), line.at(-2), "swipe right goes back");
  await finger(-70, 0); assert.equal(await q("fc-bidbar").getAttribute("data-omo"), line.at(-1), "swipe left goes on");
  await finger(0, -40, "fc-bidbar-grab"); await finger(0, 60, "fc-bidbar-grab"); assert.deepEqual((await look()).bad, [], `${tag}: up and right down again`);
  await finger(0, -14); assert.equal(await page.locator(".fc-bidall").getAttribute("data-view"), "bar", "a small move is not a swipe");
  assert.equal(await page.locator('[data-hpd-smoke="fc-pop"]').count(), 0, "a swipe never opens a job");
  await finger(0, -120);
  const list = await look();
  await shot("list");
  if (process.env.SHOW) console.log(tag, "list", JSON.stringify(list));
  assert.deepEqual(list.bad, [], `${tag}, the list up`);
  assert.deepEqual(list.rows, line, "the list is what's left to send, in the same order");
  const added = (sel) => page.locator(sel).evaluateAll((els) => els.reduce((t, e) => t + (Number((/\$([\d,]+)/.exec(e.textContent)?.[1] || "0").replace(/,/g, "")) || 0), 0));
  assert.equal(await added(".fc-bl-row strong"), dollars(await q("fc-bids-sum-left").innerText()), "the total on top is what they add up to");
  assert.equal(dollars(day.head), dollars(await q("fc-bids-sum-left").innerText()), "and what your day said");
  // The ones done, from the top bar too.
  await q("fc-bidall-gone").click(); await settle();
  assert.deepEqual((await look()).rows.sort(), [...done.map((r) => r.omo), none.omo].sort());
  assert.equal(await added(".fc-bl-row strong"), 4116);
  assert.equal(await q("fc-bids-sum-gone").innerText(), "✓ 7 sent, ✈ 1 going $4,116");
  await shot("sent");
  await finger(0, 130, "fc-bidbar-grab");
  const back = await look();
  assert.deepEqual([back.height, back.bad, back.pins], [bar.height, [], bids.length], "swiped down: the map is back");
  await q("fc-bids-sum-gone").click(); await settle();
  assert.equal(await page.locator(".fc-bidall").getAttribute("data-view"), "gone", "a tap on the sent total shows them");
  // Tap a line: that job's pop-up, its building in sight above it; close: the list is back.
  await q("fc-bidall-left").click(); await settle();
  const omo = line[2];
  await page.locator(`.fc-bl-row[data-omo="${omo}"]`).click();
  await q("fc-pop").waitFor();
  assert.equal(await q("fc-pop").getAttribute("data-omo"), omo);
  assert.equal(await page.locator(".fc-bidall").count(), 0, "the bar steps aside");
  // HPD's page comes in a moment later, the pop-up grows and the map moves once more. (A short screen: the pop-up takes it all.)
  await page.locator('[data-hpd-smoke="fc-pop-paper"] img').first().waitFor({ timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const spot = await page.evaluate((o) => { const e = document.querySelector(`.fc-bid-pin[title^="${o} "]`), r = e.getBoundingClientRect(), b = document.querySelector('[data-hpd-smoke="fc-pop"]').getBoundingClientRect(); return { picked: e.classList.contains("is-picked"), above: b.top < 110 || (r.bottom <= b.top + 2 && r.bottom > 0) }; }, omo);
  await shot("pop");
  assert.deepEqual(spot, { picked: true, above: true }, `${tag}: its building shows above the pop-up`);
  await q("fc-pop-close").click(); await q("fc-bidall").waitFor(); await settle();
  await q("fc-bidbar-grab").click(); await settle();
  assert.deepEqual((await look()).bad, [], `${tag}: every bid is back after the pop-up`);
  // A tap on the bar opens the job in it.
  const inBar = await q("fc-bidbar").getAttribute("data-omo");
  await q("fc-bidbar-open").click(); await q("fc-pop").waitFor();
  assert.equal(await q("fc-pop").getAttribute("data-omo"), inBar);
  await q("fc-pop-close").click(); await settle();
  // ☰ More: the checklist, your bids, stats; 🗺 Map brings the bar back.
  await q("fc-bidbar-grab").click(); await settle();
  await q("fc-bids-collapse").click();
  await page.locator('.fc-bids-list[data-size="half"]').waitFor();
  assert.equal(await page.locator(".fc-bidall").count(), 0);
  await q("fc-bids-peek").click(); await q("fc-bidall").waitFor();
  assert.deepEqual(errors, []);
  await context.close();
  return `${tag}: bar ${bar.height} px, map ${bar.map} px (${bar.scale}), list up ${list.height} px (${list.scale})`;
};
try {
  const sizes = [[390, 844], [406, 477], [375, 667], [320, 568], [430, 932], [1280, 800]].filter((s) => !process.env.SIZE || process.env.SIZE === s.join("x"));
  const got = [];
  for (let i = 0; i < sizes.length; i += 3) got.push(...(await Promise.all(sizes.slice(i, i + 3).map((s) => run(...s)))));
  console.log(`PASS one bid at a time: ${bids.length} bids, none cut, touching or hidden. ${got.join("; ")}`);
} finally {
  await browser.close();
}
