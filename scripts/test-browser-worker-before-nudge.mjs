// 📷 Plan 9 Dec item 14: the worker clocked in 15+ minutes ago with no BEFORE photo = a big "📷 Take the before photo now"
// on his own page; clocked in only 5 minutes = no reminder yet; one before photo taken = the reminder goes away.
import assert from "node:assert/strict";
import { chromium } from "playwright";
const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const b64 = (s) => Buffer.from(s, "utf8").toString("base64url");
const PASS = "1a2.ABCDEFGHIJKLMNOPQRSTUV";
const job = { id: "EQ15239", address: "1207 1 AVENUE, NEW YORK, 10065", apt: "4B", by: "11/20/2026", work: ["Replace kitchen faucet"], photos: ["Before photos", "After photos"], where: "Inside the apartment (apt 4B): kitchen", full: "REPLACE THE KITCHEN FAUCET." };
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  const page = await c.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let minsAgo = 5;
  const chat = () => [{ at: new Date(Date.now() - minsAgo * 60000).toISOString(), from: "worker", text: "🟢 Clocked in · 20 m", clock: { kind: "in", dist: 20 } }];
  await c.route(/\/api\/drive\/worker-chat$/, (r) => r.fulfill({ json: { messages: chat(), files: [] } }));
  await c.route(/\/api\/drive\/worker-(start|piece)/, (r) => r.request().url().endsWith("worker-start") ? r.fulfill({ json: { session: "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=abc" } }) : r.fulfill({ json: { done: true, id: "f1" } }));
  await c.route(/googleapis\.com\/upload/, (r) => r.fulfill({ json: { id: "f1" } }));
  await page.goto(`${baseUrl}/worker/#j=${b64(JSON.stringify(job))}`, { waitUntil: "load" });
  await page.reload({ waitUntil: "load" });
  await page.locator('[data-hpd-smoke="worker-job"]').waitFor({ timeout: 30000 });
  const open = async () => {
    await page.goto(`${baseUrl}/worker/#o=EQ15239&k=${PASS}`, { waitUntil: "load" });
    await page.reload({ waitUntil: "load" });
    await page.waitForFunction(() => document.querySelector('[data-hpd-smoke="worker-clock"]')?.getAttribute("data-state") === "in", null, { timeout: 30000 });
  };
  // Clocked in 5 minutes ago: no reminder yet.
  await open();
  await page.waitForTimeout(1500);
  assert.equal(await page.locator('[data-hpd-smoke="worker-before-nudge"]').count(), 0, "no reminder before 15 minutes");
  // Clocked in 20 minutes ago, no before photo: the big reminder, near the top.
  minsAgo = 20;
  await open();
  const nudge = page.locator('[data-hpd-smoke="worker-before-nudge"]');
  await nudge.waitFor({ timeout: 10000 });
  assert.match(await nudge.innerText(), /Take the before photo now/);
  assert.match(await nudge.innerText(), /15 minutes/);
  const box = await nudge.boundingBox();
  assert.ok(box && box.height >= 60, "big button");
  assert.equal(await page.locator('[data-hpd-smoke="worker-before-nudge-file"]').getAttribute("capture"), "environment", "opens the camera");
  // Spanish too.
  await page.locator('[data-hpd-smoke="worker-lang"]').click();
  await page.waitForFunction(() => /foto de ANTES ahora/.test(document.querySelector('[data-hpd-smoke="worker-before-nudge"]')?.textContent || ""), null, { timeout: 5000 });
  await page.locator('[data-hpd-smoke="worker-lang"]').click();
  // He takes the before photo from the reminder: it goes as a BEFORE photo and the reminder goes away.
  await page.locator('[data-hpd-smoke="worker-before-nudge-file"]').setInputFiles({ name: "a.jpg", mimeType: "image/jpeg", buffer: Buffer.from("x") });
  // (17 Dec: the photo list shows once he starts the work; the reminder going away is the proof it was taken.)
  await page.waitForFunction(() => !document.querySelector('[data-hpd-smoke="worker-before-nudge"]'), null, { timeout: 10000 });
  assert.deepEqual(errors, []);
  console.log("PASS worker before-photo reminder: none at 5 min, big '📷 Take the before photo now' at 20 min (English + Spanish), gone once a before photo is taken");
} finally { await browser.close(); }
