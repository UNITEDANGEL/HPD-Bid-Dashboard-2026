// 📶 3 Dec (owner: "The worker tried to take the images. He was not able to. Maybe there was no signal ... as soon as he
// receives signal he should be able to forward it back to me"): with no signal the worker's No access and door photo are
// kept on the phone (even after the page is closed and opened again) and reach the job card by themselves when signal is back.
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
  let signal = false;
  const chatLog = [];
  const starts = [];
  await c.route(/\/api\/drive\/worker-chat$/, async (r) => {
    if (!signal) return r.abort("internetdisconnected");
    const b = JSON.parse(r.request().postData() || "{}");
    if (b.text) chatLog.push({ at: new Date().toISOString(), from: "worker", text: b.text });
    return r.fulfill({ json: { messages: chatLog, files: [] } });
  });
  await c.route(/\/api\/drive\/worker-(start|piece)/, async (r) => {
    if (!signal) return r.abort("internetdisconnected");
    if (r.request().url().endsWith("worker-start")) { starts.push(JSON.parse(r.request().postData())); return r.fulfill({ json: { session: "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=abc" } }); }
    return r.fulfill({ json: { done: true, id: "f1" } });
  });
  await page.goto(`${baseUrl}/worker/#o=EQ15239&k=${PASS}`, { waitUntil: "load" });
  await page.locator('[data-hpd-smoke="worker-job"]').waitFor({ timeout: 30000 });
  // No signal: No access still goes through on the phone (kept), and the door photo waits on the phone.
  // 📍 17 Dec: start the visit first (works with no signal too), then what he found.
  await page.locator('button[data-hpd-smoke="worker-next-go"]').click();
  await page.locator('[data-hpd-smoke="worker-gate-noaccess"]').click();
  await page.locator('[data-hpd-smoke="worker-noaccess"]').waitFor({ timeout: 10000 });
  await page.locator('[data-hpd-smoke="worker-noaccess-photo-file"]').setInputFiles({ name: "door.jpg", mimeType: "image/jpeg", buffer: Buffer.from("door") });
  await page.waitForFunction(() => document.querySelector('[data-hpd-smoke="worker-item"]')?.getAttribute("data-state") === "failed", null, { timeout: 10000 });
  const box = page.locator('[data-hpd-smoke="worker-outbox"]');
  await box.waitFor({ timeout: 10000 });
  assert.match(await box.innerText(), /No signal: 1 photo and 2 messages kept on this phone/);
  assert.match(await page.locator('[data-hpd-smoke="worker-item-wait"]').innerText(), /Waiting for signal/);
  // Closed and opened again, still no signal: nothing is lost.
  await page.reload({ waitUntil: "load" });
  await page.locator('[data-hpd-smoke="worker-job"]').waitFor({ timeout: 30000 });
  await page.waitForFunction(() => document.querySelector('[data-hpd-smoke="worker-outbox"]')?.getAttribute("data-photos") === "1", null, { timeout: 10000 });
  assert.equal(await box.getAttribute("data-msgs"), "2", "the visit start and No access, both kept");
  assert.equal(chatLog.length, 0); assert.equal(starts.length, 0);
  // Signal is back: both go to the job card by themselves (no button).
  signal = true;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await page.waitForFunction(() => document.querySelector('[data-hpd-smoke="worker-item"]')?.getAttribute("data-state") === "sent", null, { timeout: 15000 });
  await box.waitFor({ state: "detached", timeout: 10000 });
  assert.equal(starts.length, 1, "the door photo reached the job card once");
  assert.equal(starts[0].side, "before");
  assert.ok(chatLog.some((m) => /EQ15239/.test(m.text) && /No access/i.test(m.text)), "the No access message reached the boss");
  // Sent ones leave the phone's outbox: a reload doesn't send them again.
  await page.reload({ waitUntil: "load" });
  await page.locator('[data-hpd-smoke="worker-job"]').waitFor({ timeout: 30000 });
  await page.waitForTimeout(1500);
  assert.equal(starts.length, 1, "not sent twice");
  assert.equal(await box.count(), 0);
  assert.deepEqual(errors, []);
  console.log("PASS worker offline: no-signal No access + door photo kept on the phone (also after reopening) and sent by themselves when signal is back, once");
} finally { await browser.close(); }
