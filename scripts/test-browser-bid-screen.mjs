// The bid screen the owner picked (30 Dec: "bars and A, but A I want to be able to go to any page on the bid and I want the
// actual page"), at iPhone size: the list as bars, then HPD's real page with a button for every page, the prediction and the
// price always in view.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";
import { openBidList } from "./bids-test-helpers.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const SHOTS = process.env.SHOTS;
const fetched = await (await fetch(`${baseUrl}/data/upcoming_bids.json`)).json();
const tomorrow = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() + 86400000));
const other = fetched.bids.find((b) => b.itbFile && Number.isFinite(b.lat) && b.pages >= 3 && (b.descPages || [3])[0] === 3);
assert.ok(other, "an invitation with its job description on page 3");
// A lock job (3 passage locks: the owner's own numbers), the same one already sent, and a job with no past jobs like it.
const base = { ...other, bidDue: tomorrow, bidDueTime: "11:00 AM", borough: "QN", notes: "" };
const lock = { ...base, omo: "ER90011", address: "42-40 BOWNE STREET", description: "AT STAIRWELL DOORS AT 4TH STORY REPLACE PASSAGE LOCKSET WITH NEW AND MAKE DOOR SELF CLOSING. TOTAL DOORS = 3" };
const sentBid = { ...lock, omo: "ER90012", address: "10 SENT STREET" };
// Two more to bid, so Skip carries its long line ("next: ER... back at the end"); a latch job under AEP has too little to go on.
const more = { ...lock, omo: "ER90013", address: "12 NEXT STREET" };
const latch = { ...base, omo: "ER90014", address: "33-54 83 STREET", description: "ALTERNATIVE ENFORCEMENT PROGRAM (AEP) AT. APT # BULKHEAD - SECTION E INSTALL NEW DOOR LATCH ENSURE DOOR SELF- CLOSING. PROVIDE & INSTALL NEW DOOR LATCH AT BULKHEAD DOOR AT BUILDING E. REFIT ADJUST, ENSURE IT IS SELF- CLOSING." };
const glass = { ...base, omo: "ER90015", address: "217 GLASS STREET", description: "REPLACE BROKEN GLASS PANE 30 X 30 AT KITCHEN WINDOW. REPLACE DEFECTIVE PUSH BAR AT LOBBY DOOR" };
const bids = [lock, sentBid, more, latch, glass];
const at = new Date(Date.now() - 3600000).toISOString();
const overrides = { "BID-ER90012": { omo: "ER90012", address: "10 SENT STREET", bidDue: tomorrow, price: 409, sentPrice: 409, status: "confirmed", sentAt: at, confirmedAt: at, savedAt: at, updatedAt: at, attempts: 1 } };

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await routePrivate(context);
  await context.addInitScript(() => { try { localStorage.setItem("hpd-bid-walk", "on"); } catch { /* private mode */ } });
  await context.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides, accepted: [] } }));
  await context.route(/\/data\/upcoming_bids\.json/, (r) => r.fulfill({ json: { ...fetched, bids } }));
  await context.route(/geosearch\.planninglabs\.nyc|data\.cityofnewyork\.us/, (r) => r.fulfill({ status: 503, body: "" }));
  const page = await context.newPage();
  page.setDefaultTimeout(45000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?bids=1`, { waitUntil: "load", timeout: 120000 });
  await page.waitForFunction(() => document.querySelectorAll(".fc-bid-pin").length > 0);
  await page.waitForTimeout(1500);
  const q = (k) => page.locator(`[data-hpd-smoke="${k}"]`).first();

  // The list as bars: price and chance on every bid, the sent one full green.
  await openBidList(page);
  await page.waitForTimeout(1500);
  await openBidList(page);
  const row = (o) => page.locator('[data-hpd-smoke="fc-bid-row"]', { hasText: o });
  await page.waitForFunction(() => /% to win/.test([...document.querySelectorAll('[data-hpd-smoke="fc-bid-predict"]')].map((e) => e.innerText).join(" ")));
  const side = async (o) => (await row(o).locator('[data-hpd-smoke="fc-bid-predict"]').innerText()).replace(/\s+/g, " ");
  const said = /\$([\d,]+) (\d+)% to win/.exec(await side("ER90011"));
  assert.ok(said, `price and chance on the bar: ${await side("ER90011")}`);
  const share = await row("ER90011").evaluate((el) => (el.querySelector(".fc-bar-fill").getBoundingClientRect().width / el.getBoundingClientRect().width) * 100);
  assert.ok(Math.abs(share - Number(said[2])) < 2, `the bar is as long as the chance (${share.toFixed(0)} vs ${said[2]})`);
  assert.ok(Number(said[2]) < 100, "never a promise of 100%");
  assert.match(await side("ER90012"), /\$409.*✓ Sent/);
  assert.match(await q("fc-bar-total").innerText(), /If you win the 3 with a price/);
  assert.match(await side("ER90014"), /You pick not sure/, "no made-up chance");
  const wide = await q("fc-bids-list").boundingBox();
  assert.ok(wide.width >= 370, `the list uses the whole width (${wide.width})`);
  if (SHOTS) { await row("ER90012").scrollIntoViewIfNeeded(); await page.screenshot({ path: `${SHOTS}/new-list.png` }); }

  // The bid: HPD's real page, the prediction and the price bar on one screen, nothing cut off, nothing empty.
  await row("ER90011").click();
  const full = page.locator('[data-hpd-smoke="fc-itb-full"]');
  await full.waitFor();
  await page.waitForTimeout(1500);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/new-bid.png` });
  assert.equal(await page.locator('[data-hpd-smoke="fc-itb-strip"]').count(), 0, "no moving words");
  const order = ["fc-page-head", "fc-itb-nums", "fc-itb-zoombox", "fc-bid-pred", "fc-bid-quick-price"];
  let last = -1;
  const boxes = {};
  assert.match(await q("fc-itb-skip").innerText(), /next: ER/);
  for (const k of [...order, "fc-bid-quick-send", "fc-itb-nobid-btn", "fc-itb-skip", "fc-itb-price"]) {
    const b = (boxes[k] = await q(k).boundingBox());
    assert.ok(b && b.x >= 0 && b.x + b.width <= 391 && b.y >= -1 && b.y + b.height <= 845, `${k} is on the screen: ${JSON.stringify(b)}`);
    if (order.includes(k)) { assert.ok(b.y > last, `${k} in order`); last = b.y; }
  }
  assert.ok(boxes["fc-itb-zoombox"].y - boxes["fc-itb-nums"].y < 62, "the page buttons and Close are one row");
  assert.ok(boxes["fc-page-head"].y < 2, "no space on top");
  const bar = await q("fc-bid-quick").boundingBox();
  assert.ok(bar.y + bar.height >= 843, "no space at the bottom");
  assert.ok(boxes["fc-itb-zoombox"].height >= 380, `HPD's page has the most of the screen (${boxes["fc-itb-zoombox"].height})`);
  const pred = (await q("fc-bid-pred").innerText()).replace(/\s+/g, " ");
  assert.match(pred, /Best price \$[\d,]+.*3 locks \$30 · 6 hours.*At \$[\d,]+: \$[\d,]+ left · \$\d+\/hour/, pred);

  // Any page, one tap: every page has its number and shows its own picture.
  const nums = page.locator('[data-hpd-smoke="fc-itb-num"]');
  const n = await nums.count();
  assert.equal(n, other.pages, "a button for every page of the bid");
  const seen = new Set();
  for (let i = 0; i < n; i++) {
    await nums.nth(i).click();
    assert.match(await full.locator(".fc-itb-bar b").innerText(), new RegExp(`^Page ${i + 1} of ${n}$`));
    assert.equal(await nums.nth(i).getAttribute("aria-current"), "page");
    await page.waitForFunction(() => { const im = document.querySelector('[data-hpd-smoke="fc-itb-zoombox"] img'); return im?.complete && im.naturalWidth > 600; });
    seen.add(await full.locator('[data-hpd-smoke="fc-itb-zoombox"] img').getAttribute("src"));
    await page.waitForTimeout(250);
    assert.ok(await full.locator('[data-hpd-smoke="fc-itb-zoombox"]').evaluate((el) => el.scrollTop < 3 && el.scrollLeft < 3), `page ${i + 1} opens at its top`);
    if (SHOTS && i === 1) await page.screenshot({ path: `${SHOTS}/new-bid-page2.png` });
  }
  assert.equal(seen.size, n, "each number shows a different page");

  // The best price in one tap; the chance follows the price typed; under the materials says so.
  await q("fc-pred-use").click();
  assert.equal(await q("fc-bid-quick-price").inputValue(), said[1].replace(",", ""));
  await q("fc-bid-quick-price").fill("5000");
  await page.waitForFunction(() => Number(/(\d+)%/.exec(document.querySelector('[data-hpd-smoke="fc-bid-pred"]').innerText)?.[1]) < 25);
  await q("fc-bid-quick-price").fill("20");
  assert.match(await q("fc-bid-pred").innerText(), /\$10 under your materials/);
  // Details closes the page and shows the rest of the bid.
  await q("fc-itb-price").click();
  assert.equal(await full.count(), 0);
  await q("fc-bid-price").waitFor();
  // Glass at the owner's own price; a push bar, which has none, at a store price that says so.
  await page.goto(`${baseUrl}/map/?bids=1`, { waitUntil: "load" });
  await page.waitForFunction(() => document.querySelectorAll(".fc-bid-pin").length > 0);
  await page.waitForTimeout(1500);
  await openBidList(page); await page.waitForTimeout(1500); await openBidList(page);
  await row("ER90015").click();
  await q("fc-bid-pred").waitFor();
  assert.match(await q("fc-bid-pred").innerText(), /(?=.*1 piece of glass)(?=.*1 push bar).*~\$190 \(store price\)/s);
  if (SHOTS) { await full.locator('[data-hpd-smoke="fc-itb-zoombox"] img').waitFor(); await page.waitForTimeout(800); await page.screenshot({ path: `${SHOTS}/new-glass.png` }); }
  assert.deepEqual(errors, []);
  console.log(`PASS bid screen: bars list ($${said[1]}, ${said[2]}% to win; the sent one green), HPD's real page with ${n} page buttons, prediction, materials $30 and 6 hours, price and Send all in view, no moving words`);
} finally {
  await browser.close();
}
