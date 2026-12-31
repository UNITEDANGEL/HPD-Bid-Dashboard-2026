// 🔁 30 Dec (owner: "it's not showing when in sending mode, that's why it keeps repeating the jobs I already priced and sent";
// ER10659 went to HPD twice). The phone's storage was full, so each send forgot the ones before it. Here the storage is
// full: two bids are saved and sent in a row; the first one must stay sent, never come back as the next bid, and a send of
// a bid another phone already sent must stop. Faxes are faked: nothing is sent.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { openBidList } from "./bids-test-helpers.mjs";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const OLD = process.env.OLD === "1"; // an older build has no "Sending" strip: only check that nothing comes back
const fetched = await (await fetch(`${baseUrl}/data/upcoming_bids.json`)).json();
const tomorrow = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() + 86400000));
const bids = fetched.bids.filter((b) => b.itbFile && Number.isFinite(b.lat) && !b.lead && b.kind !== "lead").slice(0, 4).map((b) => ({ ...b, bidDue: tomorrow, bidDueTime: "11:00 AM" }));
assert.equal(bids.length, 4, "four invitations to walk");
const SHOTS = process.env.SHOTS || "";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await routePrivate(c);
  await c.route(/\/data\/upcoming_bids\.json/, (r) => r.fulfill({ json: { ...fetched, bids } }));
  await c.route(/geosearch\.planninglabs\.nyc|data\.cityofnewyork\.us/, (r) => r.fulfill({ status: 503, body: "" }));
  const sent = [], posts = [];
  const server = {}; // what the status server holds
  let serverDown = true; // the 2-minute pull doesn't help in between
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => {
    if (r.request().method() === "POST") { const b = JSON.parse(r.request().postData() || "{}"); posts.push(b.key); if (b.key?.startsWith("BID-")) server[b.key] = b.patch; return r.fulfill({ json: { ok: true } }); }
    return r.fulfill({ json: { ok: true, overrides: serverDown ? {} : server, accepted: [] } });
  });
  await c.route("**/api/drive/session", (r) => r.fulfill({ json: { connected: true, canEmail: true, email: "t@example.com" } }));
  await c.route("**/api/drive/fax-bid", async (r) => { await new Promise((ok) => setTimeout(ok, 1500)); sent.push(r.request().url()); return r.fulfill({ json: { sent: true, to: "fake@humblefax.test", sentAt: new Date().toISOString(), id: `m${sent.length}`, messageId: `m${sent.length}` } }); });
  await c.addInitScript(() => {
    localStorage.setItem("hpd-bid-walk", "off");
    // Storage full for the bid records, like the owner's phone.
    const real = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) { if (k === "hpd-bid-records-v1") throw new DOMException("full", "QuotaExceededError"); return real.call(this, k, v); };
  });
  const page = await c.newPage();
  page.setDefaultTimeout(25000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const s = (k) => page.locator(`[data-hpd-smoke="${k}"]`).first();
  const shot = async (n) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/bid-${n}.png` }); };
  const openOmo = () => page.evaluate(() => /E[A-Z]\d{5}/.exec(document.querySelector(".fc-bid-sheet header")?.innerText || "")?.[0] || "");
  await page.goto(`${baseUrl}/map/?bids=1`, { waitUntil: "load" });
  await s("fc-bids-welcome-later").click();
  await openBidList(page, "half");
  await s("fc-sitting-start").click();
  const bidOnce = async (price, tag) => {
    await page.locator(".fc-bid-sheet").waitFor();
    if (await s("fc-itb-close").isVisible().catch(() => false)) await s("fc-itb-close").click();
    const omo = await openOmo();
    const input = s("fc-bid-quick-price"); await input.waitFor(); await input.fill(String(price));
    await s("fc-bid-quick-save").click();
    await page.waitForFunction(() => /📠 Send/.test(document.querySelector('[data-hpd-smoke="fc-bid-quick-send"]')?.innerText || ""), null, { timeout: 25000 });
    await s("fc-bid-quick-send").click(); await s("fc-bid-quick-send").click();
    if (!OLD) { await s("fc-bid-sending").waitFor(); assert.match(await s("fc-bid-sending").innerText(), new RegExp(`Sending ${omo}`)); await shot(`${tag}-sending`);
    await page.waitForFunction((o) => new RegExp(`${o}[^]*sent`, "i").test(document.querySelector('[data-hpd-smoke="fc-bid-sending"]')?.innerText || ""), omo); await shot(`${tag}-sent`); }
    await page.waitForFunction((o) => { const t = /E[A-Z]\d{5}/.exec(document.querySelector(".fc-bid-sheet header")?.innerText || "")?.[0]; return t && t !== o; }, omo);
    return omo;
  };
  const first = await bidOnce(151, "1"), second = await bidOnce(152, "2");
  assert.notEqual(first, second);
  // Stop, start again (like the owner between bids): the row starts at the first bid NOT sent.
  await s("fc-sitting-stop").click();
  const left = await s("fc-bid-next").innerText(); // "Next ▶ 1 left": four bids, two sent, one open
  assert.match(left, /1 left/, `a sent bid is counted as left: ${left.replace(/\s+/g, " ")}`);
  await page.locator("button", { hasText: "← All bids" }).click(); await page.waitForTimeout(600); await openBidList(page);
  await s("fc-sitting-start").click();
  await page.locator(".fc-bid-sheet").waitFor(); await page.waitForTimeout(800); await shot("row-again");
  const seen = new Set();
  for (let i = 0; i < 6 && (await s("fc-sitting-skip").count()); i++) { seen.add(await openOmo()); await s("fc-sitting-skip").click(); await page.waitForTimeout(700); }
  assert.ok(seen.size >= 2, `the bids left are in the row: ${[...seen].join()}`);
  assert.ok(!seen.has(first) && !seen.has(second), `a sent bid came back: ${first} ${second} in ${[...seen].join()}`);
  assert.equal(sent.length, 2, "two faxes, one each");
  if (!OLD) {
    // Another phone already sent the third bid (this one doesn't know yet). Saving a price replaces the server's copy,
    // so the bid asks the server as it opens: it shows as sent, with no price to save and nothing faxed.
    const b3 = bids.find((b) => b.omo !== first && b.omo !== second);
    server[`BID-${b3.omo}`] = { omo: b3.omo, address: b3.address, bidDue: tomorrow, price: 300, sentPrice: 300, status: "sent", sentAt: new Date(Date.now() - 60000).toISOString(), savedAt: new Date().toISOString(), updatedAt: new Date(Date.now() - 60000).toISOString(), attempts: 1 };
    const p2 = await c.newPage(); p2.setDefaultTimeout(25000);
    const q = (k) => p2.locator(`[data-hpd-smoke="${k}"]`).first();
    // Yesterday's "Tomorrow" is not kept today.
    await p2.addInitScript(() => { if (!sessionStorage.getItem("day-set")) { sessionStorage.setItem("day-set", "1"); localStorage.setItem("hpd-bids-day", "2099-01-01"); localStorage.setItem("hpd-bids-day-on", "2026-01-01"); } });
    await p2.goto(`${baseUrl}/map/?bids=1`, { waitUntil: "load" });
    assert.match(await q("fc-bids-day-pick").innerText(), /All/, "an older day's pick is dropped");
    await p2.waitForTimeout(1500); await openBidList(p2);
    serverDown = false; await p2.locator('[data-hpd-smoke="fc-bid-row"]', { hasText: b3.omo }).click();
    await p2.locator('[data-hpd-smoke="fc-bid-sending"].is-sent').waitFor();
    assert.equal(await q("fc-bid-quick-send").count(), 0, "no Send button on a bid that already went");
    assert.equal(server[`BID-${b3.omo}`].status, "sent", "the server still says sent");
    if (SHOTS) await p2.screenshot({ path: `${SHOTS}/bid-already.png` });
    assert.equal(sent.length, 2, "nothing faxed twice");
  }
  assert.deepEqual(errors, []);
  console.log(`PASS bids never repeat: storage full, ${first} and ${second} sent once each, "Sending" then "sent" on screen, and they don't come back in the row`);
} catch (e) { if (SHOTS) await browser.contexts()[0]?.pages()[0]?.screenshot({ path: `${SHOTS}/bid-stuck.png` }).catch(() => {}); throw e; } finally { await browser.close(); }
