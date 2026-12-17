// An alert about a bid that isn't through to HPD opens straight on its 📠 Send button (owner, 16 Dec: "If a bid has not
// been sent ... it shouldn't take me back to the bid and start reading the description ... take me to the rebid button
// right away"). Also the 🔊 read-out (owner, 16 Dec: "tell me which borough ... number one, the first, 2nd, third ... how
// many items"): "Bid N of M", the borough and address, how many items, then Item 1, Item 2 ...
// Fax and status server are faked: nothing is sent.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const shots = process.env.SHOTS || "";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const real = await (await fetch(`${baseUrl}/data/upcoming_bids.json`)).json();
  const nyDay = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(d);
  const today = nyDay(new Date());
  const withText = real.bids.find((b) => (b.description || "").length > 200) || real.bids[0];
  const bid = { ...withText, omo: "ER77791", bidDue: today, bidDueTime: "11:59 PM", address: "7 SAVED PRICE ST", borough: "BK" };
  const other = { ...real.bids[1], omo: "ER77792", bidDue: today, bidDueTime: "11:58 PM", address: "8 OTHER ST", borough: "QN" };
  const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
  const saved = { omo: "ER77791", address: bid.address, borough: bid.borough, bidDue: today, bidDueTime: "11:59 PM", price: 2400, status: "saved", savedAt: ago(30), updatedAt: ago(30), log: [] };

  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await routePrivate(context);
  await context.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => {
    if (r.request().method() === "POST") return r.fulfill({ json: { ok: true } });
    return r.fulfill({ json: { ok: true, overrides: { "BID-ER77791": saved }, accepted: [] } });
  });
  await context.route(/\/data\/upcoming_bids\.json/, (r) => r.fulfill({ json: { ...real, bids: [bid, other, ...real.bids.slice(2).filter((b) => b.bidDue !== today)] } }));
  const faxes = [];
  await context.route(/\/api\/drive\/fax-bid/, (r) => { faxes.push(1); return r.fulfill({ json: { sent: false, error: "test" } }); });
  await context.addInitScript(() => {
    localStorage.setItem("hpd-test-critical", "1");
    window.__said = [];
    window.addEventListener("hpd-read-aloud", (e) => window.__said.push(e.detail?.text || ""));
  });
  const page = await context.newPage();
  page.setDefaultTimeout(60000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`${baseUrl}/map/?view=all&map=1`, { waitUntil: "load", timeout: 180000 });
  await page.waitForTimeout(3000);

  // The failed-fax alarm: its button says what it does.
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("hpd-notify", { detail: { kind: "fax-bad", go: "bids", omo: "ER77791", title: "Bid fax FAILED · ER77791", text: "open it and send it" } })));
  const go = page.locator('[data-hpd-smoke="fc-critical-go"]');
  await go.waitFor();
  assert.match(await go.innerText(), /Send the bid again/);
  await go.click();

  // Straight to the card's Send button: no map walk, no HPD page on top, the button on screen and glowing.
  const send = page.locator('[data-hpd-smoke="fc-bid-send"]');
  await send.waitFor({ timeout: 20000 });
  await page.waitForFunction(() => {
    const b = document.querySelector('[data-hpd-smoke="fc-bid-send"]');
    if (!b) return false;
    const r = b.getBoundingClientRect();
    return r.top >= 0 && r.bottom <= window.innerHeight;
  }, null, { timeout: 15000 });
  assert.equal(await page.locator('[data-hpd-smoke="fc-bid-arriving"]').count(), 0, "no map walk");
  assert.equal(await page.locator('[data-hpd-smoke="fc-itb-full"]').count(), 0, "HPD's description page doesn't open");
  if (shots) await page.screenshot({ path: `${shots}/bid-alert-send.png` });

  // 🔊 Read this bid: borough and address first, how many items, then Item 1, 2 ...
  await page.locator('[data-hpd-smoke="fc-bid-read"]').first().click();
  const said = await page.evaluate(() => window.__said.at(-1) || "");
  assert.match(said, /^Bid 1 of 2\. Brooklyn, 7 SAVED PRICE ST, job ER77791\./, said);
  if (/Item 1: /.test(said)) {
    assert.match(said, /There (is 1 item|are \d+ items)/, said);
    const nums = [...said.matchAll(/Item (\d+): /g)].map((m) => Number(m[1]));
    assert.deepEqual(nums, nums.map((_, i) => i + 1), "numbered in order");
  }
  assert.equal(faxes.length, 0, "nothing sent by itself");
  assert.deepEqual(errors, []);
  console.log(`PASS bid alert -> Send: the failed-fax alarm says "Send the bid again" and opens the card on its Send button (no map walk, no description); the read-out starts "Bid 1 of 2. Brooklyn, …" and numbers the items`);
  await context.close();
} finally {
  await browser.close();
}
