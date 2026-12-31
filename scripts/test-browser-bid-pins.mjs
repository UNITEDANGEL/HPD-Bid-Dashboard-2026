// Smart bid pins and the pin's pop-up (owner's picks, 30 Dec: pin 19 and pop-up B1): job, price, chance and time on the pin; sent
// = a small check, sending and failed say so; close ones share a box; a tap opens the building, HPD's real pages, the price.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const SHOTS = process.env.SHOTS || "";
const fetched = JSON.parse(readFileSync("public/data/upcoming_bids.json", "utf8"));
const twoPages = fetched.bids.find((b) => b.itbFile && (b.descPages || []).join() === "3,4"); // a job that goes on on page 4
const real = fetched.bids.find((b) => b.itbFile && (b.pages || 0) >= 3 && Number.isFinite(b.lat));
const ny = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(d);
const day = (n) => ny(new Date(Date.now() + n * 86400000));
const lockWork = "AT STAIRWELL DOORS AT 4TH STORY REPLACE PASSAGE LOCKSET WITH NEW AND MAKE DOOR SELF CLOSING. TOTAL DOORS = 3";
const mk = (omo, address, borough, lat, lng, due, extra = {}) => ({ ...real, omo, address, borough, lat, lng, bidDue: day(due), bidDueTime: "11:00 AM", description: lockWork, kind: undefined, lead: undefined, ...extra });
const bids = [
  mk("ER91001", "42-40 BOWNE STREET", "QN", 40.757, -73.823, 1),
  mk("ER91002", "1331 BAY STREET", "SI", 40.612, -74.064, 4, { description: "TRACE AND REPAIR LEAK FROM ROOF. REPLACE DEFECTIVE STAIR TREAD. REPAIR FIRE ESCAPE. REPLACE LOCKSET AND HINGES AT BASEMENT DOOR. PAINT 180 SQ FT", ...(twoPages ? { itbFile: twoPages.itbFile, pages: twoPages.pages, descPages: twoPages.descPages } : {}) }),
  mk("ER91003", "10 SENT STREET", "BK", 40.62, -73.93, 1),
  mk("ER91004", "20 SENDING STREET", "BK", 40.69, -73.98, 1),
  mk("ER91005", "30 FAILED STREET", "BX", 40.88, -73.86, 1),
  mk("ER91006", "1 SAME STREET", "MN", 40.80, -73.95, 1, { bidDueTime: "1:00 PM" }),
  mk("ER91007", "3 SAME STREET", "MN", 40.8001, -73.9501, 1),
];
const at = new Date(Date.now() - 3 * 60000).toISOString();
const rec = (b, status, more = {}) => ({ omo: b.omo, address: b.address, borough: b.borough, description: b.description, bidDue: b.bidDue, bidDueTime: b.bidDueTime, price: 409, sentPrice: 409, sentAt: at, updatedAt: at, status, ...more });
const overrides = { "BID-ER91003": rec(bids[2], "confirmed", { confirmedAt: at }), "BID-ER91004": rec(bids[3], "sent"), "BID-ER91005": rec(bids[4], "failed", { confirmedAt: at, faxNote: "Test: busy", tries: 9 }) };
const { default: sharp } = await import("sharp").catch(() => ({ default: null }));
const house = '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400"><rect width="640" height="400" fill="#a5cbe8"/><rect y="60" width="190" height="340" fill="#8a6a55"/><rect x="190" y="20" width="280" height="380" fill="#9a4b3a"/><rect x="470" y="90" width="170" height="310" fill="#b9a68c"/>' + [220, 290, 360, 430].flatMap((x) => [60, 140, 220].map((y) => `<rect x="${x - 10}" y="${y}" width="34" height="48" fill="#93c5fd" stroke="#e7d9c9" stroke-width="4"/>`)).join("") + '<rect x="305" y="310" width="50" height="90" fill="#3b2318"/></svg>';
const housePng = sharp ? await sharp(Buffer.from(house)).png().toBuffer() : Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await routePrivate(context);
  await context.addInitScript(() => { try { localStorage.setItem("hpd-bid-walk", "on"); } catch { /* private mode */ } });
  await context.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides, accepted: [] } }));
  await context.route(/\/data\/upcoming_bids\.json/, (r) => r.fulfill({ json: { ...fetched, bids } }));
  await context.route(/geosearch\.planninglabs\.nyc|data\.cityofnewyork\.us/, (r) => r.fulfill({ status: 503, body: "" }));
  const faxes = [];
  await context.route("**/api/drive/**", (r) => { if (r.request().method() === "POST" && /fax|send/.test(r.request().url())) faxes.push(`${r.request().url().split("/api/")[1]} ${String(r.request().postData() || "").slice(0, 300)}`); return r.fulfill({ json: { connected: true, canEmail: true, status: "waiting" } }); });
  const page = await context.newPage();
  page.setDefaultTimeout(40000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?bids=1`, { waitUntil: "load", timeout: 120000 });
  await page.waitForFunction(() => /\$/.test(document.querySelector('.fc-bid-pin[title^="ER91001 "] .fc-sp-price')?.textContent || ""));
  const q = (k) => page.locator(`[data-hpd-smoke="${k}"]`).first();
  const pin = (o) => page.locator(`.fc-bid-pin[title^="${o} "]`);
  await page.waitForFunction(() => document.querySelector('.fc-bid-pin[title^="ER91003 "].is-sent') && document.querySelector('.fc-bid-pin[title^="ER91004 "].is-pending'));
  await page.waitForTimeout(1500);
  const later = q("fc-bids-welcome-later");
  if (await later.isVisible().catch(() => false)) await later.click();

  // Every bid is on the map: its own pin, or in the box of the two that share a corner.
  assert.equal(await page.locator(".fc-bid-pin").count(), 7);
  assert.match(await pin("ER91001").innerText(), /\$[\d,]+\s*Tomorrow/, "price and time on the pin");
  assert.match(await pin("ER91001").locator(".fc-sp-ring").getAttribute("style"), /--p:[1-9]\d%/, "the ring is the chance");
  // A sent, sending or failed bid keeps its price (owner, 31 Dec: "only a green check and no data"), as a full pin or a slim tag.
  for (const [o, mark, word] of [["ER91003", "✓", /Sent/], ["ER91004", "✈", /Sending/], ["ER91005", "!", /Fax failed/]]) {
    const said = (await pin(o).innerText()).replace(/\s+/g, " ");
    assert.ok(said.includes("$409") && said.includes(mark), `${o} shows its price and its mark: ${said}`);
    if (await pin(o).evaluate((e) => e.classList.contains("is-full"))) assert.match(said, word);
    assert.ok(await pin(o).locator(".fc-bid-ico svg").count(), `${o} shows the job`);
  }
  assert.ok(await page.locator(".fc-bid-pin.is-sent.is-full, .fc-bid-pin.is-sent.is-slim").count(), "never only a check");
  const box = page.locator(".fc-bid-group");
  assert.equal(await box.count(), 1);
  assert.match(await box.innerText(), /2 bids · \$[\d,]+\+?\s+2 to send/);
  const rects = await page.locator(".fc-bid-pin:not(.is-grouped), .fc-bid-group").evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; }));
  assert.ok(rects.every((r) => r[0] >= -2 && r[2] <= 392), `pins inside the screen: ${JSON.stringify(rects)}`);
  for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) { const a = rects[i], b = rects[j]; assert.ok(!(a[0] < b[2] - 1 && b[0] < a[2] - 1 && a[1] < b[3] - 1 && b[1] < a[3] - 1), `pins never sit on each other: ${JSON.stringify([a, b])}`); }
  const wide = await page.locator(".fc-bid-pin:not(.is-grouped) .fc-sp, .fc-bid-group").evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 12).map((e) => e.textContent));
  assert.deepEqual(wide, [], "the words fit in the pin");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/pins-map.png` });

  // Tap a pin: the pop-up, the pin still in view above it, HPD's real pages.
  await pin("ER91001").click();
  await q("fc-pop").waitFor();
  assert.equal(await q("fc-pop-address").innerText(), "42-40 BOWNE STREET");
  // The work page is open by itself, on HPD's words; the other pages are not on the screen (owner, 30 Dec).
  const paper = () => q("fc-pop-paper").locator("img");
  const openPages = () => paper().evaluateAll((els) => els.map((e) => Number(e.dataset.page)));
  await paper().first().waitFor(); await page.waitForTimeout(700);
  assert.deepEqual(await openPages(), [3]);
  assert.equal(await page.locator('[data-hpd-smoke="fc-pop-num"]').count(), 0, "the other pages stay away until asked for");
  assert.equal((await q("fc-pop-place").innerText()).replace(/\s+/g, " "), "Public hallway 4th floor · stairs");
  const words = await q("fc-pop-paper").evaluate((el) => ({ top: el.scrollTop / el.querySelector("img").offsetHeight, wide: el.querySelector("img").offsetWidth / el.clientWidth }));
  assert.ok(words.top > 0.15 && words.top < 0.24 && words.wide > 1.3, `it opens on the job description, big enough to read: ${JSON.stringify(words)}`);
  assert.match(await q("fc-pop-price").innerText(), /^\s*\d+%\s*\$[\d,]+ best price\s*$/);
  await page.waitForTimeout(900);
  const over = await page.evaluate(() => { const p = document.querySelector('.fc-bid-pin[title^="ER91001 "]').getBoundingClientRect(), b = document.querySelector('[data-hpd-smoke="fc-pop"]').getBoundingClientRect(), top = document.querySelector('[data-hpd-smoke="fc-bids-banner"]').getBoundingClientRect(); return { pin: [p.top, p.bottom], pop: [b.top, b.bottom, b.left, b.right], banner: top.bottom }; });
  assert.ok(over.pin[1] <= over.pop[0] + 2 && over.pop[1] <= 844 && over.pop[3] <= 390, `the pin shows above the pop-up: ${JSON.stringify(over)}`);
  const cut = await page.locator('[data-hpd-smoke="fc-pop"] button, [data-hpd-smoke="fc-pop"] a').evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > 388 || e.getBoundingClientRect().height < 40).map((e) => e.textContent));
  assert.deepEqual(cut, [], "every button fits and is big enough");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/pins-pop.png` });
  // The other pages, one tap away; Hide goes back to the work.
  await q("fc-pop-others").click();
  const nums = page.locator('[data-hpd-smoke="fc-pop-num"]'), n = await nums.count(), seen = [];
  assert.equal(n, (real.pages || 3) - 1 + 1, "the work, and every page that isn't the work");
  if (SHOTS) { await page.waitForTimeout(400); await page.screenshot({ path: `${SHOTS}/pins-others.png` }); }
  for (let i = 0; i < n; i++) {
    await nums.nth(i).click();
    assert.equal(await nums.nth(i).getAttribute("aria-current"), "page");
    seen.push(...(await openPages()));
  }
  assert.deepEqual([...seen].sort(), Array.from({ length: real.pages }, (_, i) => i + 1), "every page can be opened");
  assert.ok(await q("fc-pop-price").isVisible());
  await q("fc-pop-others").click();
  assert.deepEqual(await openPages(), [3], "Hide = back to the work");
  assert.equal(await nums.count(), 0);
  await page.waitForTimeout(400);
  const h = () => q("fc-pop-paper").evaluate((el) => el.getBoundingClientRect().height), low = await h();
  await q("fc-pop-tall").click(); await page.waitForTimeout(300);
  assert.ok((await h()) > low * 1.25, "Bigger = a taller page");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/pins-page.png` });
  await q("fc-pop-tall").click();
  assert.match(await q("fc-pop-route").getAttribute("href"), /google\.com\/maps\/dir.*40\.757/);
  // Close; then two at one spot: the pop-up goes through both.
  await q("fc-pop-close").click();
  assert.equal(await page.locator('[data-hpd-smoke="fc-pop"]').count(), 0);
  await box.first().click();
  await q("fc-pop").waitFor();
  // 👉 Swipe: every bid still to send, most urgent first (3 due tomorrow, then the one next week); never a sent one.
  const swipe = async (dx, on = "fc-pop-address") => {
    const b = await q(on).boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2;
    const cdp = await context.newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (let i = 1; i <= 6; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + (dx * i) / 6, y }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await cdp.detach();
    await page.waitForTimeout(900);
  };
  const omo = () => q("fc-pop").getAttribute("data-omo");
  while (await q("fc-pop-prev").isEnabled()) { await q("fc-pop-prev").click(); await page.waitForTimeout(150); }
  assert.match(await q("fc-pop-count").innerText(), /1 of 4$/);
  const line = [await omo()];
  await swipe(30); assert.equal(await omo(), line[0], "a small move is not a swipe");
  await swipe(150); assert.equal(await omo(), line[0], "nothing before the first one");
  for (let i = 0; i < 3; i++) { await swipe(-150); line.push(await omo()); }
  assert.deepEqual([...line].sort(), ["ER91001", "ER91002", "ER91006", "ER91007"]);
  assert.deepEqual(line, ["ER91001", "ER91007", "ER91006", "ER91002"], "by day, then by the real clock: 11:00 AM before 1:00 PM");
  assert.equal(Math.abs(line.indexOf("ER91006") - line.indexOf("ER91007")), 1, "the two of one box stay together");
  assert.match(await q("fc-pop-count").innerText(), /4 of 4$/);
  await page.waitForFunction(() => { const r = document.querySelector('.fc-bid-pin[title^="ER91002 "]').getBoundingClientRect(), b = document.querySelector('[data-hpd-smoke="fc-pop"]').getBoundingClientRect(); return r.bottom <= b.top + 2 && r.top > 0; }, null, { timeout: 8000 }).catch(() => {}); // the map is still flying there
  const see = await page.evaluate(() => { const p = document.querySelector('.fc-bid-pin[title^="ER91002 "]'), r = p.getBoundingClientRect(), b = document.querySelector('[data-hpd-smoke="fc-pop"]').getBoundingClientRect(); return { picked: p.classList.contains("is-picked"), above: r.bottom <= b.top + 2, inside: r.left >= 0 && r.right <= 390 && r.top > 0 }; });
  if (process.env.SHOW) console.log("see", see, await page.evaluate(() => ["fc-pop", "fc-bids-banner"].map((k) => { const r = document.querySelector(`[data-hpd-smoke="${k}"]`).getBoundingClientRect(); return [k, Math.round(r.top), Math.round(r.bottom)]; })));
  assert.deepEqual(see, { picked: true, above: true, inside: true }, "the map moved to that bid");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/pins-swipe.png` });
  await swipe(150); assert.equal(await omo(), line[2], "swipe right goes back");
  // On HPD's page a finger moves the page, not the bids.
  await paper().first().waitFor();
  await swipe(-150, "fc-pop-paper"); assert.equal(await omo(), line[2]);
  await q("fc-pop-close").click();
  // A sent one: it says so, with no price to send again.
  await pin("ER91003").dispatchEvent("click"); // the swipes moved the map: its pin may be off the screen now
  assert.match(await q("fc-pop-state").innerText(), /Sent to HPD · \$409/);
  assert.equal(await page.locator('[data-hpd-smoke="fc-pop-price"]').count(), 0);
  await q("fc-pop-close").click();
  await pin("ER91001").dispatchEvent("click");
  // Open bid = the full bid screen, as before.
  await q("fc-pop-open").click();
  await q("fc-bid-sheet").waitFor();
  // 🏢 Your own photo of the building, taken on the bid's screen, is the one on top of the pop-up (Google's never loads in a test).
  await page.locator('input[aria-label="Take building photo"]').first().setInputFiles({ name: "building.png", mimeType: "image/png", buffer: housePng });
  await page.waitForFunction(() => /Your photo/.test(document.querySelector('[data-hpd-smoke="jc-hero-photo"] figcaption')?.textContent || ""));
  await page.goto(`${baseUrl}/map/?bids=1`, { waitUntil: "load", timeout: 120000 });
  await pin("ER91001").waitFor({ state: "attached" });
  await page.waitForTimeout(2500);
  await pin("ER91001").dispatchEvent("click");
  await q("fc-pop-photo").waitFor(); await paper().first().waitFor();
  assert.equal(await q("fc-pop-credit").innerText(), "Your photo");
  await page.waitForTimeout(1500);
  const size = () => q("fc-pop-building").evaluate((el) => el.getBoundingClientRect().height);
  const small = await size();
  assert.ok(small >= 200, `the photo is big (${small})`);
  const clear = await page.evaluate(() => { const p = document.querySelector('[data-hpd-smoke="fc-pop-building"]').getBoundingClientRect(), a = document.querySelector('[data-hpd-smoke="fc-pop-address"]').getBoundingClientRect(), pin = document.querySelector('.fc-bid-pin[title^="ER91001 "]').getBoundingClientRect(), pop = document.querySelector('[data-hpd-smoke="fc-pop"]').getBoundingClientRect(); return { address: a.top > p.top + 44 && a.bottom < p.bottom, pin: pin.bottom <= pop.top + 2 && pin.top > 0 }; });
  assert.deepEqual(clear, { address: true, pin: true }, "the address is on the photo, under the time and the close, and the pin still shows above the pop-up");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/pins-house.png` });
  await q("fc-pop-photo").click(); await page.waitForTimeout(500);
  assert.ok((await size()) > small * 1.5, "a tap opens the photo big");
  assert.match(await q("fc-pop-360").getAttribute("href"), /google\.com\/maps.*map_action=pano/);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/pins-house-big.png` });
  await q("fc-pop-look").click(); await page.waitForTimeout(300);
  assert.equal(await size(), small);
  await page.waitForTimeout(500);
  assert.ok(await q("fc-pop-photo").isVisible(), "the building stays on top with HPD's page open");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/pins-house-page.png` });
  // Nothing on top of anything else, on tall, short and narrow screens, small pages or a page open, long jobs too (owner,
  // 30 Dec: "it's overlapping when I click page").
  const overlaps = () => page.evaluate(() => {
    const pop = document.querySelector('[data-hpd-smoke="fc-pop"]'), box = (e) => e.getBoundingClientRect(), bad = [];
    const parts = [...pop.querySelectorAll(".fc-pop-photo, .fc-pop-photo-do, .fc-pop-name > b, .fc-pop-name small, .fc-pop-due, [data-hpd-smoke=fc-pop-close], .fc-pop-place, .fc-pop-bar > button, .fc-pop-more, .fc-pop-paper, .fc-pop-price")].filter((e) => box(e).height > 0);
    for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
      const a = box(parts[i]), b = box(parts[j]);
      if (parts[i].contains(parts[j])) continue;
      if (pop.classList.contains("is-over") && parts[i].matches(".fc-pop-photo") && parts[j].closest("header")) { if (b.bottom > a.bottom || b.top < a.top) bad.push("address off the photo"); continue; } // it sits on the photo (owner's pick A)
      if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) bad.push(`${parts[i].className || parts[i].tagName} / ${parts[j].className || parts[j].tagName}`);
    }
    const p = box(pop), open = box(pop.querySelector('[data-hpd-smoke="fc-pop-open"]')), paper = pop.querySelector(".fc-pop-big .fc-pop-paper");
    if (p.top < 0 || p.bottom > innerHeight + 1) bad.push("pop-up off the screen");
    if (open.bottom > p.bottom + 1 || open.top < p.top) bad.push("Open bid out of reach");
    for (const e of pop.querySelectorAll(".fc-pop-do > *")) if (e.scrollWidth > e.clientWidth + 1) bad.push(`cut: ${e.textContent}`);
    if (paper && box(paper).height < 118) bad.push(`page only ${box(paper).height} high`);
    if (paper && box(paper).bottom > open.top + 1) bad.push("page under the buttons");
    return bad;
  });
  await q("fc-pop-close").click();
  for (const [width, height] of [[390, 844], [390, 664], [375, 553], [406, 477], [320, 568], [390, 740]]) {
    await page.setViewportSize({ width, height });
    for (const o of ["ER91001", "ER91002"]) {
      await pin(o).dispatchEvent("click"); await paper().first().waitFor(); await page.waitForTimeout(700);
      assert.equal(await omo(), o);
      if (o === "ER91002" && twoPages) { assert.deepEqual(await openPages(), [3, 4], "the work goes on on page 4: both, one under the other"); assert.match(await q("fc-pop-two").innerText(), /^\+ page 4 below$/); }
      assert.deepEqual(await overlaps(), [], `${o} at ${width}x${height}`);
      if (SHOTS && o === "ER91002") await page.screenshot({ path: `${SHOTS}/fit-${height}.png` });
      await q("fc-pop-others").click(); await page.waitForTimeout(300);
      assert.deepEqual(await overlaps(), [], `${o} with the other pages out at ${width}x${height}`);
      await q("fc-pop-others").click(); await page.waitForTimeout(200);
      assert.ok(await q("fc-pop-next").isVisible() && await q("fc-pop-price").isVisible(), `the next bid and the price at ${width}x${height}`);
      const before = await h();
      if (o === "ER91001") { const s = await size(), min = height > 700 ? 180 : height > 600 ? 150 : 120; assert.ok(s >= min, `the building shows at ${width}x${height}: ${s}`); if (SHOTS) await page.screenshot({ path: `${SHOTS}/over-${height}.png` }); }
      assert.ok(before >= (height > 800 ? 290 : height > 600 ? 200 : 140), `the job description is the big part at ${width}x${height}: ${before}`);
      await q("fc-pop-tall").click(); await page.waitForTimeout(300);
      assert.ok((await h()) > before * 1.2, `Bigger really is bigger at ${width}x${height}: ${before} -> ${await h()}`);
      assert.deepEqual(await overlaps(), [], `${o} with the page bigger at ${width}x${height}`);
      await q("fc-pop-close").click();
    }
  }
  // A slow screen (a busy phone, the owner's right pane): it still opens on the work, not above it or off to the side (30 Dec).
  await page.evaluate(() => { const real = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (f) => window.setTimeout(() => real(f), 400); window.cancelAnimationFrame = (id) => window.clearTimeout(id); });
  for (const o of ["ER91001", "ER91002"]) {
    await pin(o).dispatchEvent("click"); await paper().first().waitFor(); await page.waitForTimeout(1500);
    const spot = await q("fc-pop-paper").evaluate((el) => ({ top: el.scrollTop / el.querySelector("img").offsetHeight, left: el.scrollLeft / el.scrollWidth }));
    assert.ok(spot.top > 0.15 && spot.top < 0.24 && spot.left < 0.04, `${o} opens on the work on a slow screen: ${JSON.stringify(spot)}`);
    await q("fc-pop-close").click();
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await pin("ER91001").dispatchEvent("click");
  await q("fc-pop-open").click();
  await q("fc-bid-sheet").waitFor();
  assert.equal(await page.locator('[data-hpd-smoke="fc-pop"]').count(), 0);
  assert.deepEqual(faxes.filter((f) => /fax-bid|send/.test(f.split(" ")[0])).map((f) => Buffer.from((/base64\r\n\r\n([\w+/=\r\n]+)/.exec(f)?.[1] || "").replace(/\s/g, ""), "base64").toString().slice(0, 19)).filter((t) => t !== "Bid for OMO ER91005"), [], "the pop-up never sends anything (only the app's own resend of the failed fax)");
  assert.deepEqual(errors, []);
  console.log(`PASS bid pins: price, chance and time on the pin, sent / sending / failed, 2 at one corner share a box, the pop-up with ${n} real pages, price, route, open bid; nothing sent`);
} finally {
  await browser.close();
}
