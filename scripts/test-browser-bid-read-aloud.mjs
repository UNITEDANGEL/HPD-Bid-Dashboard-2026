// 🔊 Read the bid out loud (owner, 29 Dec: "more human ... two things you need to do"): one button tells the job in plain words (no job
// number, no "Item 1"); the small strip under HPD's page runs the parts, borough and days; Stop stops; once on, the next description is
// told by itself. The phone's voice is a stand-in here (nothing is spoken).
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const fetched = await (await fetch(`${baseUrl}/data/upcoming_bids.json`)).json();
const tomorrow = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() + 86400000));
const order = { omo: "ER09499", bidDue: tomorrow, bidDueTime: "11:00 AM", address: "47-46 40 STREET", borough: "QN", itbFile: "ER09499_103026111433.pdf", description: "APARTMENT #1H ENTRANCE DOOR RE-ALIGN DOOR REPLACE ALL HINGES", notes: "", descPages: [2], pages: 4, lat: 40.74051, lng: -73.925196 };
const other = fetched.bids.find((b) => b.itbFile && Number.isFinite(b.lat) && b.omo !== "ER09499" && (b.descPages || [3])[0] === 3 && !b.lead);
assert.ok(other, "an invitation with its job description on page 3");
const bids = [order, { ...other, bidDue: tomorrow, bidDueTime: "11:01 AM" }];
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await routePrivate(context);
  await context.addInitScript(() => {
    try { if (!sessionStorage.getItem("walk-set")) { localStorage.setItem("hpd-bid-walk", "on"); sessionStorage.setItem("walk-set", "1"); } } catch { /* private mode */ }
    window.__said = []; window.__cancels = 0;
    const synth = { speaking: false, getVoices: () => [{ name: "Test", lang: "en-US" }], cancel() { window.__cancels += 1; }, speak(u) { window.__said.push(u.text); if (!window.__mute && u.text.trim()) setTimeout(() => u.onstart && u.onstart(), 20); }, resume() {}, addEventListener() {}, removeEventListener() {} };
    Object.defineProperty(window, "speechSynthesis", { value: synth, configurable: true });
    window.SpeechSynthesisUtterance = function (t) { this.text = t; };
  });
  await context.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }));
  await context.route(/\/data\/upcoming_bids\.json/, (r) => r.fulfill({ json: { ...fetched, bids } }));
  await context.route(/geosearch\.planninglabs\.nyc|data\.cityofnewyork\.us/, (r) => r.fulfill({ status: 503, body: "" }));
  const page = await context.newPage();
  page.setDefaultTimeout(60000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?bids=1`, { waitUntil: "load", timeout: 180000 });
  await page.waitForFunction(() => document.querySelectorAll(".fc-bid-pin").length > 0, null, { timeout: 60000 });
  await page.locator('[data-hpd-smoke="fc-bids-welcome-start"]').click({ timeout: 30000 });
  const full = page.locator('[data-hpd-smoke="fc-itb-full"]');
  await full.waitFor({ timeout: 30000 });
  const first = (await full.locator(".fc-itb-bar b").innerText()).trim();
  // The phone's warm-up (a blank " ") doesn't count as reading.
  const said = () => page.evaluate(() => window.__said.filter((t) => t.trim()));
  const all = page.locator('[data-hpd-smoke="fc-itb-voice-all"]');
  await all.waitFor({ timeout: 10000 });
  assert.equal((await all.innerText()).trim(), "🔊 Read it to me");
  assert.deepEqual(await said(), [], "nothing read until you ask");
  const bar = await page.locator(".fc-itb-bar").evaluate((el) => ({ fits: el.scrollWidth <= el.clientWidth + 1 }));
  assert.ok(bar.fits, "the page bar fits the iPhone");
  const row = await page.locator('[data-hpd-smoke="fc-itb-voice-row"]').boundingBox();
  assert.ok(row && row.x >= 0 && row.x + row.width <= 390 && row.y + row.height <= 844, "the voice buttons are on the screen");
  // The strip: big highlighted words in one low line, moving; HPD's page has the most of the screen.
  const strip = page.locator('[data-hpd-smoke="fc-itb-strip"]');
  assert.match(await strip.getAttribute("aria-label"), /^Queens, .*hinges/);
  const sb = await strip.boundingBox();
  assert.ok(sb.height <= 50 && sb.y > 844 * 0.6, `one low line at the bottom: ${JSON.stringify(sb)}`);
  const pageBox = await page.locator('[data-hpd-smoke="fc-itb-zoombox"]').boundingBox();
  assert.ok(pageBox.height >= 844 * 0.62 && pageBox.y + pageBox.height <= sb.y + 1, `HPD's page isn't covered: ${pageBox.height}px`);
  assert.equal(await page.locator('[data-hpd-smoke="fc-itb-summary"]').count(), 0, "no big summary box");
  const x0 = (await strip.locator("b").first().boundingBox()).x;
  await page.waitForFunction((x) => document.querySelector('[data-hpd-smoke="fc-itb-strip"] b').getBoundingClientRect().x < x - 10, x0, { timeout: 5000 });
  await all.click();
  const s1 = await said();
  assert.equal(s1.length, 1);
  assert.match(s1[0], /^47-46 40 Street in Queens, apartment 1H\. You need to fix the apartment 1H entrance door\. Put in new hinges/, s1[0]);
  assert.ok(!/ER09499|\bitems?\b/i.test(s1[0]), "no job number, no items");
  assert.equal((await all.innerText()).trim(), "🔇 Stop talking");
  assert.equal(await page.evaluate(() => localStorage.getItem("hpd-read-voice")), "on");
  const c0 = await page.evaluate(() => window.__cancels);
  await all.click();
  assert.ok((await page.evaluate(() => window.__cancels)) > c0, "Stop stops the voice");
  assert.equal(await page.evaluate(() => localStorage.getItem("hpd-read-voice")), "off");
  // The phone never starts the voice (owner's iPhone, 9 Nov "button is not working"): asked once more, then it says so.
  await page.evaluate(() => { window.__mute = true; });
  const n0 = (await said()).length;
  await all.click();
  const note = page.locator('[data-hpd-smoke="fc-itb-voice-note"]');
  await note.waitFor({ timeout: 6000 });
  assert.match(await note.innerText(), /didn't start the voice.*ringer/);
  assert.equal((await said()).length, n0 + 2, "tried twice");
  assert.equal((await all.innerText()).trim(), "🔊 Read it to me", "the button is ready again");
  await page.evaluate(() => { window.__mute = false; });
  await all.click();
  await page.waitForFunction(() => !document.querySelector('[data-hpd-smoke="fc-itb-voice-note"]'), null, { timeout: 3000 });
  // Price it: the voice stops; the next bid is told by itself.
  const c1 = await page.evaluate(() => window.__cancels);
  await page.locator('[data-hpd-smoke="fc-itb-price"]').click();
  assert.ok((await page.evaluate(() => window.__cancels)) > c1, "leaving the page stops the voice");
  await page.locator('[data-hpd-smoke="fc-bid-next"]').click();
  await page.waitForFunction((f) => { const b = document.querySelector('[data-hpd-smoke="fc-itb-full"] .fc-itb-bar b'); return b && b.textContent.trim() !== f; }, first, { timeout: 30000 });
  await page.waitForFunction(() => window.__said.filter((t) => t.trim()).length >= 5, null, { timeout: 15000 });
  const s3 = await said();
  assert.notEqual(s3.at(-1), s1[0], "the other bid is told");
  await page.locator('[data-hpd-smoke="fc-itb-close"]').click();
  assert.deepEqual(errors, []);
  console.log("PASS bid read aloud: one button tells the job like a person (address, borough, apartment, the work, the days), the strip runs under HPD's page, Stop stops, the next bid is told by itself, and a phone that stays silent says so");
} finally {
  await browser.close();
}
