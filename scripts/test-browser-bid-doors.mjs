// 🚪 One door = one item (owner, 22 Dec), at iPhone size on the bid card: the 🔊 button tells it like a person
// (owner, 29 Dec: no "Item 1"): both doors by name when there are two, one door when HPD wrote many sentences about it; More detail
// lists the same doors as items, readable, on screen.
// The status server is faked: nothing is sent.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const shots = process.env.SHOTS || "";
const ONE = "NYC HPD EMERGENCY OPERATIONS DIVISION - ESSENTIAL SERVICE WORK AT APARTMENT B2, MAKE APARTMENT ENTRANCE DOOR SELF CLOSING AND LATCHING. SUPPLY AND INSTALL NEW SELF CLOSING DOOR HINGES. MAKE ALL THE NECESSARY ADJUSTMENTS/ALIGNMENT TO THE DOOR TO ENSURE THE DOOR IS SELF CLOSING PROPERLY AND LATCHING AS PER NYC GUIDELINES. RESTORE TO PROPER WORKING ORDER. TOTAL DOOR = (1) REMOVE ALL WORK-RELATED DEBRIS.";
const TWO = "NYC HPD EMERGENCY OPERATIONS DIVISION - ESSENTIAL SERVICE WORK AT BUILDING ENTRANCE DOOR: INSTALL NEW SECURITECH LOCK. ENSURE DOOR IS SELF CLOSING AND LATCHING. AT VESTIBULE DOOR: INSTALL NEW HEAVY DUTY DOOR CLOSER. ENSURE DOOR IS SELF CLOSING AND LATCHING. TOTAL DOORS = (2) REMOVE ALL WORK-RELATED DEBRIS.";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const real = await (await fetch(`${baseUrl}/data/upcoming_bids.json`)).json();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
  const ago = new Date(Date.now() - 30 * 60000).toISOString();
  for (const [text, count, items] of [
    [ONE, /^7 Saved Price St in Brooklyn, apartment B2\. You need to fix the apartment B2 entrance door\. Put in new self-closing hinges/, ["Apartment B2 entrance door: new self-closing hinges"]],
    [TWO, /two things you need to do\. First, the building entrance door, and second, the vestibule door\./, ["Building entrance door: new Secure Tech lock", "Vestibule door: new door closer"]],
  ]) {
    const bid = { ...real.bids[0], omo: "ER77791", bidDue: today, bidDueTime: "11:59 PM", address: "7 SAVED PRICE ST", borough: "BK", description: text };
    const saved = { omo: "ER77791", address: bid.address, borough: bid.borough, bidDue: today, bidDueTime: "11:59 PM", price: 2400, status: "saved", savedAt: ago, updatedAt: ago, log: [] };
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
    await routePrivate(context);
    await context.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: r.request().method() === "POST" ? { ok: true } : { ok: true, overrides: { "BID-ER77791": saved }, accepted: [] } }));
    await context.route(/\/data\/upcoming_bids\.json/, (r) => r.fulfill({ json: { ...real, bids: [bid, ...real.bids.slice(1).filter((b) => b.bidDue !== today)] } }));
    await context.route(/\/api\/drive\/fax-bid/, (r) => r.fulfill({ json: { sent: false, error: "test" } }));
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
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("hpd-notify", { detail: { kind: "fax-bad", go: "bids", omo: "ER77791", title: "Bid fax FAILED · ER77791", text: "open it and send it" } })));
    await page.locator('[data-hpd-smoke="fc-critical-go"]').click();
    await page.locator('[data-hpd-smoke="fc-bid-read"]').first().click();
    const said = await page.evaluate(() => window.__said.at(-1) || "");
    assert.match(said, count, said);
    assert.ok(!/\bitems?\b|ER77791/i.test(said), said);
    if (items.length === 1) assert.ok(!/two things|second/i.test(said), `one door is one thing: ${said}`);
    // The same on the card.
    await page.locator('[data-hpd-smoke="fc-job-more"]').first().evaluate((el) => { el.open = true; });
    const box = page.locator('[data-hpd-smoke="fc-job-more"] [data-hpd-smoke="fc-bid-detail-items"]').first();
    await box.scrollIntoViewIfNeeded();
    assert.match(await box.innerText(), new RegExp(`${items.length} item${items.length === 1 ? "" : "s"} to fix`));
    assert.equal(await box.locator("li").count(), items.length);
    const b = await box.boundingBox();
    assert.ok(b.x >= 0 && b.x + b.width <= 390, "fits the iPhone");
    assert.equal(await page.locator('[data-hpd-smoke="fc-job-more"] [data-hpd-smoke="fc-bid-detail-steps"] ol').count(), 0, "the steps carry no item numbers");
    if (shots) await page.screenshot({ path: `${shots}/bid-doors-${items.length}.png` });
    assert.deepEqual(errors, []);
    await context.close();
  }
  console.log("PASS bid doors: TOTAL DOORS 1 is told as one door, entrance + vestibule as two; the card lists the same doors as items");
} finally {
  await browser.close();
}
