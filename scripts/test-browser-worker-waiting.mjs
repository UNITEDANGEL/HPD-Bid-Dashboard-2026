// 📶 15 Dec (owner: "Works with no signal: his job is saved on his phone; photos wait and upload by themselves when signal
// comes back. Your card shows N waiting on his phone"): the job opens with its address with no signal (kept from last time),
// a photo that can't go out is counted to the boss's card ({ waiting: 1 }), and 0 once it is in.
import assert from "node:assert/strict";
import { chromium } from "playwright";
const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const PASS = "1a2.ABCDEFGHIJKLMNOPQRSTUV";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  const page = await c.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let jobList = true, photos = false;
  const waits = [];
  await c.route(/\/data\/COA_Fetcher_2026\.json/, (r) => (jobList ? r.continue() : r.abort("internetdisconnected")));
  await c.route(/\/api\/drive\/worker-chat$/, async (r) => {
    const b = JSON.parse(r.request().postData() || "{}");
    if (typeof b.waiting === "number") { waits.push(b.waiting); return r.fulfill({ json: { counted: true } }); }
    return r.fulfill({ json: { messages: [], files: [] } });
  });
  await c.route(/\/api\/drive\/worker-(start|piece)/, async (r) => {
    if (!photos) return r.abort("internetdisconnected");
    if (r.request().url().endsWith("worker-start")) return r.fulfill({ json: { session: "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=abc" } });
    return r.fulfill({ json: { done: true, id: "f1" } });
  });
  // With signal once: the job's address and work are kept on the phone.
  await page.goto(`${baseUrl}/worker/#o=EQ15239&k=${PASS}`, { waitUntil: "load" });
  await page.waitForFunction(() => !!localStorage.getItem("hpd-worker-job-EQ15239"), null, { timeout: 30000 });
  const addr = await page.locator('[data-hpd-smoke="worker-address"]').innerText();
  assert.ok(!/Loading|not found/i.test(addr), `address shows: ${addr}`);
  // No signal in the basement: the job still opens with the same address.
  jobList = false;
  await page.reload({ waitUntil: "load" });
  await page.locator('[data-hpd-smoke="worker-job"]').waitFor({ timeout: 30000 });
  await page.waitForTimeout(800);
  assert.equal(await page.locator('[data-hpd-smoke="worker-address"]').innerText(), addr, "the saved job shows with no signal");
  // A photo that can't go out: kept, and the boss's card is told "1 waiting" (once, not every 20 s).
  // 📍 17 Dec: start the visit first (works with no signal too), then what he found.
  await page.locator('button[data-hpd-smoke="worker-next-go"]').click();
  await page.locator('[data-hpd-smoke="worker-gate-noaccess"]').click();
  await page.locator('[data-hpd-smoke="worker-noaccess-photo-file"]').setInputFiles({ name: "door.jpg", mimeType: "image/jpeg", buffer: Buffer.from("door") });
  await page.waitForFunction(() => document.querySelector('[data-hpd-smoke="worker-item"]')?.getAttribute("data-state") === "failed", null, { timeout: 10000 });
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await page.waitForFunction(() => localStorage.getItem("hpd-worker-waiting-EQ15239") === "1", null, { timeout: 15000 });
  assert.deepEqual(waits, [1]);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await page.waitForTimeout(1500);
  assert.deepEqual(waits, [1], "the same count is not sent again");
  // 30 Dec: checks landing right as a try fails (the photo is "sending" for a moment) must not tell the card 0.
  await page.evaluate(async () => { const end = Date.now() + 2500; while (Date.now() < end) { window.dispatchEvent(new Event("online")); await new Promise((ok) => setTimeout(ok, 0)); } });
  await page.waitForTimeout(500);
  assert.deepEqual(waits, [1], "never 0 while the photo is still on the phone");
  // Signal is back: the photo goes in by itself and the card's count goes to 0.
  photos = true;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await page.waitForFunction(() => document.querySelector('[data-hpd-smoke="worker-item"]')?.getAttribute("data-state") === "sent", null, { timeout: 15000 });
  await page.waitForFunction(() => localStorage.getItem("hpd-worker-waiting-EQ15239") === "0", null, { timeout: 15000 });
  assert.deepEqual(waits, [1, 0]);
  assert.deepEqual(errors, []);
  console.log("PASS worker waiting: the job opens with no signal (saved on the phone); a photo kept on the phone is counted to the boss's card once, and 0 once it is in");
} finally { await browser.close(); }
